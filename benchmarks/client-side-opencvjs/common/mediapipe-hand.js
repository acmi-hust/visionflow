// ============================================================================
// mediapipe-hand.js — DÙNG CHUNG cho các phương án client (OpenCV.js, Lightweight):
// tạo MediaPipe Hand Landmarker từ asset cục bộ trong vendor/ (cùng phiên bản, cùng model).
// Chạy được ở main thread và module Worker.
// ============================================================================
import { now } from './metrics.js';

const BASE = '/vendor/mediapipe';
export const HAND_MODEL_URL = '/vendor/models/hand_landmarker.task';
let visionP = null;

export function loadVision() {
  visionP ||= import(`${BASE}/vision_bundle.mjs`);
  return visionP;
}

/**
 * Tạo HandLandmarker (runningMode VIDEO).
 * Trong module Worker phải dùng bản wasm "module" (importScripts không chạy được).
 */
export async function createHandLandmarker({ delegate = 'GPU', numHands = 1 } = {}) {
  const inWorker = typeof document === 'undefined';
  const t0 = now();
  const { FilesetResolver, HandLandmarker } = await loadVision();
  const fileset = await FilesetResolver.forVisionTasks(`${BASE}/wasm`, inWorker);
  const landmarker = await HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numHands,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  return { landmarker, connections: HandLandmarker.HAND_CONNECTIONS, ms: now() - t0, delegate, numHands };
}

/** Timestamp tăng dần nghiêm ngặt cho detectForVideo (yêu cầu của MediaPipe). */
export function monotonicTs() {
  let last = 0;
  return () => { last = Math.max(last + 1, Math.round(performance.now())); return last; };
}
