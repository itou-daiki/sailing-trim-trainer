import { describe, expect, it } from 'vitest'
import { calculateTrim, targetControls } from './trimModel'
import { compareShapeChange, controlRestriction, controlMove, focusForControl } from './shapeComparison'

describe('shape comparison', () => {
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
    const delta = compareShapeChange(before, after, 'cunningham')

    expect(delta.sail).toBe('main')
    expect(delta.level).toBe('middle')
    expect(delta.draftPositionPoints).toBeLessThan(0)
  })

  it('records the strongest vang response at the upper stripe', () => {
    const controls = targetControls('420', 90, 12)
    const before = calculateTrim('420', 90, 12, { ...controls, vang: 0 })
    const after = calculateTrim('420', 90, 12, { ...controls, vang: 100 })
    const delta = compareShapeChange(before, after, 'vang')

    expect(delta.level).toBe('upper')
    expect(delta.twistDegrees).toBeLessThan(0)
    expect(delta.twistDegrees).toBeCloseTo(
      (after.actual.main.sections.upper.twist - after.actual.main.sections.lower.twist) -
      (before.actual.main.sections.upper.twist - before.actual.main.sections.lower.twist),
    )
  })
})
