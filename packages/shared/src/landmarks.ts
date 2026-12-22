import { z } from 'zod'
import { handSchema, type Hand } from './common'

/** MediaPipe always returns 21 points per hand. */
export const LANDMARKS_PER_HAND = 21

export const landmarkSchema = z.object({ x: z.number(), y: z.number(), z: z.number() })
export type Landmark = z.infer<typeof landmarkSchema>

export const handFrameSchema = z.object({
  hand: handSchema,
  trackingValid: z.boolean(),
  repCount: z.int().min(0).max(65535),
  /** MediaPipe confidence, 0 to 1. */
  score: z.number().min(0).max(1),
  landmarks: z.array(landmarkSchema).length(LANDMARKS_PER_HAND),
})
export type HandFrame = z.infer<typeof handFrameSchema>

/** One AI result. Used live (WebRTC DataChannel) and in replay files (R2). */
export const landmarkFrameSchema = z.object({
  /** Increases by 1 per frame, so the receiver can drop late frames. */
  seq: z.int().min(0),
  /** Milliseconds since the session started. */
  timestampMs: z.number().min(0),
  /** Empty when no hand is visible. */
  hands: z.array(handFrameSchema).max(2),
})
export type LandmarkFrame = z.infer<typeof landmarkFrameSchema>

/*
 * Binary layout, little-endian. About 4 KB/s for one hand at 15 FPS, versus ~20 KB/s as JSON.
 *
 * Header, 20 bytes              Each hand, 260 bytes
 *  0  uint32   magic "VFL1"      0  uint8    hand (0 = left, 1 = right)
 *  4  uint32   seq               1  uint8    trackingValid (0 or 1)
 *  8  float64  timestampMs       2  uint16   repCount
 * 16  uint8    number of hands   4  float32  score
 * 17  3 unused bytes             8  21 x (float32 x, y, z)
 */
const MAGIC = 0x314c4656 // The bytes "VFL1" read as a little-endian uint32
const HEADER_BYTES = 20
const HAND_BYTES = 260
const HAND_CODES: readonly Hand[] = ['left', 'right']

export function encodeLandmarkFrame(frame: LandmarkFrame): ArrayBuffer {
  const buffer = new ArrayBuffer(HEADER_BYTES + frame.hands.length * HAND_BYTES)
  const view = new DataView(buffer)

  view.setUint32(0, MAGIC, true) // true = little-endian
  view.setUint32(4, frame.seq, true)
  view.setFloat64(8, frame.timestampMs, true)
  view.setUint8(16, frame.hands.length)

  frame.hands.forEach((hand, handIndex) => {
    const start = HEADER_BYTES + handIndex * HAND_BYTES
    view.setUint8(start, HAND_CODES.indexOf(hand.hand))
    view.setUint8(start + 1, hand.trackingValid ? 1 : 0)
    view.setUint16(start + 2, hand.repCount, true)
    view.setFloat32(start + 4, hand.score, true)

    hand.landmarks.forEach((point, pointIndex) => {
      const offset = start + 8 + pointIndex * 12 // 3 floats x 4 bytes
      view.setFloat32(offset, point.x, true)
      view.setFloat32(offset + 4, point.y, true)
      view.setFloat32(offset + 8, point.z, true)
    })
  })

  return buffer
}

/** Throws if the data is not a valid frame: it comes from another browser, so check it first. */
export function decodeLandmarkFrame(buffer: ArrayBuffer): LandmarkFrame {
  const view = new DataView(buffer)
  if (buffer.byteLength < HEADER_BYTES || view.getUint32(0, true) !== MAGIC) {
    throw new Error('Not a LandmarkFrame')
  }

  const handCount = view.getUint8(16)
  if (buffer.byteLength !== HEADER_BYTES + handCount * HAND_BYTES) {
    throw new Error('LandmarkFrame has the wrong size')
  }

  const hands = Array.from({ length: handCount }, (_, handIndex) => {
    const start = HEADER_BYTES + handIndex * HAND_BYTES
    return {
      hand: HAND_CODES[view.getUint8(start)],
      trackingValid: view.getUint8(start + 1) === 1,
      repCount: view.getUint16(start + 2, true),
      score: view.getFloat32(start + 4, true),
      landmarks: Array.from({ length: LANDMARKS_PER_HAND }, (_, pointIndex) => {
        const offset = start + 8 + pointIndex * 12
        return {
          x: view.getFloat32(offset, true),
          y: view.getFloat32(offset + 4, true),
          z: view.getFloat32(offset + 8, true),
        }
      }),
    }
  })

  // Zod checks the values themselves, e.g. rejects NaN coordinates or an unknown hand code.
  return landmarkFrameSchema.parse({
    seq: view.getUint32(4, true),
    timestampMs: view.getFloat64(8, true),
    hands,
  })
}
