import { BOATS } from '../data/boats'
import { evaluateAero } from './aeroModel'
import {
  calculateMastBendProfile,
  mastBendSignal,
  mastProfileUnderSailLoad,
} from './mastResponse'
import { apparentWind, optimalMainTrim } from './windModel'
import type {
  BoatClass,
  ControlKey,
  Guidance,
  SailPair,
  TrimControls,
  TrimAction,
  TrimMetrics,
  TrimResult,
} from './types'

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

const lerp = (start: number, end: number, amount: number) =>
  start + (end - start) * amount

const inverseLerp = (start: number, end: number, value: number) =>
  clamp((value - start) / (end - start), 0, 1)

const courseBlend = (twa: number) => inverseLerp(42, 145, twa)

export const OUTHAUL_MAX_EASE_MM = 25

export function outhaulEaseMillimeters(controlValue: number) {
  return (100 - clamp(controlValue, 0, 100)) * OUTHAUL_MAX_EASE_MM / 100
}

function outhaulControlForEaseMillimeters(easeMillimeters: number) {
  return 100 - clamp(easeMillimeters, 0, OUTHAUL_MAX_EASE_MM) * 100 / OUTHAUL_MAX_EASE_MM
}

function targetOuthaulEaseMillimeters(
  boat: BoatClass,
  trueWindAngle: number,
  windSpeed: number,
) {
  if (boat === '420') {
    // North M11/M12: 20-25 mm through the 10-16 kt table column,
    // 10-15 mm at 16-20 kt, then 0-10 mm above 20 kt. The guide text
    // separately says to keep the base setting only to about 14 kt, so the
    // overlapping 16 kt boundary is blended from 14 kt instead of staying at
    // 22.5 mm and jumping abruptly.
    // Source: https://www.northsails.co.jp/wordpress/wp-content/uploads/2026/03/420-M12-Tuning-Guide_j.pdf
    if (windSpeed <= 14) return 22.5
    if (windSpeed <= 16) {
      return lerp(22.5, 15, inverseLerp(14, 16, windSpeed))
    }
    if (windSpeed <= 20) {
      return lerp(15, 10, inverseLerp(16, 20, windSpeed))
    }
    return lerp(10, 0, inverseLerp(20, 24, windSpeed))
  }

  const upwindEase = lerp(12.5, 0, inverseLerp(9, 14, windSpeed))
  const downwindBlend = inverseLerp(90, 140, trueWindAngle)
  return lerp(upwindEase, 15, downwindBlend)
}

function mainAngleFromSheet(mainSheet: number) {
  return clamp(80 - mainSheet * 0.8, 0, 80)
}

function mainSheetForAngle(angle: number) {
  return clamp((80 - angle) / 0.8, 0, 100)
}

export const CONTROL_LABELS: Record<ControlKey, string> = {
  mainSheet: 'メインシート',
  jibSheet: 'ジブシート',
  vang: 'バング',
  cunningham: 'カニンガム',
  outhaul: 'アウトホール',
  crewHike: 'ハイクアウト',
  crewForeAft: '前後バランス',
  centerboard: 'センターボード',
  chock: 'チョック',
  jibHeight: 'ジブ高さ',
  windwardSheet: '風上ジブシート',
  forePuller: 'フォアプラー',
  aftPuller: 'アフタープラー',
  jibLeadForeAft: 'ジブリード前後',
  jibLeadInOut: 'ジブリード内外',
}

