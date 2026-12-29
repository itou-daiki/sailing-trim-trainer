import { applyControlChange, CONTROL_LABELS } from './trimModel'
import type {
  ControlKey,
  SailLevel,
  TrimControls,
  TrimResult,
} from './types'

export type ShapeFocus = { sail: 'main' | 'jib'; level: SailLevel }

export type ControlMove = {
  control: ControlKey
  from: number
  to: number
  released?: { control: ControlKey; from: number }
}

export type ComparisonLock = 'free' | 'waiting' | ControlKey

function oppositePuller(control: ControlKey) {
  if (control === 'forePuller') return 'aftPuller'
  if (control === 'aftPuller') return 'forePuller'
}

export function controlRestriction(lock: ComparisonLock, control: ControlKey, controls: TrimControls) {
  if (lock === 'free') return
  if (lock !== 'waiting' && lock !== control) return `${CONTROL_LABELS[lock]}を比較中`
  const opposite = oppositePuller(control)
  if (opposite && controls[opposite] > 0) return `先に${CONTROL_LABELS[opposite]}を解除`
}

// Derive each frame from the start, including a drag back to zero after switching pullers.
export function controlMove(start: TrimControls, control: ControlKey, value: number) {
  if (start[control] === value) return { controls: start, move: undefined }
  const controls = applyControlChange(start, control, value)
  const move: ControlMove = { control, from: start[control], to: controls[control] }
  const opposite = oppositePuller(control)
  if (opposite && start[opposite] !== controls[opposite]) {
    move.released = { control: opposite, from: start[opposite] }
  }
  return { controls, move }
}

export type ShapeDelta = ShapeFocus & {
  draftDepthPoints: number
  draftPositionPoints: number
  twistDegrees: number
  mastBendPoints: number
}

const DEFAULT_FOCUS: ShapeFocus = { sail: 'main', level: 'middle' }

export const CONTROL_FOCUS: Partial<Record<ControlKey, ShapeFocus>> = {
  vang: { sail: 'main', level: 'upper' },
  cunningham: { sail: 'main', level: 'middle' },
  outhaul: { sail: 'main', level: 'lower' },
  chock: { sail: 'main', level: 'lower' },
  forePuller: { sail: 'main', level: 'middle' },
  aftPuller: { sail: 'main', level: 'middle' },
  jibHeight: { sail: 'jib', level: 'upper' },
  jibLeadForeAft: { sail: 'jib', level: 'upper' },
}

export function focusForControl(control?: ControlKey): ShapeFocus {
  return CONTROL_FOCUS[control ?? 'cunningham'] ?? DEFAULT_FOCUS
}

export function compareShapeChange(
  before: TrimResult,
  after: TrimResult,
  control: ControlKey,
): ShapeDelta {
  const focus = focusForControl(control)
  const beforeSail = before.actual[focus.sail]
  const afterSail = after.actual[focus.sail]
  const beforeSection = beforeSail.sections[focus.level]
  const afterSection = afterSail.sections[focus.level]

  return {
    ...focus,
    draftDepthPoints: (afterSection.draftDepth - beforeSection.draftDepth) * 100,
    draftPositionPoints: (afterSection.draftPosition - beforeSection.draftPosition) * 100,
    twistDegrees: (afterSection.twist - afterSail.sections.lower.twist)
      - (beforeSection.twist - beforeSail.sections.lower.twist),
    mastBendPoints: (afterSail.mastBend - beforeSail.mastBend) * 100,
  }
}

export function moveSummary(before: TrimResult, after: TrimResult, move: ControlMove) {
  const delta = compareShapeChange(before, after, move.control)
  const height = { upper: '上部', middle: '中部', lower: '下部' }[delta.level]
  const twist = move.control === 'vang' || delta.sail === 'jib'
  const position = move.control === 'cunningham'
  const value = twist ? delta.twistDegrees : position ? delta.draftPositionPoints : delta.draftDepthPoints
  const metric = twist ? 'ねじれ' : position ? '最大位置' : '深さ'
  const direction = twist ? ['閉じた', '開いた'] : position ? ['前へ', '後ろへ'] : ['浅く', '深く']
  const reading = Math.abs(value) < 0.05
    ? 'ほぼ不変'
    : `${Math.abs(value).toFixed(1)}${twist ? '°' : 'pt'} ${direction[value < 0 ? 0 : 1]}`
  const sail = delta.sail === 'jib' ? 'ジブ' : 'メイン'
  return `${sail}${height}の${metric} ${reading}`
}
