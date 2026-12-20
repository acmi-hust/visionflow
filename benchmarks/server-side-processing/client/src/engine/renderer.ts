import type { DisplayMode, ExerciseResult, FilterMode, HandResult } from '../types'

// MediaPipe 21 Hand Landmark bone connections
export const HAND_CONNECTIONS: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring
  [13, 17], [17, 18], [18, 19], [19, 20], // Pinky
  [0, 17],                              // Palm base
]

const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20])

export function getCanvasFilterCss(filterMode: FilterMode): string {
  switch (filterMode) {
    case 1:
      return 'grayscale(100%)'
    case 2:
      return 'contrast(135%) saturate(110%)'
    case 3:
      return 'contrast(160%) brightness(85%)'
    default:
      return 'none'
  }
}

export function renderFrameToCanvas(params: {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  video: HTMLVideoElement
  processedBitmap: ImageBitmap | null
  displayMode: DisplayMode
  filterMode: FilterMode
  mirror: boolean
  hands: HandResult[]
  exercise: ExerciseResult | null
}): void {
  const {
    ctx,
    width,
    height,
    video,
    processedBitmap,
    displayMode,
    filterMode,
    mirror,
    hands,
    exercise,
  } = params

  ctx.save()
  ctx.clearRect(0, 0, width, height)

  // Skeleton Only mode: dark grid + 21 landmarks
  if (displayMode === 'skeleton-only') {
    ctx.fillStyle = '#090f1a'
    ctx.fillRect(0, 0, width, height)
    drawGrid(ctx, width, height)
    drawHands(ctx, hands, width, height, mirror)
    if (exercise) {
      drawExerciseHud(ctx, exercise, width)
    }
    ctx.restore()
    return
  }

  // Draw base video (either off-thread decoded server bitmap or local camera)
  const useServerImg =
    (displayMode === 'processed' || displayMode === 'ai-overlay') &&
    processedBitmap !== null &&
    processedBitmap.width > 0

  ctx.save()
  if (mirror) {
    ctx.translate(width, 0)
    ctx.scale(-1, 1)
  }

  if (useServerImg) {
    ctx.drawImage(processedBitmap!, 0, 0, width, height)
  } else {
    if (displayMode === 'processed' || displayMode === 'ai-overlay') {
      ctx.filter = getCanvasFilterCss(filterMode)
    }
    ctx.drawImage(video, 0, 0, width, height)
    ctx.filter = 'none'
  }
  ctx.restore()

  // Overlay 21 hand landmarks when in AI Overlay mode
  if (displayMode === 'ai-overlay') {
    drawHands(ctx, hands, width, height, mirror)
    if (exercise) {
      drawExerciseHud(ctx, exercise, width)
    }
  }

  ctx.restore()
}

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)'
  ctx.lineWidth = 1
  const step = 32
  ctx.beginPath()
  for (let x = 0; x <= w; x += step) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
  }
  for (let y = 0; y <= h; y += step) {
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
  }
  ctx.stroke()
}

function drawHands(
  ctx: CanvasRenderingContext2D,
  hands: HandResult[],
  width: number,
  height: number,
  mirror: boolean
): void {
  for (let hIdx = 0; hIdx < hands.length; hIdx++) {
    const hand = hands[hIdx]
    const lms = hand.landmarks
    if (!lms || lms.length < 21) continue

    const mapX = (nx: number) => (mirror ? (1 - nx) * width : nx * width)
    const mapY = (ny: number) => ny * height

    const strokeColor = hand.handedness === 'Right' ? '#38bdf8' : '#2dd4bf'

    // Connections
    ctx.strokeStyle = strokeColor
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(mapX(lms[a][0]), mapY(lms[a][1]))
      ctx.lineTo(mapX(lms[b][0]), mapY(lms[b][1]))
    }
    ctx.stroke()

    // Joints
    for (let i = 0; i < lms.length; i++) {
      const x = mapX(lms[i][0])
      const y = mapY(lms[i][1])
      const isTip = FINGERTIP_INDICES.has(i)
      ctx.beginPath()
      ctx.arc(x, y, isTip ? 5 : 3.2, 0, Math.PI * 2)
      ctx.fillStyle = isTip ? '#f59e0b' : '#ffffff'
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#0f172a'
      ctx.stroke()
    }

    // Handedness pill near wrist
    const wx = mapX(lms[0][0])
    const wy = Math.min(height - 14, mapY(lms[0][1]) + 22)
    const label = `${hand.handedness} ${(hand.score * 100).toFixed(0)}%`
    ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace'
    const textW = ctx.measureText(label).width
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)'
    roundRect(ctx, wx - textW / 2 - 8, wy - 13, textW + 16, 20, 6)
    ctx.fill()
    ctx.fillStyle = strokeColor
    ctx.textAlign = 'center'
    ctx.fillText(label, wx, wy + 1)
  }
}

function drawExerciseHud(
  ctx: CanvasRenderingContext2D,
  ex: ExerciseResult,
  width: number
): void {
  const pad = 10
  const panelW = Math.min(220, width - pad * 2)
  const showDual =
    ex.left.tracking_valid ||
    ex.right.tracking_valid ||
    ex.left.rep_count > 0 ||
    ex.right.rep_count > 0
  const panelH = showDual ? 104 : 64
  const x = width - panelW - pad
  const y = pad

  ctx.fillStyle = 'rgba(15, 23, 42, 0.80)'
  ctx.strokeStyle = ex.tracking_valid
    ? 'rgba(45, 212, 191, 0.55)'
    : 'rgba(148, 163, 184, 0.35)'
  ctx.lineWidth = 1
  roundRect(ctx, x, y, panelW, panelH, 10)
  ctx.fill()
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif'
  ctx.fillStyle = '#94a3b8'
  ctx.fillText('HAND OPEN–CLOSE (L / R)', x + 10, y + 16)

  const rows = [
    { label: 'L', accent: '#2dd4bf', data: ex.left, yOff: y + 34 },
    { label: 'R', accent: '#38bdf8', data: ex.right, yOff: y + 72 },
  ]

  for (const row of rows) {
    if (!showDual && row.label === 'R') continue
    const d = row.data

    ctx.textAlign = 'left'
    ctx.font = '700 13px ui-monospace, SFMono-Regular, monospace'
    ctx.fillStyle = row.accent
    ctx.fillText(row.label, x + 10, row.yOff)

    ctx.fillStyle =
      d.hand_state === 'OPEN'
        ? '#2dd4bf'
        : d.hand_state === 'CLOSED'
          ? '#f59e0b'
          : '#94a3b8'
    ctx.fillText(d.hand_state, x + 28, row.yOff)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#f8fafc'
    ctx.fillText(`Reps: ${d.rep_count}`, x + panelW - 10, row.yOff)

    // Openness bar
    const barX = x + 10
    const barY = row.yOff + 7
    const barW = panelW - 20
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)'
    roundRect(ctx, barX, barY, barW, 6, 3)
    ctx.fill()
    ctx.fillStyle = row.accent
    roundRect(ctx, barX, barY, Math.max(3, barW * d.openness), 6, 3)
    ctx.fill()
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