export const CONTROL_EFFECTS: Record<ControlKey, string> = {
  mainSheet: '引くほどブームが艇の中心線へ近づき、上部リーチも閉じます。出すと風下へ開きます。',
  jibSheet: '引くほどジブの迎角が増え、リーチが閉じます。引きすぎると裏風と失速を招きます。',
  vang: '引くほどブームの浮き上がりを抑え、上部のツイストを減らします。',
  cunningham: '引くほどラフに張力がかかり、ドラフトのいちばん深い位置が前へ戻ります。',
  outhaul: '引くほどメイン下部がフラットになります。表示値は、クリューをブラックバンドから出した実寸距離です。',
  crewHike: '外へ出るほど復原力が増え、艇をフラットに保ちやすくなります。',
  crewForeAft: '前後の位置で船体の濡れ方が変わります。弱風では動きを小さくします。',
  centerboard: '下げるほど横流れを抑えます。ベアすると上げて余分な抵抗を減らします。',
  chock: '厚くするほどバングによるロワーマストの曲がりを抑え、メイン下部の深さを保ちます。',
  jibHeight: '高くするほどシートがクリューを下へ引き、ジブ上部のツイストを減らして下部を深くします。',
  windwardSheet: '引くほどジブを内側へ寄せます。クローズでは有効ですが、ベア後はスロットを狭めます。',
  forePuller: 'ロワーマストを前へ導き、前後方向のベンドを増やしてメイン中〜下部をフラットにします。',
  aftPuller: 'ロワーマストを後ろへ導き、フォアプラーと反対にベンドを戻してメイン中〜下部の深さを増やします。',
  jibLeadForeAft: '前へ出すほどジブのクリューを下へ引き、上部ツイストを減らして下部を深くします。',
  jibLeadInOut: '内へ寄せるほどジブの角度が小さくなります。上り角度とスロットの余裕の交換です。',
}

/**
 * Applies one user control move while preserving the 470 puller's physical
 * one-direction-at-a-time rigging. Tensioning either side first releases the
 * opposing side; easing a side to zero leaves the other side unchanged.
 */
export function applyControlChange(
  controls: TrimControls,
  control: ControlKey,
  value: number,
): TrimControls {
  const next = { ...controls, [control]: clamp(value, 0, 100) }
  if (value > 0 && control === 'forePuller') next.aftPuller = 0
  if (value > 0 && control === 'aftPuller') next.forePuller = 0
  return next
}

export const defaultControls: TrimControls = {
  mainSheet: 70,
  jibSheet: 68,
  vang: 45,
  cunningham: 24,
  outhaul: 62,
  crewHike: 45,
  crewForeAft: 50,
  centerboard: 90,
  chock: 50,
  jibHeight: 48,
  windwardSheet: 30,
  forePuller: 42,
  aftPuller: 0,
  jibLeadForeAft: 55,
  jibLeadInOut: 58,
}

function targetControlsForMainAngle(
  boat: BoatClass,
  trueWindAngle: number,
  windSpeed: number,
  mainAngle: number,
): TrimControls {
  const course = courseBlend(trueWindAngle)
  const breeze = inverseLerp(4, 18, windSpeed)
  const broad = inverseLerp(105, 155, trueWindAngle)
  const overpowered = inverseLerp(10, 18, windSpeed)
  const targetVang = clamp(
    10 + inverseLerp(42, 100, trueWindAngle) * 20 - broad * 10 + overpowered * 58,
    8,
    82,
  )
  const targetOuthaul = outhaulControlForEaseMillimeters(
    targetOuthaulEaseMillimeters(boat, trueWindAngle, windSpeed),
  )
  const targetMainSheet = mainSheetForAngle(mainAngle)
  // The 470 fore and aft puller ropes act on one fore-aft mast position.
  // They cannot both carry trim load. This single forward reference preserves
  // the former net mast response while keeping the opposing rope released.
  const targetForePuller = boat === '470'
    ? Math.round(lerp(5, 46, breeze))
    : 0

  return {
    mainSheet: Math.round(targetMainSheet),
    jibSheet: Math.round(lerp(84, 19, course)),
    vang: Math.round(targetVang),
    cunningham: Math.round(lerp(4, 78, overpowered) * lerp(1, 0.38, broad)),
    outhaul: Math.round(targetOuthaul),
    crewHike: Math.round(clamp(lerp(12, 96, breeze) * lerp(1, 0.34, broad), 5, 96)),
    crewForeAft: Math.round(clamp(48 + broad * 15 - (1 - breeze) * 5, 30, 70)),
    centerboard: Math.round(lerp(96, 38, course) - breeze * broad * 7),
    chock: Math.round(boat === '420' ? clamp(10 + targetVang * 0.8, 16, 76) : 50),
    jibHeight: Math.round(boat === '420' ? lerp(60, 38, breeze) : 50),
    windwardSheet: Math.round(boat === '420' ? lerp(46, 2, course) : 0),
    forePuller: targetForePuller,
    aftPuller: 0,
    jibLeadForeAft: Math.round(boat === '470' ? clamp(62 - course * 28 - breeze * 7, 24, 68) : 50),
    jibLeadInOut: Math.round(boat === '470' ? lerp(65, 20, course) : 50),
  }
}

