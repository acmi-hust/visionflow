// ============================================================================
// source.js — NGUỒN FRAME DÙNG CHUNG: camera (getUserMedia) hoặc video mẫu.
// Cùng một cách lấy frame + cùng định nghĩa "lúc chụp" cho cả 3 phương án.
// ============================================================================
import { toEpoch, now } from './metrics.js';

export async function listVideos() {
  try {
    const r = await fetch('/api/videos');
    return r.ok ? await r.json() : [];
  } catch { return []; }
}

const even = (v) => Math.max(2, Math.round(v / 2) * 2);

/**
 * Mở nguồn. cfg: { source: 'camera' | '<file trong common/videos>', res, fps }
 * Trả về:
 *   video        HTMLVideoElement đang phát (hiển thị nhỏ ở góc — giống app thật có preview)
 *   width,height kích thước frame XỬ LÝ: cạnh ngắn = cfg.res (không phóng to quá nguồn)
 *   onFrame(cb)  cb({capture, clock, presentedFrames}) mỗi frame mới của nguồn
 *   stream       MediaStream (camera) hoặc null
 *   info         thông tin ghi vào kết quả
 */
export async function openSource(cfg, container) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.autoplay = true;
  video.className = 'bench-source';
  container.appendChild(video);

  let stream = null;
  let kind;
  if (cfg.source === 'camera') {
    kind = 'camera';
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Không có getUserMedia — cần HTTPS (hoặc localhost) để mở camera.');
    }
    const h = cfg.res;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', height: { ideal: h }, width: { ideal: even((h * 16) / 9) },
        frameRate: { ideal: cfg.fps || 30 } },
    });
    video.srcObject = stream;
  } else {
    kind = 'file';
    video.loop = true;
    video.src = `/common/videos/${encodeURIComponent(cfg.source)}`;
  }

  await new Promise((resolve, reject) => {
    if (video.readyState >= 2 && video.videoWidth) return resolve();
    video.addEventListener('loadeddata', resolve, { once: true });
    video.addEventListener('error', () => reject(new Error(`Không mở được nguồn ${cfg.source}`)), { once: true });
  });
  await video.play();

  const vw = video.videoWidth, vh = video.videoHeight;
  const short = Math.min(vw, vh);
  const scale = Math.min(1, cfg.res / short);
  const width = even(vw * scale), height = even(vh * scale);

  const settings = stream?.getVideoTracks()[0]?.getSettings?.() || {};
  const info = {
    kind, name: cfg.source, srcSize: `${vw}x${vh}`, procSize: `${width}x${height}`,
    resEffective: Math.min(width, height), cameraFps: settings.frameRate ?? null,
    cameraLabel: stream?.getVideoTracks()[0]?.label ?? null,
    upscaleCapped: cfg.res > short,
  };

  let stopped = false;
  const hasRVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  info.frameClock = hasRVFC ? 'rvfc' : 'raf-fallback';

  function onFrame(cb) {
    if (hasRVFC) {
      const loop = (t, meta) => {
        if (stopped) return;
        video.requestVideoFrameCallback(loop);
        // "Lúc chụp": captureTime (camera, Chrome) > presentationTime (lúc frame
        // được đưa ra compositor). Ghi rõ đồng hồ nào đã dùng.
        const hasCapture = meta.captureTime != null && meta.captureTime > 0;
        cb({
          capture: toEpoch(hasCapture ? meta.captureTime : (meta.presentationTime ?? t)),
          clock: hasCapture ? 'captureTime' : 'presentationTime',
          presentedFrames: meta.presentedFrames,
          mediaTime: meta.mediaTime,
        });
      };
      video.requestVideoFrameCallback(loop);
    } else {
      // Fallback: rAF + phát hiện frame mới qua currentTime (không chính xác bằng)
      let last = -1;
      const loop = () => {
        if (stopped) return;
        requestAnimationFrame(loop);
        if (kind === 'file' && video.currentTime === last) return;
        last = video.currentTime;
        cb({ capture: now(), clock: 'raf', presentedFrames: null, mediaTime: video.currentTime });
      };
      requestAnimationFrame(loop);
    }
  }

  function close() {
    stopped = true;
    stream?.getTracks().forEach((t) => t.stop());
    video.pause();
    video.removeAttribute('src');
    video.srcObject = null;
    video.remove();
  }

  /** Stream để đưa vào WebRTC loopback. */
  function captureStream() {
    if (stream) return stream;
    return video.captureStream?.() || video.mozCaptureStream?.() || null;
  }

  return { video, stream, width, height, onFrame, close, captureStream, info };
}
