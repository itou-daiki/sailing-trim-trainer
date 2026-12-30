import { describe, expect, it } from 'vitest'
import { calculateTrim, targetControls } from './trimModel'
import { compareShapeChange, controlRestriction, controlMove, focusForControl, moveSummary, sectionPrompt, stripeReadings } from './shapeComparison'

describe('shape comparison', () => {
  it('only suggests the first vang experiment in free practice at the upper main', () => {
    expect(sectionPrompt(focusForControl('vang'), 'free')).toContain('バング')
    expect(sectionPrompt(focusForControl('vang'), 'challenge')).not.toContain('バング')
    expect(sectionPrompt({ sail: 'main', level: 'middle' }, 'challenge')).toContain('メイン中部 50%')
    expect(sectionPrompt({ sail: 'jib', level: 'upper' }, 'free')).toContain('ジブ上部 75%')
  })

  it('rounds either sign consistently when mesh projection introduces floating point noise', () => {
    for (const sign of [1, -1]) {
      for (const noise of [0, -1e-13, 1e-13]) {
        const readings = stripeReadings({
          level: 'upper',
          draftDepthPoints: sign * 0.05 + noise,
          draftPositionPoints: sign * 0.049 + noise,
          twistDegrees: sign * 0.05 + noise,
        }, 'previous')
        expect(readings.depth.value).toBe(sign === 1 ? '+0.1pt' : '−0.1pt')
        expect(readings.position.direction).toBe('判別困難')
        expect(readings.twist.direction).toBe(sign === 1 ? '開いた' : '閉じた')
      }
    }
  })

  it('reads the selected stripe with the same sign and reference as the table', () => {
    const start = { ...targetControls('470', 45, 15), cunningham: 20 }
    const before = calculateTrim('470', 45, 15, start)
    const after = calculateTrim('470', 45, 15, { ...start, cunningham: 100 })
    const move = { control: 'cunningham', from: 20, to: 100 } as const
    const upper = { sail: 'main', level: 'upper' } as const
    expect(moveSummary(before, after, move, upper, 'previous')).toBe('メイン上部 75%の最大位置 −6.5pt 前へ移動')
    expect(moveSummary(before, after, move, upper, 'target')).toContain('前寄り')
    expect(moveSummary(before, after, move, { sail: 'main', level: 'middle' }, 'previous')).toContain('−5.6pt')
  })

  it('does not infer a direction from a sub-display difference or from the twist origin', () => {
    const start = { ...targetControls('420', 90, 18), outhaul: 70 }
    const before = calculateTrim('420', 90, 18, start)
    const lower = { sail: 'main', level: 'lower' } as const
    const read = (to: number) => moveSummary(before, calculateTrim('420', 90, 18, { ...start, outhaul: to }),
      { control: 'outhaul', from: 70, to }, lower, 'previous')
    expect(read(69)).toContain('≈ 0 判別困難')
    expect(read(71)).toContain('≈ 0 判別困難')
    expect(read(68)).toContain('≈ 0 判別困難')
    expect(read(67)).toContain('+0.1pt 深くなった')
    expect(read(73)).toContain('−0.1pt 浅くなった')
    expect(read(0)).toContain('+1.7pt 深くなった')
    expect(moveSummary(before, before, { control: 'vang', from: 50, to: 60 }, lower, 'previous')).toContain('ねじれの基点')
  })

  it('keeps the other controls fixed, including the opposite puller', () => {
    const start = { ...targetControls('470', 45, 12), forePuller: 0, aftPuller: 25 }
    expect(controlRestriction('waiting', 'forePuller', start)).toContain('アフタープラー')
    expect(controlRestriction('waiting', 'aftPuller', start)).toBeUndefined()
    expect(controlRestriction('vang', 'vang', start)).toBeUndefined()
    expect(controlRestriction('vang', 'outhaul', start)).toContain('バング')
    expect(controlRestriction('free', 'forePuller', start)).toBeUndefined()
  })

  it('reports both ends of a free puller switch and restores the other line at the starting mark', () => {
    const start = { ...targetControls('470', 45, 12), forePuller: 0, aftPuller: 25 }
    const switched = controlMove(start, 'forePuller', 80)
    expect(switched.controls).toEqual({ ...start, forePuller: 80, aftPuller: 0 })
    expect(switched.move?.released).toEqual({ control: 'aftPuller', from: 25 })
    expect(controlMove(start, 'forePuller', 0)).toEqual({ controls: start, move: undefined })
  })

  it('selects the stripe where each control is easiest to observe', () => {
    expect(focusForControl('vang')).toEqual({ sail: 'main', level: 'upper' })
    expect(focusForControl('outhaul')).toEqual({ sail: 'main', level: 'lower' })
    expect(focusForControl('jibHeight')).toEqual({ sail: 'jib', level: 'upper' })
  })

  it('records cunningham movement as a forward draft change', () => {
    const controls = targetControls('470', 45, 16)
    const before = calculateTrim('470', 45, 16, { ...controls, cunningham: 0 })
    const after = calculateTrim('470', 45, 16, { ...controls, cunningham: 100 })
    const delta = compareShapeChange(before, after, focusForControl('cunningham'))

    expect(delta.sail).toBe('main')
    expect(delta.level).toBe('middle')
    expect(delta.draftPositionPoints).toBeLessThan(0)
  })

  it('records the strongest vang response at the upper stripe', () => {
    const controls = targetControls('420', 90, 12)
    const before = calculateTrim('420', 90, 12, { ...controls, vang: 0 })
    const after = calculateTrim('420', 90, 12, { ...controls, vang: 100 })
    const delta = compareShapeChange(before, after, focusForControl('vang'))

    expect(delta.level).toBe('upper')
    expect(delta.twistDegrees).toBeLessThan(0)
    expect(delta.twistDegrees).toBeCloseTo(
      (after.actual.main.sections.upper.twist - after.actual.main.sections.lower.twist) -
      (before.actual.main.sections.upper.twist - before.actual.main.sections.lower.twist),
    )
  })
})