export function targetControls(
  boat: BoatClass,
  trueWindAngle: number,
  windSpeed: number,
): TrimControls {
  const speedLimit = boat === '470' ? 7.8 : 7.2
  let referenceSpeed = Math.min(
    speedLimit,
    windSpeed * (boat === '470' ? 0.52 : 0.48),
  )
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const trim = optimalMainTrim(boat, trueWindAngle, windSpeed, referenceSpeed)
    const controls = targetControlsForMainAngle(
      boat,
      trueWindAngle,
      windSpeed,
      trim.boomAngle,
    )
    const shape = sailShapes(boat, controls, windSpeed)
    const nextSpeed = metrics(
      boat,
      trueWindAngle,
      windSpeed,
      trim.apparentWind.angle,
      shape,
      shape,
    ).speed
    if (Math.abs(nextSpeed - referenceSpeed) < 0.002) break
    referenceSpeed = lerp(referenceSpeed, nextSpeed, 0.72)
  }

  const finalTrim = optimalMainTrim(boat, trueWindAngle, windSpeed, referenceSpeed)
  return targetControlsForMainAngle(
    boat,
    trueWindAngle,
    windSpeed,
    finalTrim.boomAngle,
  )
}

function sailShapes(
  boat: BoatClass,
  controls: TrimControls,
  windSpeed: number,
): SailPair {
  const windLoad = inverseLerp(4, 18, windSpeed)
  const vang = controls.vang / 100
  const cunningham = controls.cunningham / 100
  const outhaulEaseMm = outhaulEaseMillimeters(controls.outhaul)
  const sheet = controls.mainSheet / 100
  const controlBend = calculateMastBendProfile(boat, controls)
  const sectionsForBend = (bend: typeof controlBend) => ({
    lower: {
      height: 0.25,
      draftDepth: clamp(
        0.145 + outhaulEaseMm * 0.001 - bend.lower * 0.05 - cunningham * 0.01 + windLoad * 0.007,
        0.075,
        0.19,
      ),
      draftPosition: clamp(
        0.47 - cunningham * 0.055 - bend.lower * 0.012 + windLoad * 0.018,
        0.36,
        0.52,
      ),
      twist: clamp(1.8 - vang * 1.2 + bend.lower * 0.6, 0.3, 4),
    },
    middle: {
      height: 0.5,
      draftDepth: clamp(
        0.135 + outhaulEaseMm * 0.00035 - bend.middle * 0.065 - cunningham * 0.009 + windLoad * 0.01,
        0.07,
        0.17,
      ),
      draftPosition: clamp(
        0.46 - cunningham * 0.07 - bend.middle * 0.014 + windLoad * 0.02,
        0.35,
        0.52,
      ),
      twist: clamp(10 - vang * 6.5 - sheet * 1.5 + bend.middle * 2 + cunningham * 0.8, 2, 13),
    },
    upper: {
      height: 0.75,
      draftDepth: clamp(
        0.116 + outhaulEaseMm * 0.00008 - bend.upper * 0.045 - cunningham * 0.006 + windLoad * 0.012,
        0.06,
        0.145,
      ),
      draftPosition: clamp(
        0.45 - cunningham * 0.08 - bend.upper * 0.016 + windLoad * 0.022,
        0.34,
        0.51,
      ),
      twist: clamp(20 - vang * 14 - sheet * 3 + bend.upper * 4.5 + cunningham * 2 + windLoad * 1.5, 4, 24),
    },
  })
  let bend = controlBend
  let mainSections = sectionsForBend(bend)

  // Quasi-steady aeroelastic teaching loop:
  // flying shape sets a section-load proxy; that load bends the mast; the new
  // mast curve changes the flying shape. Under-relaxation keeps the fixed-point
  // iteration stable across the complete control range.
  // Sources:
  // https://sam.ensam.eu/bitstream/handle/10985/12555/Augier-PhysicsofSports.pdf
  // https://doi.org/10.1016/j.ijnaoe.2019.02.003
  const pressure = clamp((windSpeed / 18) ** 2, 0, 1.4)
  const loadForSections = (sections: typeof mainSections) => ({
    lower: pressure * sections.lower.draftDepth / 0.14 *
      clamp(1 - sections.lower.twist / 12, 0.35, 1) * 0.86,
    middle: pressure * sections.middle.draftDepth / 0.13 *
      clamp(1 - sections.middle.twist / 22, 0.32, 1),
    upper: pressure * sections.upper.draftDepth / 0.115 *
      clamp(1 - sections.upper.twist / 30, 0.25, 1) * 0.78,
  })

  for (let iteration = 0; iteration < 10; iteration += 1) {
    const loaded = mastProfileUnderSailLoad(
      boat,
      controlBend,
      loadForSections(mainSections),
    )
    const next = {
      lower: lerp(bend.lower, loaded.lower, 0.64),
      middle: lerp(bend.middle, loaded.middle, 0.64),
      upper: lerp(bend.upper, loaded.upper, 0.64),
    }
    const change = Math.max(
      Math.abs(next.lower - bend.lower),
      Math.abs(next.middle - bend.middle),
      Math.abs(next.upper - bend.upper),
    )
    bend = next
    mainSections = sectionsForBend(bend)
    if (change < 0.00001) break
  }
  const mainAngle = mainAngleFromSheet(controls.mainSheet)

  const jibLeadClosure = clamp(
    boat === '420'
      ? controls.jibHeight / 100
      : controls.jibLeadForeAft / 100,
    0,
    1,
  )
  const jibSheet = controls.jibSheet / 100
  const jibSections = {
    lower: {
      height: 0.25,
      draftDepth: clamp(0.148 + (jibLeadClosure - 0.5) * 0.02 - jibSheet * 0.006 + windLoad * 0.006, 0.1, 0.175),
      draftPosition: clamp(0.465 - jibLeadClosure * 0.008 - jibSheet * 0.006 + windLoad * 0.012, 0.39, 0.5),
      twist: clamp(2 - jibLeadClosure * 0.8, 0.6, 3),
    },
    middle: {
      height: 0.5,
      draftDepth: clamp(0.14 + (jibLeadClosure - 0.5) * 0.012 - jibSheet * 0.005 + windLoad * 0.007, 0.095, 0.165),
      draftPosition: clamp(0.455 - jibLeadClosure * 0.006 - jibSheet * 0.005 + windLoad * 0.013, 0.385, 0.495),
      twist: clamp(10 - jibLeadClosure * 5 - jibSheet * 0.7 + windLoad * 0.8, 3, 12),
    },
    upper: {
      height: 0.75,
      draftDepth: clamp(0.124 + (jibLeadClosure - 0.5) * 0.004 - jibSheet * 0.004 + windLoad * 0.008, 0.085, 0.15),
      draftPosition: clamp(0.445 - jibLeadClosure * 0.004 - jibSheet * 0.004 + windLoad * 0.014, 0.38, 0.49),
      twist: clamp(21 - jibLeadClosure * 11 - jibSheet * 1.2 + windLoad * 1.2, 5, 23),
    },
  }
  const inboard = boat === '420' ? controls.windwardSheet : controls.jibLeadInOut
  const jibAngle = clamp(69 - controls.jibSheet * 0.57 - inboard * 0.12, 5, 70)
  const mastBend = mastBendSignal(boat, bend)

  return {
    main: {
      angle: mainAngle,
      mastBend,
      mastBendProfile: bend,
      footEaseMm: outhaulEaseMm,
      draftDepth: mainSections.middle.draftDepth,
      draftPosition: mainSections.middle.draftPosition,
      twist: mainSections.upper.twist,
      sections: mainSections,
    },
    jib: {
      angle: jibAngle,
      mastBend: 0,
      mastBendProfile: { lower: 0, middle: 0, upper: 0 },
      footEaseMm: 0,
      draftDepth: jibSections.middle.draftDepth,
      draftPosition: jibSections.middle.draftPosition,
      twist: jibSections.upper.twist,
      sections: jibSections,
    },
  }
}

