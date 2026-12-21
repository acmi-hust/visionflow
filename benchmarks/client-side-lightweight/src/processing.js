export function grayscale(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h), p = img.data;
  for (let i = 0; i < p.length; i += 4) {
    const y = (77 * p[i] + 150 * p[i + 1] + 29 * p[i + 2]) >> 8;
    p[i] = p[i + 1] = p[i + 2] = y;
  }
  ctx.putImageData(img, 0, 0);
}

const EDGES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];

// Target hand in green, any other detected hand in grey.
export function overlay(ctx, landmarks, w, h, targetIndex = 0) {
  ctx.lineWidth = 2;
  landmarks.forEach((hand, i) => {
    const color = i === targetIndex ? '#00ff99' : '#9aa4b2';
    ctx.strokeStyle = color; ctx.fillStyle = color;
    for (const [a, b] of EDGES) {
      ctx.beginPath();
      ctx.moveTo(hand[a].x * w, hand[a].y * h);
      ctx.lineTo(hand[b].x * w, hand[b].y * h);
      ctx.stroke();
    }
    for (const p of hand) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export async function initAI(delegate = 'CPU', numHands = 2) {
  const base = globalThis.MP_BASE || 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
  const mod = await import(base + '/vision_bundle.mjs');
  const files = await mod.FilesetResolver.forVisionTasks(base + '/wasm');
  return mod.HandLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: globalThis.MP_MODEL || 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      delegate,
    },
    runningMode: 'VIDEO',
    // 2 hands by default: with 1, MediaPipe keeps the most confident hand,
    // which is often the resting hand rather than the one doing the exercise.
    numHands,
    minHandDetectionConfidence: .5,
    minHandPresenceConfidence: .5,
    minTrackingConfidence: .5,
  });
}

// Verified on the NHS test videos (non-mirrored: shirt text reads normally):
// MediaPipe Tasks (0.10.x, web) labels the person's real hand correctly on a
// non-mirrored frame (raised LEFT hand -> 'Left'). Raw getUserMedia frames are
// not mirrored either (CSS mirroring only affects display). Pass mirrored=true
// only if the frame itself was flipped before inference.
// TODO: re-check with a live camera (raise right hand, expect 'Right').
export function realHand(label, mirrored = false) {
  if (!mirrored) return label;
  return label === 'Left' ? 'Right' : label === 'Right' ? 'Left' : label;
}

// targetHand: 'Left' | 'Right' (person's real hand) | 'any' (first detected hand).
// Returns -1 when the target hand is not detected: evaluation should pause.
export function selectHand(handedness, targetHand = 'any') {
  if (!handedness.length) return -1;
  if (targetHand === 'any') return 0;
  let best = -1, bestScore = -1;
  handedness.forEach((h, i) => {
    if (h.hand === targetHand && h.score > bestScore) { best = i; bestScore = h.score; }
  });
  return best;
}

export function makeProcessor(w, h, filter, ai, { targetHand = 'any', mirrored = false } = {}) {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return (bitmap, ts) => {
    const start = performance.now();
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    let landmarks = [], handedness = [], targetIndex = -1, infer = null;
    if (ai) {
      const t = performance.now();
      const result = ai.detectForVideo(canvas, ts);
      infer = performance.now() - t;
      landmarks = result.landmarks;
      handedness = (result.handedness || []).map(c => ({
        label: c[0]?.categoryName ?? null,
        hand: realHand(c[0]?.categoryName, mirrored),
        score: c[0]?.score ?? null,
      }));
      targetIndex = selectHand(handedness, targetHand);
    }
    if (filter) grayscale(ctx, w, h);
    if (ai) overlay(ctx, landmarks, w, h, targetIndex);
    const output = canvas.transferToImageBitmap();
    return {
      bitmap: output,
      compute: performance.now() - start,
      infer,
      landmarks,
      handedness,
      targetIndex,
      target: targetIndex >= 0 ? landmarks[targetIndex] : null,
    };
  };
}

// Resource timing for MediaPipe assets loaded in the current thread (page or worker).
// transferSize is 0 when served from cache, or for cross-origin responses without
// Timing-Allow-Origin; decodedBodySize/duration are still reported where allowed.
export function assetEntries() {
  return performance.getEntriesByType('resource')
    .filter(e => /vision_bundle|wasm_internal|\.wasm|\.task/.test(e.name))
    .map(e => ({
      name: e.name.split('/').pop(),
      transfer_kb: Math.round(e.transferSize / 1024),
      decoded_kb: Math.round(e.decodedBodySize / 1024),
      duration_ms: Math.round(e.duration),
    }));
}
