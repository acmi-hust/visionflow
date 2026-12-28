import type { Hand } from '@visionflow/shared'
import type { SmoothedHand } from '../ai/smoothing'

export const DISPLAY_MODES = ['original', 'processed', 'ai_overlay', 'skeleton_only'] as const
export type DisplayMode = (typeof DISPLAY_MODES)[number]

export interface DrawOptions {
  targetHand: Hand
  /** Flip horizontally, so the patient sees the camera as a mirror. */
  mirrored: boolean
}

/** Bones between the 21 MediaPipe hand landmarks. */
export const HAND_EDGES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
]

export const COLORS = {
  target: '#4ade80',
  targetPaused: '#fbbf24',
  otherHand: '#94a3b8',
  background: '#0f172a',
} as const

type Draw = (ctx: CanvasRenderingContext2D, video: CanvasImageSource, hands: readonly SmoothedHand[], options: DrawOptions) => void

const DRAW: Record<DisplayMode, Draw> = {
  original: (ctx, video) => drawVideo(ctx, video),
  processed: (ctx, video) => drawGrayscale(ctx, video),
  ai_overlay: (ctx, video, hands, options) => {
    drawVideo(ctx, video)
    drawHands(ctx, hands, options.targetHand)
  },
  skeleton_only: (ctx, _video, hands, options) => {
    ctx.fillStyle = COLORS.background
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    drawHands(ctx, hands, options.targetHand)
  },
}

/** Draws one display frame of `mode` over the whole canvas. */
export function drawFrame(
  mode: DisplayMode,
  ctx: CanvasRenderingContext2D,
  video: CanvasImageSource,
  hands: readonly SmoothedHand[],
  options: DrawOptions,
): void {
  ctx.save()
  if (options.mirrored) ctx.setTransform(-1, 0, 0, 1, ctx.canvas.width, 0)
  DRAW[mode](ctx, video, hands, options)
  ctx.restore()
}

function drawVideo(ctx: CanvasRenderingContext2D, video: CanvasImageSource): void {
  ctx.drawImage(video, 0, 0, ctx.canvas.width, ctx.canvas.height)
}

/** Canvas filters are missing on older Safari; there the pixels are converted directly. */
function supportsFilter(ctx: CanvasRenderingContext2D): boolean {
  return typeof (ctx as { filter?: unknown }).filter === 'string'
}

function drawGrayscale(ctx: CanvasRenderingContext2D, video: CanvasImageSource): void {
  if (supportsFilter(ctx)) {
    ctx.filter = 'grayscale(1)'
    drawVideo(ctx, video)
    ctx.filter = 'none'
    return
  }
  drawVideo(ctx, video)
  const { width, height } = ctx.canvas
  const image = ctx.getImageData(0, 0, width, height)
  const p = image.data
  for (let i = 0; i < p.length; i += 4) {
    const y = (77 * p[i]! + 150 * p[i + 1]! + 29 * p[i + 2]!) >> 8
    p[i] = p[i + 1] = p[i + 2] = y
  }
  ctx.putImageData(image, 0, 0)
}

function handColor(hand: SmoothedHand, targetHand: Hand): string {
  if (hand.hand !== targetHand) return COLORS.otherHand
  return hand.trackingValid ? COLORS.target : COLORS.targetPaused
}

function drawHands(ctx: CanvasRenderingContext2D, hands: readonly SmoothedHand[], targetHand: Hand): void {
  const { width, height } = ctx.canvas
  const radius = Math.max(2, width / 240)
  ctx.lineWidth = Math.max(2, width / 320)
  for (const hand of hands) {
    const points = hand.landmarks
    ctx.strokeStyle = ctx.fillStyle = handColor(hand, targetHand)
    for (const [a, b] of HAND_EDGES) {
      ctx.beginPath()
      ctx.moveTo(points[a]!.x * width, points[a]!.y * height)
      ctx.lineTo(points[b]!.x * width, points[b]!.y * height)
      ctx.stroke()
    }
    for (const point of points) {
      ctx.beginPath()
      ctx.arc(point.x * width, point.y * height, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}