type WeightedControl = { key: ControlKey; weight: number; tolerance: number }

const BASE_WEIGHTS: WeightedControl[] = [
  { key: 'vang', weight: 0.95, tolerance: 13 },
  { key: 'cunningham', weight: 0.9, tolerance: 18 },
  { key: 'outhaul', weight: 1, tolerance: 16 },
]

const CLASS_WEIGHTS: Record<BoatClass, WeightedControl[]> = {
  '420': [
    { key: 'chock', weight: 0.72, tolerance: 20 },
    { key: 'jibHeight', weight: 0.76, tolerance: 18 },
  ],
  '470': [
    { key: 'forePuller', weight: 0.68, tolerance: 22 },
    { key: 'aftPuller', weight: 0.68, tolerance: 22 },
    { key: 'jibLeadForeAft', weight: 0.78, tolerance: 18 },
  ],
}

function controlErrors(
  boat: BoatClass,
  controls: TrimControls,
  target: TrimControls,
) {
  return [...BASE_WEIGHTS, ...CLASS_WEIGHTS[boat]].map((item) => ({
    ...item,
    delta: controls[item.key] - target[item.key],
    severity: Math.abs(controls[item.key] - target[item.key]) / item.tolerance,
  }))
}

export const ACTION_DIRECTIONS: Record<
  ControlKey,
  { increase: string; decrease: string }
