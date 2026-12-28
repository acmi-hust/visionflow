import type { Landmark } from '@visionflow/shared'
import { FINGER_CHAIN, FINGERS, LM, type Finger } from '../landmarks'

/** Hand pose for tests. Lengths are in palm sizes; the palm faces the camera, fingers point up. */
export interface HandPose {
  /** Bend at every joint of a long finger, in degrees: 0 = straight, 80 ≈ fist. */
  curl?: number | Partial<Record<Finger, number>>
  /**
   * Thumb tip placed `gap` palm sizes from a joint of a finger: 0 = MCP … 3 = tip (default).
   * Default: thumb away from all fingers.
   */
  thumbTo?: { finger: Finger; gap: number; direction?: Vec; joint?: 0 | 1 | 2 | 3 }
  /** Rotation around the wrist, in degrees, applied about x, then y, then z. */
  rotate?: Vec
  /** Palm size as a fraction of frame height. Default 0.25. */
  scale?: number
  /** Wrist position in normalized frame coordinates. Default [0.5, 0.8]. */
  wrist?: readonly [number, number]
  /** Frame width / height. Default 1. */
  aspectRatio?: number
}

type Vec = readonly [number, number, number]

const MCP: Record<Finger, Vec> = {
  index: [-0.3, -0.95, 0],
  middle: [0, -1, 0],
  ring: [0.28, -0.95, 0],
  pinky: [0.52, -0.85, 0],
}
const PHALANGES: Record<Finger, Vec> = {
  index: [0.45, 0.27, 0.2],
  middle: [0.5, 0.3, 0.22],
  ring: [0.47, 0.28, 0.2],
  pinky: [0.36, 0.2, 0.18],
}
const THUMB_BASE: Vec = [-0.25, -0.2, 0]
const THUMB_AWAY: Vec = [-0.8, -0.5, 0]

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
const unit = (a: Vec): Vec => scale(a, 1 / Math.hypot(...a))
const lerp = (a: Vec, b: Vec, t: number): Vec => add(scale(a, 1 - t), scale(b, t))

/** Rodrigues rotation of v by deg around unit axis k. */
function rotate(v: Vec, k: Vec, deg: number): Vec {
  const r = (deg * Math.PI) / 180
  const cross: Vec = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]
  const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2]
  return add(add(scale(v, Math.cos(r)), scale(cross, Math.sin(r))), scale(k, dot * (1 - Math.cos(r))))
}

/** MCP, PIP, DIP, TIP of one finger, flexing toward the camera. */
function fingerJoints(finger: Finger, curlDeg: number): Vec[] {
  const axis = unit([MCP[finger][1], -MCP[finger][0], 0])
  let direction = unit(MCP[finger])
  let joint = MCP[finger]
  const joints = [joint]
  for (const length of PHALANGES[finger]) {
    direction = rotate(direction, axis, -curlDeg)
    joint = add(joint, scale(direction, length))
    joints.push(joint)
  }
  return joints
}

export function syntheticHand(pose: HandPose = {}): Landmark[] {
  const curl = (f: Finger) => (typeof pose.curl === 'number' ? pose.curl : (pose.curl?.[f] ?? 0))
  const points: Vec[] = Array.from({ length: 21 }, (): Vec => [0, 0, 0])

  for (const finger of FINGERS) {
    fingerJoints(finger, curl(finger)).forEach((p, i) => (points[FINGER_CHAIN[finger][i]!] = p))
  }

  const thumbTip = pose.thumbTo
    ? add(
        points[FINGER_CHAIN[pose.thumbTo.finger][pose.thumbTo.joint ?? 3]]!,
        scale(unit(pose.thumbTo.direction ?? [-0.6, 0.8, 0]), pose.thumbTo.gap),
      )
    : THUMB_AWAY
  points[LM.THUMB_CMC] = THUMB_BASE
  points[LM.THUMB_MCP] = lerp(THUMB_BASE, thumbTip, 0.4)
  points[LM.THUMB_IP] = lerp(THUMB_BASE, thumbTip, 0.7)
  points[LM.THUMB_TIP] = thumbTip

  const [rx, ry, rz] = pose.rotate ?? [0, 0, 0]
  const s = pose.scale ?? 0.25
  const aspect = pose.aspectRatio ?? 1
  const [wx, wy] = pose.wrist ?? [0.5, 0.8]
  return points
    .map((p) => rotate(rotate(rotate(p, [1, 0, 0], rx), [0, 1, 0], ry), [0, 0, 1], rz))
    .map(([x, y, z]) => ({ x: wx + (x * s) / aspect, y: wy + y * s, z: (z * s) / aspect }))
}
