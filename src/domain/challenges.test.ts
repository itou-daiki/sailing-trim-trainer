import { describe, expect, it } from 'vitest'
import { challengeFocus, assessAdjustment, buildChallengeSetup, TRIM_CHALLENGES } from './challenges'
import { calculateTrim, targetControls } from './trimModel'

describe('trim challenges', () => {
  it('matches the observation point of the chock exercise', () => {
    const drill = TRIM_CHALLENGES.find(c => c.id === 'chock-shape-420')!
    expect(challengeFocus(drill)).toEqual({ sail: 'main', level: 'middle' })
    expect(drill.evidence.statement).toContain('中部')
  })

  it('scores a whole drag against its initial mark and ignores a return to that mark', () => {
    const drill = TRIM_CHALLENGES[0]
    const { controls } = buildChallengeSetup(drill)
    const before = calculateTrim('470', 45, 16, controls)
    const end = calculateTrim('470', 45, 16, { ...controls, cunningham: 27 })
    const score = assessAdjustment(drill, before, end, { control: 'cunningham', from: 0, to: 27 })
    expect(score?.gain).toBeGreaterThan(9)
    expect(score?.reached).toBe(false)
    expect(assessAdjustment(drill, before, before, undefined)).toBeUndefined()
  })

  it.each([[4, 'chock', 2], [9, 'vang', 36], [15, 'forePuller', 60]] as const)(
    'keeps drill %i open when the percentage passes but trim work remains',
    (order, control, to) => {
      const drill = TRIM_CHALLENGES[order - 1]
      const { boat, angle, windSpeed, controls } = buildChallengeSetup(drill)
      const before = calculateTrim(boat, angle, windSpeed, controls)
      const after = calculateTrim(boat, angle, windSpeed, { ...controls, [control]: to })
      expect(after.metrics.efficiency).toBeGreaterThanOrEqual(drill.threshold)
      expect(assessAdjustment(drill, before, after, { control, from: controls[control], to })?.reached).toBe(false)
    },
  )

  it('gives a remaining correction when the usual tolerance hides a near miss', () => {
    const drill = TRIM_CHALLENGES[1]
    const controls = targetControls('420', 45, 18)
    const near = { ...controls, vang: controls.vang - 4, cunningham: controls.cunningham - 6, outhaul: controls.outhaul - 5, chock: controls.chock - 6, jibHeight: controls.jibHeight - 6 }
    const result = calculateTrim('420', 45, 18, near, drill.threshold)
    expect(result.metrics.efficiency).toBeLessThan(drill.threshold)
    expect(result.actions.length).toBeGreaterThan(0)
  })

  it('never starts a 470 drill with both mast pullers tensioned', () => {
    for (const challenge of TRIM_CHALLENGES.filter(({ boat }) => boat === '470')) {
      const { controls } = buildChallengeSetup(challenge)
      expect(
        controls.forePuller > 0 && controls.aftPuller > 0,
        challenge.id,
      ).toBe(false)
    }
  })

  it('provides a staged path and a visible shape-evidence check for every drill', () => {
    expect(TRIM_CHALLENGES.map((challenge) => challenge.stage)).toEqual([
      'foundation', 'foundation', 'foundation',
      'class', 'class', 'class', 'class', 'class',
      'transfer',
      'class', 'class', 'class', 'class', 'transfer', 'class',
    ])

    for (const challenge of TRIM_CHALLENGES) {
      expect(['draftDepth', 'draftPosition', 'twist']).toContain(challenge.evidence.correct)
      expect(challenge.evidence.statement.length).toBeGreaterThan(12)
    }
  })

  it.each(TRIM_CHALLENGES.map((challenge) => [challenge.id, challenge] as const))(
    '%s starts with a visible problem and diagnoses the intended first control',
    (_, challenge) => {
      const setup = buildChallengeSetup(challenge)
      const result = calculateTrim(setup.boat, setup.angle, setup.windSpeed, setup.controls)

      expect(result.metrics.efficiency).toBeLessThan(challenge.threshold)
      expect(result.actions[0]?.control).toBe(challenge.prediction.correctControl)
    },
  )

  it.each(TRIM_CHALLENGES.map((challenge) => [challenge.id, challenge] as const))(
    '%s can be completed by reaching the reference range',
    (_, challenge) => {
      const setup = buildChallengeSetup(challenge)
      const target = targetControls(setup.boat, setup.angle, setup.windSpeed)
      const result = calculateTrim(setup.boat, setup.angle, setup.windSpeed, target)

      expect(result.metrics.efficiency).toBeGreaterThanOrEqual(challenge.threshold)
      expect(result.actions).toHaveLength(0)
    },
  )
})