> = {
  mainSheet: { increase: '引く', decrease: '出す' },
  jibSheet: { increase: '引く', decrease: '出す' },
  vang: { increase: '引く', decrease: '出す' },
  cunningham: { increase: '引く', decrease: '出す' },
  outhaul: { increase: '引く', decrease: '出す' },
  crewHike: { increase: '外へ出る', decrease: '内側へ戻る' },
  crewForeAft: { increase: '前へ移動', decrease: '後ろへ移動' },
  centerboard: { increase: '下げる', decrease: '上げる' },
  chock: { increase: '厚くする', decrease: '薄くする' },
  jibHeight: { increase: '高くする', decrease: '低くする' },
  windwardSheet: { increase: '引く', decrease: '出す' },
  forePuller: { increase: '前へ引く', decrease: '緩める' },
  aftPuller: { increase: '後ろへ引く', decrease: '緩める' },
  jibLeadForeAft: { increase: '前へ送る', decrease: '後ろへ送る' },
  jibLeadInOut: { increase: '内へ寄せる', decrease: '外へ出す' },
}

const ACTION_REASONS: Record<ControlKey, string> = {
  mainSheet: 'メインの迎角を先に合わせる',
  jibSheet: 'ジブの迎角とスロットを合わせる',
  vang: '上部リーチのツイストを合わせる',
  cunningham: '最大ドラフト位置を前後に戻す',
  outhaul: 'メイン下部の深さを合わせる',
  crewHike: '艇をフラットへ戻して力を前へ向ける',
  crewForeAft: '船体の濡れ方と抵抗を整える',
  centerboard: '横流れと水中抵抗を合わせる',
  chock: 'ロワーマストの曲がりを合わせる',
  jibHeight: 'ジブのリード角とツイストを合わせる',
  windwardSheet: 'ジブの内寄せとスロットを合わせる',
  forePuller: 'ロワーマストを前後に合わせる',
  aftPuller: 'ロワーマストを前後に合わせる',
  jibLeadForeAft: 'ジブ上部のツイストを合わせる',
  jibLeadInOut: 'ジブ角度とスロットを合わせる',
}

