import type { Landmark } from '@visionflow/shared'
import fixture from './fixtures/realHands.json'
import type { TestFrame } from './feed'

export type RealSegment = keyof typeof fixture.segments

/** Frame width / height of the video a segment was taken from. */
export const realAspectRatio = (segment: RealSegment): number => fixture.segments[segment].aspectRatio

/** MediaPipe landmarks of one segment of a real video, 15 FPS. See fixtures/README.md. */
export function realHands(segment: RealSegment): TestFrame[] {
  return fixture.segments[segment].frames.map((row) => {
    if (row === null) return null
    const [score, ...xyz] = row
    const landmarks: Landmark[] = []
    for (let i = 0; i < xyz.length; i += 3) landmarks.push({ x: xyz[i]!, y: xyz[i + 1]!, z: xyz[i + 2]! })
    return { landmarks, score: score! }
  })
}
