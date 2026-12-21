// ============================================================================
// presets.js — CẤU HÌNH CHUẨN DÙNG CHUNG cho 3 phương án.
// Muốn so được giữa các phương án thì 3 preset dưới đây phải GIỐNG NHAU ở mọi bên.
// ============================================================================

/** Tham số chung (mọi phương án đều có). */
export const COMMON_DEFAULTS = {
  source: 'camera',   // 'camera' hoặc tên file trong common/videos/
  res: 480,           // cạnh NGẮN của frame xử lý (px): 240 | 480 | 720
  fps: 30,            // fps yêu cầu từ camera
  numHands: 1,
  delegate: 'GPU',    // MediaPipe delegate: GPU | CPU
  webrtc: false,      // chạy kèm cuộc gọi WebRTC loopback (mô phỏng tải cuộc gọi)
  warmupSec: 5,
  durationSec: 30,
  cooldownSec: 3,
  soakSec: 900,       // thời lượng bộ 'soak' (đo nóng máy / rò RAM)
};

/** Mẫu tiêu biểu — dùng cho bảng so sánh chính giữa 3 phương án. */
export const STANDARD_PRESETS = {
  light: { res: 240, numHands: 1 },               // mức tối thiểu cho máy yếu
  standard: { res: 480, numHands: 1 },            // CẤU HÌNH SO SÁNH CHÍNH
  'standard-2tay': { res: 480, numHands: 2 },     // như standard nhưng 2 tay (mặc định của server-side)
  heavy: { res: 720, numHands: 2 },               // trường hợp xấu nhất
};

/** Nhãn preset theo thứ tự hiển thị trong báo cáo (bảng chính trước). */
export const PRESET_LABELS = ['standard', 'standard-2tay', 'light', 'heavy'].map((k) => `preset:${k}`);

/** Các mức của yếu tố chung khi quét (đổi từng yếu tố một so với base). */
export const COMMON_SWEEP = {
  res: [240, 480, 720],
  numHands: [1, 2],
  delegate: ['GPU', 'CPU'],
  webrtc: [false, true],
};

const keyOf = (c) => JSON.stringify(Object.keys(c).filter((k) => !['label', 'group'].includes(k))
  .sort().map((k) => [k, c[k]]));

const fmt = (v) => (Array.isArray(v) ? (v.length ? v.join('+') : 'none') : String(v));

/**
 * Sinh danh sách cấu hình cho 1 bộ chạy.
 *  mode: 'presets' | 'sweep' | 'full' | 'soak' | 'single'
 *  base: cấu hình hiện tại (COMMON_DEFAULTS + optionBase + override từ form)
 *  optionSweep: { tham_số_riêng: [các mức] }
 *  extra: [{label, ...override}] cấu hình bổ sung riêng của phương án (vd baseline)
 */
export function buildSuite({ mode, base, optionSweep = {}, extra = [] }) {
  const out = [];
  const seen = new Set();
  const add = (cfg, label, group) => {
    const c = { ...cfg, label, group };
    const k = keyOf(c);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(c);
  };

  if (mode === 'single') { add(base, base.label || 'single', 'single'); return out; }

  if (mode === 'soak') {
    add({ ...base, ...STANDARD_PRESETS.heavy, durationSec: base.soakSec || 900, warmupSec: 5 },
      'soak-heavy', 'soak');
    return out;
  }

  if (mode === 'presets' || mode === 'full') {
    for (const [name, p] of Object.entries(STANDARD_PRESETS)) add({ ...base, ...p }, `preset:${name}`, 'preset');
  }

  if (mode === 'sweep' || mode === 'full') {
    const sweepBase = { ...base, ...STANDARD_PRESETS.standard };
    add(sweepBase, 'sweep:base', 'sweep');
    const factors = { ...COMMON_SWEEP, ...optionSweep };
    for (const [k, levels] of Object.entries(factors)) {
      for (const v of levels) {
        if (JSON.stringify(v) === JSON.stringify(sweepBase[k])) continue;
        add({ ...sweepBase, [k]: v }, `sweep:${k}=${fmt(v)}`, `sweep:${k}`);
      }
    }
    for (const e of extra) {
      const { label, ...ov } = e;
      add({ ...sweepBase, ...ov }, `extra:${label}`, 'extra');
    }
  }
  return out;
}

/** Ước lượng thời gian chạy bộ (giây). */
export function estimateSuiteSec(configs) {
  return configs.reduce((a, c) => a + (c.warmupSec || 0) + (c.durationSec || 0) + (c.cooldownSec || 0) + 3, 0);
}