function prioritizedActions(
  boat: BoatClass,
  controls: TrimControls,
  target: TrimControls,
  windSpeed: number,
  trueWindAngle: number,
  targetShape: SailPair,
  currentEfficiency: number,
  minimumFit: number,
): TrimAction[] {
  const pullerToRelease = boat === '470'
    ? controls.aftPuller > 0 && target.forePuller > 0
      ? 'aftPuller'
      : controls.forePuller > 0 && target.aftPuller > 0
        ? 'forePuller'
        : undefined
    : undefined

  const errors = controlErrors(boat, controls, target)
  const outside = errors.filter(item => item.severity >= 0.35)
  // A strict drill can still miss its percentage with every mark inside the usual band.
  const remaining = !outside.length && currentEfficiency < minimumFit
    ? errors.filter(item => item.delta !== 0)
    : outside
  return remaining
    .map((item) => {
      const corrected = applyControlChange(controls, item.key, target[item.key])
      const correctedScore = solveTrimConfiguration(
        boat,
        trueWindAngle,
        windSpeed,
        corrected,
        target,
        targetShape,
      ).metrics.efficiency
      return {
        ...item,
        benefit: Math.max(0, correctedScore - currentEfficiency),
        releaseBeforeSwitch: item.key === pullerToRelease,
      }
    })
    .sort((a, b) =>
      Number(b.releaseBeforeSwitch) - Number(a.releaseBeforeSwitch) ||
      b.benefit - a.benefit ||
      b.severity * b.weight - a.severity * a.weight)
    .map((item) => ({
      control: item.key,
      direction:
        item.delta < 0
          ? ACTION_DIRECTIONS[item.key].increase
          : ACTION_DIRECTIONS[item.key].decrease,
      reason: ACTION_REASONS[item.key],
      delta: Math.round(Math.abs(item.delta)),
      gain: Math.round(item.benefit * 10) / 10,
      urgency: item.severity >= 1.15 ? 'large' : 'small',
    }))
}

function metrics(
  boat: BoatClass,
  trueWindAngle: number,
  windSpeed: number,
  apparentWindAngle: number,
  actualShape: SailPair,
  targetShape: SailPair,
): TrimMetrics {
  const aero = evaluateAero(actualShape, targetShape, {
    trueWindAngle,
    apparentWindAngle,
  })
  const speedLimit = boat === '470' ? 7.8 : 7.2
  const unboundedSpeed =
    windSpeed *
    0.72 *
    BOATS[boat].hullSpeedFactor *
    Math.sqrt(aero.driveCoefficient)
  const speed = speedLimit * Math.tanh(unboundedSpeed / speedLimit)
  return {
    efficiency: aero.efficiency,
    speed,
    heel: 0,
    leeway: 0,
    drive: aero.driveRatio,
    balance: 100,
    liftCoefficient: aero.liftCoefficient,
    dragCoefficient: aero.dragCoefficient,
    liftToDrag: aero.liftToDrag,
  }
}

function solvePerformance(
  boat: BoatClass,
  trueWindAngle: number,
  windSpeed: number,
  actualShape: SailPair,
  targetShape: SailPair,
  initialSpeed = Math.min(windSpeed * 0.55, boat === '470' ? 7.8 : 7.2),
) {
  let solvedSpeed = initialSpeed
  let wind = apparentWind(trueWindAngle, windSpeed, solvedSpeed)
  let trimMetrics = metrics(
    boat,
    trueWindAngle,
    windSpeed,
    wind.angle,
    actualShape,
    targetShape,
  )

  for (let iteration = 0; iteration < 14; iteration += 1) {
    wind = apparentWind(trueWindAngle, windSpeed, solvedSpeed)
    trimMetrics = metrics(
      boat,
      trueWindAngle,
      windSpeed,
      wind.angle,
      actualShape,
      targetShape,
    )
    if (Math.abs(trimMetrics.speed - solvedSpeed) < 0.0001) break
    solvedSpeed = lerp(solvedSpeed, trimMetrics.speed, 0.72)
  }

  wind = apparentWind(trueWindAngle, windSpeed, trimMetrics.speed)
  trimMetrics = metrics(
    boat,
    trueWindAngle,
    windSpeed,
    wind.angle,
    actualShape,
    targetShape,
  )

  return { metrics: trimMetrics, apparentWind: wind }
}

function automaticShapeControls(
  controls: TrimControls,
  targets: TrimControls,
): TrimControls {
  return {
    ...controls,
    mainSheet: targets.mainSheet,
    jibSheet: targets.jibSheet,
    crewHike: targets.crewHike,
    crewForeAft: targets.crewForeAft,
    centerboard: targets.centerboard,
    windwardSheet: targets.windwardSheet,
    jibLeadInOut: targets.jibLeadInOut,
  }
}

