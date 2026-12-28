import { describe, expect, it } from 'vitest'
import type { SmoothedHand } from '../ai/smoothing'
import { COLORS, drawFrame, HAND_EDGES, type DisplayMode } from './displayModes'

interface Recorded {
  calls: string[]
  strokes: string[]
}

function fakeContext(withFilter = true) {
  const recorded: Recorded = { calls: [], strokes: [] }
  const ctx = {
    canvas: { width: 640, height: 360 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save: () => recorded.calls.push('save'),
    restore: () => recorded.calls.push('restore'),
    setTransform: (...m: number[]) => recorded.calls.push(`setTransform ${m.join(',')}`),
    drawImage: () => recorded.calls.push(`drawImage ${withFilter ? ctx.filter : 'none'}`),
    fillRect: () => recorded.calls.push(`fillRect ${ctx.fillStyle}`),
    getImageData: () => ({ data: new Uint8ClampedArray([200, 100, 50, 255]) }),
    putImageData: (image: { data: Uint8ClampedArray }) => recorded.calls.push(`putImageData ${[...image.data].join(',')}`),
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => recorded.strokes.push(ctx.strokeStyle),
    arc: () => {},
    fill: () => {},
    filter: 'none',
  }
  if (!withFilter) delete (ctx as Partial<typeof ctx>).filter
  return { ctx: ctx as unknown as CanvasRenderingContext2D, recorded }
}

const landmarks = Array.from({ length: 21 }, (_, i) => ({ x: i / 21, y: 0.5, z: 0 }))
const hands: SmoothedHand[] = [
  { hand: 'right', trackingValid: true, landmarks },
  { hand: 'left', trackingValid: true, landmarks },
]
const video = {} as CanvasImageSource
const options = { targetHand: 'right' as const, mirrored: false }

function draw(mode: DisplayMode, drawOptions = options, withFilter = true): Recorded {
  const { ctx, recorded } = fakeContext(withFilter)
  drawFrame(mode, ctx, video, hands, drawOptions)
  return recorded
}

describe('drawFrame', () => {
  it('original: the camera frame only', () => {
    const recorded = draw('original')
    expect(recorded.calls).toEqual(['save', 'drawImage none', 'restore'])
    expect(recorded.strokes).toEqual([])
  })

  it('processed: the camera frame in grayscale, also without canvas filters', () => {
    expect(draw('processed').calls).toEqual(['save', 'drawImage grayscale(1)', 'restore'])
    const y = (77 * 200 + 150 * 100 + 29 * 50) >> 8
    expect(draw('processed', options, false).calls).toEqual(['save', 'drawImage none', `putImageData ${y},${y},${y},255`, 'restore'])
  })

  it('ai_overlay: the frame and every bone, the target hand in its own colour', () => {
    const recorded = draw('ai_overlay')
    expect(recorded.calls).toEqual(['save', 'drawImage none', 'restore'])
    expect(recorded.strokes).toEqual([...HAND_EDGES.map(() => COLORS.target), ...HAND_EDGES.map(() => COLORS.otherHand)])
  })

  it('skeleton_only: the bones on a plain background, no camera frame', () => {
    const recorded = draw('skeleton_only')
    expect(recorded.calls).toEqual(['save', `fillRect ${COLORS.background}`, 'restore'])
    expect(recorded.strokes).toHaveLength(2 * HAND_EDGES.length)
  })

  it('mirrors the frame and the bones together', () => {
    expect(draw('ai_overlay', { ...options, mirrored: true }).calls[1]).toBe('setTransform -1,0,0,1,640,0')
  })

  it('shows a paused target hand in the warning colour', () => {
    const { ctx, recorded } = fakeContext()
    drawFrame('skeleton_only', ctx, video, [{ hand: 'right', trackingValid: false, landmarks }], options)
    expect(new Set(recorded.strokes)).toEqual(new Set([COLORS.targetPaused]))
  })
})
