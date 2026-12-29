import { WIND_ANGLE, WIND_SPEED } from './course'
import { applyControlChange, targetControls } from './trimModel'
import type { BoatClass, ControlKey, TrimControls } from './types'

export type LabSnapshot = {
  boat: BoatClass
  angle: number
  windSpeed: number
  controls: TrimControls
}

const COMMON_CONTROLS: ControlKey[] = ['vang', 'cunningham', 'outhaul']
const CLASS_CONTROLS: Record<BoatClass, ControlKey[]> = {
  '420': ['chock', 'jibHeight'],
  '470': ['forePuller', 'aftPuller', 'jibLeadForeAft'],
}

function numberInRange(value: string | null, min: number, max: number) {
  if (value === null || !/^\d+$/.test(value)) return undefined
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return undefined
  return parsed
}

export function parseLabSnapshot(search: string): (LabSnapshot & { releasedForePuller?: number }) | undefined {
  const params = new URLSearchParams(search)
  for (const key of ['mode', 'boat', 'twa', 'tws']) {
    if (params.getAll(key).length !== 1) return undefined
  }
  if (params.get('mode') !== 'lab') return undefined

  const rawBoat = params.get('boat')
  if (rawBoat !== '420' && rawBoat !== '470') return undefined
  const angle = numberInRange(params.get('twa'), WIND_ANGLE.min, WIND_ANGLE.max)
  const windSpeed = numberInRange(params.get('tws'), WIND_SPEED.min, WIND_SPEED.max)
  if (angle === undefined || windSpeed === undefined) return undefined

  let controls = targetControls(rawBoat, angle, windSpeed)
  for (const key of [...COMMON_CONTROLS, ...CLASS_CONTROLS[rawBoat]]) {
    if (params.getAll(key).length !== 1) return undefined
    const value = numberInRange(params.get(key), 0, 100)
    if (value === undefined) return undefined
    controls = applyControlChange(controls, key, Math.round(value))
  }

  const snapshot = { boat: rawBoat, angle, windSpeed, controls } satisfies LabSnapshot
  const fore = Number(params.get('forePuller'))
  return rawBoat === '470' && controls.aftPuller > 0 && fore > 0
    ? { ...snapshot, releasedForePuller: fore }
    : snapshot
}

// Shared shapes carry no source id. Only explain the RIG NOTE conversion
// for values consistent with its template, without claiming provenance.
export function matchesRigTemplate({ boat, angle, controls }: LabSnapshot) {
  return angle === 45 && controls.vang === 50 && controls.cunningham === 20 &&
    controls.outhaul === 70 && (boat === '420' ? controls.jibHeight : controls.jibLeadForeAft) === 50
}

export function labSnapshotUrl(currentHref: string, snapshot: LabSnapshot) {
  const url = new URL(currentHref)
  let controls = snapshot.controls
  if (snapshot.boat === '470') {
    const supplied = snapshot.controls
    controls = { ...supplied, forePuller: 0, aftPuller: 0 }
    controls = applyControlChange(controls, 'forePuller', supplied.forePuller)
    controls = applyControlChange(controls, 'aftPuller', supplied.aftPuller)
  }
  url.search = ''
  url.hash = ''
  url.searchParams.set('mode', 'lab')
  url.searchParams.set('boat', snapshot.boat)
  url.searchParams.set('twa', String(snapshot.angle))
  url.searchParams.set('tws', String(snapshot.windSpeed))
  for (const key of [...COMMON_CONTROLS, ...CLASS_CONTROLS[snapshot.boat]]) {
    url.searchParams.set(key, String(Math.round(controls[key])))
  }
  return url.toString()
}