function solveTrimConfiguration(
  boat: BoatClass,
  trueWindAngle: number,
  windSpeed: number,
  controls: TrimControls,
  targets: TrimControls,
  targetShape: SailPair,
) {
  const shapeControls = automaticShapeControls(controls, targets)
  const rawActual = sailShapes(boat, shapeControls, windSpeed)
  const performance = solvePerformance(
    boat,
    trueWindAngle,
    windSpeed,
    rawActual,
    targetShape,
  )
  const mainTrim = optimalMainTrim(
    boat,
    trueWindAngle,
    windSpeed,
    performance.metrics.speed,
  )
  const actual: SailPair = {
    ...rawActual,
    main: { ...rawActual.main, angle: mainTrim.boomAngle },
  }

  return {
    ...performance,
    apparentWind: mainTrim.apparentWind,
    actual,
    mainTrim,
    shapeControls,
  }
}

export function guidanceForActions(
  boat: BoatClass,
  controls: TrimControls,
  target: TrimControls,
  efficiency: number,
  actions: TrimAction[],
): Guidance {
  const errors = controlErrors(boat, controls, target).sort(
    (a, b) => b.severity * b.weight - a.severity * a.weight,
  )
  const biggest = errors.find((error) => error.key === actions[0]?.control) ?? errors[0]

  if (efficiency >= 97 && actions.length === 0) {
    return {
      tone: 'good',
      label: 'IN THE GROOVE',
      title: 'セール形状が適正範囲です',
      explanation: '深さ・最大深さ位置・ツイストが比較用の範囲へ入りました。艇の姿勢と基本角度は最適に保たれている前提です。',
      action: '次は風速を2 kt上げ、同じ形を作り直してみましょう。',
    }
  }

  const tooMuch = biggest.delta > 0
  const messages: Partial<Record<ControlKey, [string, string, string, string]>> = {
    mainSheet: tooMuch
      ? ['メインが引き込みすぎです', 'ベアした風に対して迎角が大きく、横向きの力とヒールが増えています。', 'メインシートを出す', 'トレーリングエッジが風下へ開き、流れが戻ります。']
      : ['メインが開きすぎです', 'ラフ側から風が入り、メインの前側がつぶれやすい状態です。', 'メインシートを引く', 'ラフのばたつきが止まる直前を探します。'],
    jibSheet: tooMuch
      ? ['ジブが引き込みすぎです', 'ジブのリーチが閉じ、メインとの間の流れに余裕がありません。', 'ジブシートを出す', '風上側テルテールが流れ始める位置まで少しずつ出します。']
      : ['ジブが開きすぎです', 'ジブの迎角が足りず、前側で揚力を作り切れていません。', 'ジブシートを引く', '風下側テルテールが乱れない範囲で引きます。'],
    vang: tooMuch
      ? ['バングが強すぎます', '上部リーチが閉じ、ガストを逃がすツイストが不足しています。', 'バングを出す', '上部の断面が少し開くまで出します。']
      : ['バングが不足しています', 'ブームが浮き、上部が開きすぎて力が逃げています。', 'バングを引く', '上部リーチリボンが止まらない範囲で引きます。'],
    cunningham: tooMuch
      ? ['ラフ張力が強すぎます', 'ドラフトが前へ寄りすぎ、必要な深さまで失われています。', 'カニンガムを出す', 'ドラフト位置を保ちながらシワが少し残る程度へ戻します。']
      : ['ドラフトが後ろへ残っています', '風が強くなるほど最大深さが後退し、舵が重くなりやすくなります。', 'カニンガムを引く', '断面の最大深さが前へ動く様子を見てください。'],
    outhaul: tooMuch
      ? ['メイン下部が平らすぎます', 'この風とコースで使えるパワーまで抜けています。', 'アウトホールを出す', '下部断面の深さが戻るところまで出します。']
      : ['メイン下部が深すぎます', '余分なドラフトが抗力とヒールを増やしています。', 'アウトホールを引く', '下部のふくらみを一段フラットにします。'],
    crewHike: tooMuch
      ? ['艇を起こしすぎています', '必要以上の動きは艇を揺らし、再現性を下げます。', '体重を少し内側へ', '目標ヒールの範囲で小さく動きます。']
      : ['復原力が不足しています', 'ヒールでセールの力が横へ逃げ、舵も重くなります。', '外へ出て艇を起こす', 'トリムを変える前に、まず艇をフラットへ戻します。'],
    centerboard: tooMuch
      ? ['ボードが深すぎます', 'ベアしたコースでは横力が減るため、余分な面積が抵抗になります。', 'センターボードを上げる', '横流れを見ながら少しずつ上げます。']
      : ['ボードが浅すぎます', '横向きの力を受けきれず、リーウェイが増えています。', 'センターボードを下げる', '上りでは横流れを止める面積を確保します。'],
    windwardSheet: tooMuch
      ? ['ジブを内へ寄せすぎです', 'ベア後も風上シートが効き、スロットが狭くなっています。', '風上ジブシートを出す', 'ジブを外へ開き、2枚の間に流れの余裕を作ります。']
      : ['ジブの内寄せが不足しています', 'クローズでジブが外へ残り、上り角度を作りにくい状態です。', '風上ジブシートを引く', '裏風が出ない範囲で少しずつ内へ寄せます。'],
    jibLeadInOut: tooMuch
      ? ['ジブリードが内側すぎます', '狭いスロットでメイン前部の流れが乱れています。', 'ジブリードを外へ', 'メインのラフ付近の乱れが消える位置を探します。']
      : ['ジブリードが外側です', 'クローズでジブの角度が大きく、上りの力を作り切れていません。', 'ジブリードを内へ', '速度を落とさない範囲で一段ずつ内へ動かします。'],
  }

  const message = messages[biggest.key]
  if (message) {
    return {
      tone: biggest.severity > 1.25 ? 'adjust' : 'watch',
      label: biggest.severity > 1.25 ? 'ADJUST FIRST' : 'FINE TUNE',
      title: message[0],
      explanation: message[1],
      action: `${message[2]} — ${message[3]}`,
      control: biggest.key,
    }
  }

  return {
    tone: 'watch',
    label: 'RIG CHECK',
    title: `${CONTROL_LABELS[biggest.key]}を確認`,
    explanation: CONTROL_EFFECTS[biggest.key],
    action: `目標マークへ向けて${tooMuch ? '少し出す／弱める' : '少し引く／強める'}。`,
    control: biggest.key,
  }
}

