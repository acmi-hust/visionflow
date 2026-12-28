import type { Landmark } from '@visionflow/shared'

/** MediaPipe Hand Landmarker indices. */
export const LM = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  MIDDLE_MCP: 9,
} as const

export const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const
export type Finger = (typeof FINGERS)[number]

/** MCP, PIP, DIP, TIP of each long finger. */
export const FINGER_CHAIN: Record<Finger, readonly [number, number, number, number]> = {
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
}

export const fingertip = (finger: Finger): number => FINGER_CHAIN[finger][3]

export type Vec3 = readonly [number, number, number]

/**
 * MediaPipe normalizes x by frame width, y by frame height, and z on the scale of x.
 * Scaling x and z by width / height gives all three axes the same unit.
 */
export function toUniformSpace(landmarks: readonly Landmark[], aspectRatio: number): Vec3[] {
  return landmarks.map((p) => [p.x * aspectRatio, p.y, p.z * aspectRatio])
}

export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/** Cosine of the bend at b on the path a → b → c: 1 = straight, 0 = right angle, -1 = folded back. */
export function bendCosine(a: Vec3, b: Vec3, c: Vec3): number {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const
  const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]] as const
  const lu = Math.hypot(...u)
  const lv = Math.hypot(...v)
  if (lu < 1e-6 || lv < 1e-6) return 0
  return clamp((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv), -1, 1)
}

/** Wrist to middle-finger MCP: the unit for every hand-size-independent distance. */
export function palmSize(points: readonly Vec3[]): number {
  return distance(points[LM.WRIST]!, points[LM.MIDDLE_MCP]!)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
