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
  processedImage: HTMLImageElement | null
  displayMode: DisplayMode
  filterMode: FilterMode
  mirror: boolean
  hands: HandResult[]
  exercise: ExerciseResult | null
  serverConsent: boolean
}): void {
  const {
    ctx,
    width,
    height,
    video,
    processedImage,
    displayMode,
    filterMode,
    mirror,
    hands,
    exercise,
    serverConsent,
  } = params

  ctx.save()
  ctx.clearRect(0, 0, width, height)

  // Skeleton Only mode: hide raw video locally, render 21 landmarks on dark grid
  if (displayMode === 'skeleton-only') {
    ctx.fillStyle = '#090f1a'
    ctx.fillRect(0, 0, width, height)
    drawGrid(ctx, width, height)

    if (serverConsent) {
      drawHands(ctx, hands, width, height, mirror)
      if (exercise) {
        drawExerciseHud(ctx, exercise, width)
      }
      ctx.restore()
      return
    }

    // Prompt to enable consent if not yet streaming
    ctx.fillStyle = 'rgba(148, 163, 184, 0.12)'
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)'
    ctx.lineWidth = 1.5
    const boxW = Math.min(width - 32, 420)
    const boxH = 80
    const boxX = (width - boxW) / 2
    const boxY = (height - boxH) / 2
    roundRect(ctx, boxX, boxY, boxW, boxH, 12)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = '#e2e8f0'
    ctx.font = '600 14px ui-sans-serif, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('SKELETON ONLY VIEW', width / 2, boxY + 30)

    ctx.fillStyle = '#94a3b8'
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif'
    ctx.fillText('Enable the Consent toggle above to stream frames and render landmarks.', width / 2, boxY + 54)

    ctx.restore()
    return
  }

  // Draw base video (either server-returned processed image or local camera)
  const useServerImg =
    (displayMode === 'processed' || displayMode === 'ai-overlay') &&
    processedImage !== null &&
    processedImage.complete &&
    processedImage.naturalWidth > 0

  ctx.save()
  if (mirror) {
    ctx.translate(width, 0)
    ctx.scale(-1, 1)
  }

  if (useServerImg) {
    ctx.drawImage(processedImage!, 0, 0, width, height)
  } else {
    if (displayMode === 'processed' || displayMode === 'ai-overlay') {
      ctx.filter = getCanvasFilterCss(filterMode)
    }
    ctx.drawImage(video, 0, 0, width, height)
    ctx.filter = 'none'
  }
  ctx.restore()

  // Overlay 21 hand landmarks when in AI Overlay mode
  if (displayMode === 'ai-overlay' && serverConsent) {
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

    const strokeColor = hIdx === 0 ? '#2dd4bf' : '#38bdf8'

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
  const pad = 12
  const panelW = 196
  const panelH = 66
  const x = width - panelW - pad
  const y = pad

  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)'
  ctx.strokeStyle = ex.tracking_valid
    ? 'rgba(45, 212, 191, 0.55)'
    : 'rgba(148, 163, 184, 0.35)'
  ctx.lineWidth = 1
  roundRect(ctx, x, y, panelW, panelH, 10)
  ctx.fill()
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif'
  ctx.fillStyle = '#94a3b8'
  ctx.fillText('HAND OPEN–CLOSE', x + 10, y + 18)

  ctx.font = '700 16px ui-monospace, SFMono-Regular, monospace'
  ctx.fillStyle =
    ex.hand_state === 'OPEN'
      ? '#2dd4bf'
      : ex.hand_state === 'CLOSED'
        ? '#f59e0b'
        : '#cbd5e1'
  ctx.fillText(ex.hand_state, x + 10, y + 39)

  ctx.textAlign = 'right'
  ctx.fillStyle = '#f8fafc'
  ctx.fillText(`Reps: ${ex.rep_count}`, x + panelW - 10, y + 39)

  // Openness bar
  const barX = x + 10
  const barY = y + 48
  const barW = panelW - 20
  ctx.fillStyle = 'rgba(148, 163, 184, 0.25)'
  roundRect(ctx, barX, barY, barW, 8, 4)
  ctx.fill()
  ctx.fillStyle = '#2dd4bf'
  roundRect(ctx, barX, barY, Math.max(4, barW * ex.openness), 8, 4)
  ctx.fill()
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
