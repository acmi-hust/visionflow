import { describe, expect, it } from 'vitest'
import {
  decodeLandmarkFrame,
  encodeLandmarkFrame,
  LANDMARKS_PER_HAND,
  type LandmarkFrame,
} from './landmarks'

// These fractions are exact in float32, so encode + decode returns identical numbers.
const landmarks = Array.from({ length: LANDMARKS_PER_HAND }, (_, i) => ({
  x: i / 32,
  y: 0.5,
  z: -i / 64,
}))

const frame: LandmarkFrame = {
  seq: 42,
  timestampMs: 1234.5,
  hands: [
    { hand: 'left', trackingValid: true, repCount: 3, score: 0.75, landmarks },
    { hand: 'right', trackingValid: false, repCount: 300, score: 0.5, landmarks },
  ],
}

describe('LandmarkFrame binary format', () => {
  it('decodes to the same frame that was encoded', () => {
    expect(decodeLandmarkFrame(encodeLandmarkFrame(frame))).toEqual(frame)
  })

  it('uses 20 bytes plus 260 bytes per hand', () => {
    expect(encodeLandmarkFrame({ ...frame, hands: [] }).byteLength).toBe(20)
    expect(encodeLandmarkFrame(frame).byteLength).toBe(540)
  })

  it('rejects data that is not a complete frame', () => {
    expect(() => decodeLandmarkFrame(new ArrayBuffer(4))).toThrow('Not a LandmarkFrame')
    expect(() => decodeLandmarkFrame(encodeLandmarkFrame(frame).slice(0, 100))).toThrow('wrong size')
  })
})
