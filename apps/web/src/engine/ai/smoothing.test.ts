import { describe, expect, it } from 'vitest'
import { LandmarkSmoother, OneEuroFilter } from './smoothing'

/** Filter a step from 0 to 0.1 at `fps` and return the output at `atMs`. */
function stepResponse(fps: number, atMs: number): number {
  const filter = new OneEuroFilter()
  filter.filter(0, 0)
  let value = 0
  for (let i = 1; (i * 1000) / fps <= atMs + 1e-6; i++) value = filter.filter(0.1, (i * 1000) / fps)
  return value
}

const point = (x: number) => [{ x, y: 0.5, z: 0 }]

describe('OneEuroFilter', () => {
  it('passes the first value through and keeps a constant input constant', () => {
    const filter = new OneEuroFilter()
    expect(filter.filter(0.4, 0)).toBe(0.4)
    expect(filter.filter(0.4, 66)).toBeCloseTo(0.4, 10)
  })

  it('follows a step without overshoot', () => {
    const values = [100, 200, 400].map((ms) => stepResponse(30, ms))
    expect(values[0]).toBeLessThan(values[1]!)
    expect(values[1]).toBeLessThan(values[2]!)
    expect(values[2]).toBeLessThan(0.1)
    expect(values[2]).toBeGreaterThan(0.095)
  })

  it('smooths by time, so 15 and 30 FPS give nearly the same output', () => {
    expect(Math.abs(stepResponse(15, 200) - stepResponse(30, 200))).toBeLessThan(0.006)
    expect(Math.abs(stepResponse(15, 400) - stepResponse(30, 400))).toBeLessThan(0.002)
  })

  it('lags less on fast moves when beta is higher', () => {
    const lag = (beta: number) => {
      const filter = new OneEuroFilter({ beta })
      let value = 0
      for (let i = 0; i <= 15; i++) value = filter.filter(i * 0.1, i * 66.7)
      return 1.5 - value
    }
    expect(lag(1)).toBeLessThan(lag(0))
  })
})

describe('LandmarkSmoother', () => {
  it('draws nothing before the first result', () => {
    expect(new LandmarkSmoother().sample(0)).toEqual([])
  })

  it('draws half way when a result arrives, then eases to it over half an interval', () => {
    const smoother = new LandmarkSmoother({ minCutoff: 1e6 })
    smoother.push([{ hand: 'left', trackingValid: true, landmarks: point(0.2) }], 0)
    smoother.push([{ hand: 'left', trackingValid: true, landmarks: point(0.4) }], 66)

    expect(smoother.sample(66)[0]!.landmarks[0]!.x).toBeCloseTo(0.3, 3)
    expect(smoother.sample(99)[0]!.landmarks[0]!.x).toBeCloseTo(0.4, 3)
    expect(smoother.sample(120)[0]!.landmarks[0]!.x).toBeCloseTo(0.4, 3)
  })

  it('keeps each hand separately', () => {
    const smoother = new LandmarkSmoother()
    smoother.push(
      [
        { hand: 'left', trackingValid: true, landmarks: point(0.7) },
        { hand: 'right', trackingValid: false, landmarks: point(0.3) },
      ],
      0,
    )
    const drawn = smoother.sample(0)
    expect(drawn.map((h) => [h.hand, h.trackingValid, h.landmarks[0]!.x])).toEqual([
      ['left', true, 0.7],
      ['right', false, 0.3],
    ])
  })

  it('stops drawing a hand after holdMs without results and restarts it unfiltered', () => {
    const smoother = new LandmarkSmoother({ holdMs: 250 })
    smoother.push([{ hand: 'left', trackingValid: true, landmarks: point(0.2) }], 0)
    expect(smoother.sample(250)).toHaveLength(1)
    expect(smoother.sample(251)).toEqual([])

    smoother.push([{ hand: 'left', trackingValid: true, landmarks: point(0.8) }], 400)
    expect(smoother.sample(400)[0]!.landmarks[0]!.x).toBe(0.8)
  })
})
