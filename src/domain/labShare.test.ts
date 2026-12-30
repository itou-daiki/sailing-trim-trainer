import { describe, expect, it } from 'vitest'
import { labSnapshotUrl, parseLabSnapshot, sameLabSettings } from './labShare'
import { targetControls } from './trimModel'

describe('shape lab sharing', () => {
  const oldLink = 'mode=lab&boat=420&twa=45&tws=10&vang=50&cunningham=20&outhaul=70&chock=25&jibHeight=50'

  it('keeps the chosen section without adding history or changing old control fields', () => {
    const received = parseLabSnapshot(oldLink)!
    for (const sail of ['main', 'jib'] as const) {
      for (const level of ['upper', 'middle', 'lower'] as const) {
        const section = { sail, level }
        const url = new URL(labSnapshotUrl('https://example.org/?section=old#controls', { ...received, section }))
        expect(url.search).toBe('?' + oldLink + '&section=' + sail + '-' + level)
        expect(parseLabSnapshot(url.search)).toEqual({ ...received, section })
      }
    }
  })

  it.each(['jib-lower-extra', 'main-other', 'other-upper', 'main-upper&section=jib-lower', ''])(
    'ignores an unusable optional section %s while preserving the legacy setup', (section) => {
      expect(parseLabSnapshot(oldLink + '&section=' + section)).toEqual(parseLabSnapshot(oldLink))
    },
  )

  it('only labels the original settings as shared, regardless of the viewing height', () => {
    const received = parseLabSnapshot(oldLink)!
    const copy = parseLabSnapshot(oldLink + '&section=main-middle')!
    expect(sameLabSettings(received, copy)).toBe(true)
    expect(sameLabSettings(received, { ...copy, boat: '470' })).toBe(false)
    expect(sameLabSettings(received, { ...copy, angle: 90 })).toBe(false)
    expect(sameLabSettings(received, { ...copy, windSpeed: 4 })).toBe(false)
    for (const key of ['vang', 'cunningham', 'outhaul', 'chock', 'jibHeight'] as const) {
      expect(sameLabSettings(received, { ...copy, controls: { ...copy.controls, [key]: 99 } })).toBe(false)
    }
    const other = { boat: '470', angle: 90, windSpeed: 8, controls: targetControls('470', 90, 8) } as const
    for (const key of ['forePuller', 'aftPuller', 'jibLeadForeAft'] as const) {
      expect(sameLabSettings(other, { ...other, controls: { ...other.controls, [key]: 37 } })).toBe(false)
    }
  })

  const rigNoteWinds = Array.from({ length: 15 }, (_, i) => i + 4)
  it.each(rigNoteWinds)('preserves all RIG NOTE chock and signed puller marks at %i kt', speed => {
    for (const boat of ['420', '470'] as const) {
      const [min, max] = boat === '420' ? [0, 20] : [-100, 100]
      for (let mark = min; mark <= max; mark += 5) {
        const rig = boat === '420'
          ? { chock: mark * 5, jibHeight: 50 }
          : { forePuller: Math.max(0, mark), aftPuller: Math.max(0, -mark), jibLeadForeAft: 50 }
        const controls = { vang: 50, cunningham: 20, outhaul: 70, ...rig }
        const query = new URLSearchParams(`mode=lab&boat=${boat}&twa=45&tws=${speed}`)
        for (const [key, value] of Object.entries(controls)) query.set(key, String(value))
        const snapshot = parseLabSnapshot(query.toString())
        expect(snapshot).toMatchObject({ boat, angle: 45, windSpeed: speed, controls })
        const outgoing = labSnapshotUrl('https://example.org/?challenge=x#trim-controls', snapshot!)
        expect(outgoing).toBe('https://example.org/?' + query)
      }
    }
  })

  it('round-trips a 470 lab condition without simultaneous puller tension', () => {
    const controls = {
      ...targetControls('470', 90, 12),
      vang: 17,
      cunningham: 28,
      outhaul: 39,
      forePuller: 51,
      aftPuller: 62,
      jibLeadForeAft: 73,
    }
    const url = labSnapshotUrl('https://example.com/app/?challenge=x#test', {
      boat: '470',
      angle: 90,
      windSpeed: 12,
      controls,
    })
    const parsed = parseLabSnapshot(new URL(url).search)

    expect(parsed).toMatchObject({ boat: '470', angle: 90, windSpeed: 12 })
    expect(parsed?.controls.vang).toBe(17)
    expect(parsed?.controls.forePuller).toBe(0)
    expect(parsed?.controls.aftPuller).toBe(62)
    expect(parsed?.controls.jibLeadForeAft).toBe(73)
    expect(new URL(url).searchParams.get('forePuller')).toBe('0')
    expect(new URL(url).searchParams.get('aftPuller')).toBe('62')
    expect(url).not.toContain('challenge=')
  })

  it.each(['twa=151', 'twa=44.5', 'tws=19', 'tws=5.5', 'vang=0x11', 'vang=10&vang=99'])(
    'rejects shared values the sliders cannot represent unambiguously (%s)',
    (value) => {
      const query = 'mode=lab&boat=420&twa=45&tws=8&vang=20&cunningham=40&outhaul=10&chock=50&jibHeight=20'
      const field = value.split('=')[0]
      expect(parseLabSnapshot(query)).toBeDefined()
      expect(parseLabSnapshot(query.replace(new RegExp(field + '=\\d+'), value))).toBeUndefined()
    },
  )

  it('rejects incomplete or out-of-range shared conditions', () => {
    expect(parseLabSnapshot('?mode=lab&boat=420&twa=45&tws=8')).toBeUndefined()
    expect(parseLabSnapshot('?mode=lab&boat=420&twa=999&tws=8')).toBeUndefined()
  })
})
