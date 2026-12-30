import { applyControlChange, CONTROL_LABELS, outhaulEaseMillimeters } from './trimModel'
import type {
  ControlKey,
  SailLevel,
  TrimControls,
  TrimResult,
} from './types'

export type ShapeFocus = { sail: 'main' | 'jib'; level: SailLevel }

export type ComparisonMode = 'previous' | 'target'

export const LEVEL_LABELS: Record<SailLevel, string> = {
  upper: '上部 75%',
  middle: '中部 50%',
  lower: '下部 25%',
}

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

export function sectionLabel({ sail, level }: ShapeFocus) {
  return `${sail === 'jib' ? 'ジブ' : 'メイン'}${LEVEL_LABELS[level]}`
}

export function sectionPrompt(focus: ShapeFocus, mode: 'free' | 'challenge') {
  if (mode === 'free' && focus.sail === 'main' && focus.level === 'upper') {
    return 'バングを動かして上部のねじれを比較'
  }
  return `一本動かして${sectionLabel(focus)}の形を比較`
}

export function compareShapeChange(
  before: TrimResult,
  after: TrimResult,
  focus: ShapeFocus,
  mode: ComparisonMode = 'previous',
): ShapeDelta {
  const beforeSail = (mode === 'previous' ? before.actual : after.target)[focus.sail]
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

export function deltaReading(value: number, unit: string, positive: string, negative: string, threshold = 0.05) {
  // Keep mesh measurements and model values on the same side of a rounding boundary.
  const magnitude = Math.abs(value) + 1e-10
  if (magnitude < threshold) return { value: '≈ 0', direction: '判別困難' }
  return {
    value: `${value > 0 ? '+' : '−'}${magnitude.toFixed(1)}${unit}`,
    direction: value > 0 ? positive : negative,
  }
}

export function stripeReadings(
  delta: Pick<ShapeDelta, 'level' | 'draftDepthPoints' | 'draftPositionPoints' | 'twistDegrees'>,
  mode: ComparisonMode,
) {
  const target = mode === 'target'
  return {
    depth: deltaReading(delta.draftDepthPoints, 'pt', target ? '深い' : '深くなった', target ? '浅い' : '浅くなった'),
    position: deltaReading(delta.draftPositionPoints, 'pt', target ? '後ろ寄り' : '後ろへ移動', target ? '前寄り' : '前へ移動'),
    twist: delta.level === 'lower'
      ? { value: '0°', direction: '基点' }
      : deltaReading(delta.twistDegrees, '°', target ? '大きい' : '開いた', target ? '小さい' : '閉じた'),
  }
}

export function formatMovePosition(control: ControlKey, value: number) {
  if (control !== 'outhaul') return String(value)
  return `${outhaulEaseMillimeters(value)} mm`
}

export function moveSummary(
  before: TrimResult,
  after: TrimResult,
  move: ControlMove,
  focus: ShapeFocus,
  mode: ComparisonMode,
) {
  const readings = stripeReadings(compareShapeChange(before, after, focus, mode), mode)
  const section = sectionLabel(focus)
  const twist = move.control === 'vang' || (focus.sail === 'jib' && focus.level !== 'lower')
  if (twist && focus.level === 'lower') return `${section}はねじれの基点`
  const position = move.control === 'cunningham' && focus.sail === 'main'
  const metric = twist ? 'ねじれ' : position ? '最大位置' : '深さ'
  const reading = twist ? readings.twist : position ? readings.position : readings.depth
  return `${section}の${metric} ${reading.value} ${reading.direction}`
}