export function calculateTrim(
  boat: BoatClass,
  trueWindAngle: number,
  windSpeed: number,
  controls: TrimControls,
  minimumFit = 0,
): TrimResult {
  const targets = targetControls(boat, trueWindAngle, windSpeed)
  const rawTarget = sailShapes(boat, targets, windSpeed)
  const targetPerformance = solvePerformance(
    boat,
    trueWindAngle,
    windSpeed,
    rawTarget,
    rawTarget,
  )
  const targetTrim = optimalMainTrim(
    boat,
    trueWindAngle,
    windSpeed,
    targetPerformance.metrics.speed,
  )
  const target: SailPair = {
    ...rawTarget,
    main: { ...rawTarget.main, angle: targetTrim.boomAngle },
  }
  const state = solveTrimConfiguration(
    boat,
    trueWindAngle,
    windSpeed,
    controls,
    targets,
    target,
  )
  const actions = prioritizedActions(
    boat,
    state.shapeControls,
    targets,
    windSpeed,
    trueWindAngle,
    target,
    state.metrics.efficiency,
    minimumFit,
  )

  return {
    actual: state.actual,
    target,
    targetControls: targets,
    metrics: state.metrics,
    guidance: guidanceForActions(boat, state.shapeControls, targets, state.metrics.efficiency, actions),
    actions,
    apparentWindAngle: state.apparentWind.angle,
    apparentWindSpeed: state.apparentWind.speed,
    mainTrim: state.mainTrim,
  }
}

export const helpers = { clamp, courseBlend }
