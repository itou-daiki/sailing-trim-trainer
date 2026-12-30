import { FocusBoat } from './FocusBoat'
import { path, outlinePoints } from './projectionPaths'
import { useMemo, useState, type CSSProperties } from 'react'
import {
  buildBoomGeometry,
  buildMastGeometry,
  buildRigHardpoints,
  buildRigSurfaces,
  CLASS_RIG_SPECIFICATIONS,
  CLASS_SAIL_SPECIFICATIONS,
  createSternObservationCamera,
  fitProjection,
  getLevelRow,
  mastBendMillimeters,
  mastBendProfileMillimeters,
  measureSurfaceRow,
  projectBoomEndCoordinate,
  projectCoordinate,
  projectSurface,
  SAIL_GEOMETRY_UNIT_MM,
  STERN_CAMERA_DISTANCE_IN_HULL_LENGTHS,
  surfaceRowProfile,
} from '../domain/sailGeometry'
import { diagnoseMainCloth, type MainClothState } from '../domain/sailCloth'
import {
  buildHullGeometry,
  HULL_SPECIFICATIONS,
  type HullPoint,
} from '../domain/hullGeometry'
import { formatMovePosition, deltaReading, LEVEL_LABELS, stripeReadings } from '../domain/shapeComparison'
import type { ComparisonMode, ControlMove, ShapeFocus as Focus } from '../domain/shapeComparison'
import { ACTION_DIRECTIONS, CONTROL_LABELS } from '../domain/trimModel'
import type {
  ProjectedSurface,
  ProjectionView,
  RigSurfaces,
  SurfaceRow,
  BoomGeometry,
  CoordinateProjector,
  MastGeometry,
} from '../domain/sailGeometry'
import type {
  BoatClass,
  MastBendProfile,
  SailLevel,
  TrimControls,
  TrimResult,
} from '../domain/types'

export type ViewSettings = {
  aft: AftDisplayMode
  threeViews: boolean
}

type BoatViewProps = {
  view: ViewSettings
  onViewChange: (settings: ViewSettings) => void
  boat: BoatClass
  angle: number
  windSpeed: number
  controls: TrimControls
  result: TrimResult
  previousResult: TrimResult
  courseNotice: string
  active: Focus
  automatic: boolean
  onFocusChange: (focus: Focus | null) => void
  comparisonMode: ComparisonMode
  lastMove?: ControlMove
  shareStatus: string
  onComparisonModeChange: (mode: ComparisonMode) => void
  onShareShape: () => void
}

type AftDisplayMode = 'shape' | 'boat'

const AFT_SHAPE_LENS_SCALE = 3

const VIEW_META: Record<
  ProjectionView,
  { index: string; view: string; title: string; note: string }
> = {
  top: {
    index: '01',
    view: 'PLAN / 上から',
    title: '開き・ドラフト／マストベンド',
    note: 'セールの開きと、マストの前後偏位を上から読む',
  },
  side: {
    index: '02',
    view: 'SIDE / 斜め横',
    title: 'ラフからリーチ／後傾・ベンド',
    note: 'ストライプと、後傾基準線からの曲がりを同じ側面で読む',
  },
  aft: {
    index: '03',
    view: 'STERN / 真後ろ',
    title: '実艇後方／奥行きベンド',
    note: '真後ろで重なる前後ベンドを、上・中・下の奥行き量で読む',
  },
}

type Mapper = (point: { x: number; y: number }) => { x: number; y: number }

function createMapper(
  surfaces: ProjectedSurface[],
  width: number,
  height: number,
  view: ProjectionView,
  boat: BoatClass,
  framePoints: Array<{ x: number; y: number }> = [],
  preserveAftSightline = true,
): Mapper {
  const points = surfaces.flatMap((surface) =>
    surface.rows.flatMap((row) => row.points),
  )
  const classScale = boat === '470' ? 1.12 : 1
  const rigHeight = CLASS_SAIL_SPECIFICATIONS[boat].main.luffMm / SAIL_GEOMETRY_UNIT_MM
  const extra = view === 'top'
    ? [{ x: -1.12 * classScale, y: -0.24 }, { x: 1.28 * classScale, y: 0.24 }]
    : view === 'side'
      ? [{ x: -1.12 * classScale, y: -0.16 }, { x: 1.28 * classScale, y: rigHeight + 0.1 }]
      : []
  const all = [...points, ...framePoints, ...extra]
  const minX = Math.min(...all.map((point) => point.x))
  if (!Number.isFinite(minX)) return () => ({ x: width / 2, y: height / 2 })
  // The true view keeps the camera axis on the screen centre. The shape lens
  // keeps the same camera and geometry, but crops around the sail itself so a
  // narrow boom-aft perspective does not waste half of the learning panel.
  const fitView = view === 'aft' && !preserveAftSightline ? 'side' : view
  const fitted = fitProjection(all, width, height, fitView, view === 'aft' ? 38 : 18)
  return fitted
}

function projectHullLine(
  points: HullPoint[],
  view: ProjectionView,
  aftAzimuthDegrees?: number,
  coordinateProjector?: CoordinateProjector,
) {
  return points.map((point) => {
    return coordinateProjector
      ? coordinateProjector(point)
      : projectCoordinate(point, view, aftAzimuthDegrees)
  })
}

function HullLayer({
  boat,
  view,
  map,
  aftAzimuthDegrees,
  coordinateProjector,
}: {
  boat: BoatClass
  view: ProjectionView
  map: Mapper
  aftAzimuthDegrees?: number
  coordinateProjector?: CoordinateProjector
}) {
  const hull = buildHullGeometry(boat)
  const project = (points: HullPoint[]) =>
    projectHullLine(points, view, aftAzimuthDegrees, coordinateProjector)
  const panels = hull.panels.map(project)
  const transomFaces = hull.transomFaces.map(project)
  const deckFaces = hull.deckFaces.map(project)
  const cockpitFloorFaces = hull.cockpitFloorFaces.map(project)
  const cockpitWallFaces = hull.cockpitWallFaces.map(project)
  const centerboardCaseFaces = hull.centerboardCaseFaces.map(project)
  const thwartFaces = hull.thwartFaces.map(project)
  const breakwaterFaces = hull.breakwaterFaces.map(project)
  const stationLines = hull.stationLines.map(project)
  const deckOutline = project(hull.deckOutline)
  const cockpitOutline = project(hull.cockpitOutline)
  const cockpitFloorOutline = project(hull.cockpitFloorOutline)
  const centerline = project(hull.centerline)
  const gunwaleLines = hull.gunwaleLines.map(project)
  const centerboardCaseOutline = project(hull.centerboardCaseOutline)
  const mainsheetTrack = project(hull.mainsheetTrack)
  const mastBase = project([hull.mastBase])[0]
  const jibTack = project([hull.jibTack])[0]

  return (
    <g className={`geometry-hull-model is-${view}`}>
      <title>{`${boat}級の外板、甲板、コクピット、センターボードケース`}</title>
      {panels.map((panel, index) => (
        <path key={`panel-${index}`} className="geometry-hull-panel" d={path(panel, map, true)} />
      ))}
      {transomFaces.map((face, index) => (
        <path key={`transom-${index}`} className="geometry-hull-transom" d={path(face, map, true)} />
      ))}
      {deckFaces.map((face, index) => (
        <path key={`deck-${index}`} className="geometry-hull-deck-face" d={path(face, map, true)} />
      ))}
      {cockpitFloorFaces.map((face, index) => (
        <path key={`cockpit-floor-${index}`} className="geometry-cockpit-floor" d={path(face, map, true)} />
      ))}
      {cockpitWallFaces.map((face, index) => (
        <path key={`cockpit-wall-${index}`} className="geometry-cockpit-wall" d={path(face, map, true)} />
      ))}
      {centerboardCaseFaces.map((face, index) => (
        <path key={`case-${index}`} className="geometry-centerboard-case" d={path(face, map, true)} />
      ))}
      {thwartFaces.map((face, index) => (
        <path key={`thwart-${index}`} className="geometry-thwart" d={path(face, map, true)} />
      ))}
      {breakwaterFaces.map((face, index) => (
        <path key={`breakwater-${index}`} className="geometry-breakwater" d={path(face, map, true)} />
      ))}
      {stationLines.map((line, index) => (
        <path key={`station-${index}`} className="geometry-hull-station" d={path(line, map)} />
      ))}
      <path className="geometry-hull-deck-outline" d={path(deckOutline, map, true)} />
      {gunwaleLines.map((line, index) => (
        <path key={`gunwale-${index}`} className="geometry-gunwale" d={path(line, map)} />
      ))}
      <path className="geometry-hull-centerline" d={path(centerline, map)} />
      <path className="geometry-cockpit-rim" d={path(cockpitOutline, map, true)} />
      <path className="geometry-cockpit-floor-outline" d={path(cockpitFloorOutline, map, true)} />
      <path className="geometry-centerboard-case-outline" d={path(centerboardCaseOutline, map, true)} />
      <path className="geometry-mainsheet-track" d={path(mainsheetTrack, map)} />
      <circle className="geometry-hardpoint" cx={map(mastBase).x} cy={map(mastBase).y} r="2.8" />
      <circle className="geometry-hardpoint is-jib" cx={map(jibTack).x} cy={map(jibTack).y} r="2.4" />
    </g>
  )
}

function BoomLayer({
  boom,
  view,
  map,
  aftAzimuthDegrees,
  coordinateProjector,
  showAftMouthLabel = true,
}: {
  boom: BoomGeometry
  view: ProjectionView
  map: Mapper
  aftAzimuthDegrees?: number
  coordinateProjector?: CoordinateProjector
  showAftMouthLabel?: boolean
}) {
  const projectPoint = coordinateProjector ?? ((point) =>
    projectCoordinate(point, view, aftAzimuthDegrees))
  const project = (points: Array<{ x: number; y: number; z: number }>) =>
    points.map(projectPoint)
  const endCenter = map(projectPoint(boom.aftEnd.center))
  const clew = map(projectPoint(boom.clew))
  const outerPoint = map(projectPoint(boom.outerPoint))
  const endOuter = project(boom.aftEnd.outer)
  const endInner = project(boom.aftEnd.inner)

  return (
    <g className={`geometry-boom is-${view}`}>
      <title>ブームと後端開口</title>
      {boom.faces.map((face, index) => (
        <path key={`boom-face-${index}`} className="geometry-boom-face" d={path(project(face), map, true)} />
      ))}
      {boom.limitMarkFaces.map((face, index) => (
        <path key={`boom-limit-mark-${index}`} className="geometry-boom-limit-mark" d={path(project(face), map, true)} />
      ))}
      <path className="geometry-boom-centreline" d={path(project(boom.centreline), map)} />
      <path className="geometry-boom-outer-point" d={path(project(boom.outerPointSection), map, true)} />
      <path className="geometry-boom-end" d={path(endOuter, map, true)} />
      <path className="geometry-boom-opening" d={path(endInner, map, true)} />
      {view !== 'aft' ? (
        <g className="geometry-outhaul-position">
          <title>{`クリューはブラックバンドから${boom.outhaulEaseMm.toFixed(0)} mm前`}</title>
          <path d={`M${clew.x.toFixed(2)} ${clew.y.toFixed(2)}L${outerPoint.x.toFixed(2)} ${outerPoint.y.toFixed(2)}`} />
          <circle className="is-clew" cx={clew.x} cy={clew.y} r="3.2" />
          <circle className="is-clew-hole" cx={clew.x} cy={clew.y} r="1.35" />
          <circle className="is-outer-point" cx={outerPoint.x} cy={outerPoint.y} r="1.8" />
          <text
            x={(clew.x + outerPoint.x) / 2}
            y={Math.min(clew.y, outerPoint.y) - 5}
            textAnchor="middle"
          >{`${boom.outhaulEaseMm.toFixed(0)} mm`}</text>
        </g>
      ) : null}
      {view === 'aft' && showAftMouthLabel ? (
        <g className="geometry-boom-mouth-label" aria-hidden="true">
          <circle cx={endCenter.x} cy={endCenter.y} r="5.5" />
          <path d={`M${(endCenter.x + 7).toFixed(2)} ${endCenter.y.toFixed(2)}h4`} />
          <text
            x={endCenter.x + 13}
            y={endCenter.y + 2.5}
          >開口</text>
        </g>
      ) : null}
    </g>
  )
}

function MastLayer({
  mast,
  view,
  map,
  canvasWidth,
  aftShapeLens,
  aftAzimuthDegrees,
  coordinateProjector,
  showSideStations,
  reference,
  referenceMode,
  bendMillimeters,
}: {
  mast: MastGeometry
  view: ProjectionView
  map: Mapper
  canvasWidth: number
  aftShapeLens?: boolean
  aftAzimuthDegrees?: number
  coordinateProjector?: CoordinateProjector
  showSideStations?: boolean
  reference: boolean
  referenceMode?: ComparisonMode
  bendMillimeters: number
}) {
  const projectPoint = coordinateProjector ?? ((point) =>
    projectCoordinate(point, view, aftAzimuthDegrees))
  const project = (points: Array<{ x: number; y: number; z: number }>) =>
    points.map(projectPoint)
  const stateClass = reference
    ? `is-reference is-${referenceMode ?? 'target'}`
    : 'is-actual'
  const sectionPointCount = mast.sections[0]?.length ?? 12
  const pointsPerShade = Math.ceil(sectionPointCount / 4)
  const shadedFaces = Array.from({ length: 4 }, (_, shade) =>
    mast.faces
      .filter((_, index) =>
        Math.floor((index % sectionPointCount) / pointsPerShade) === shade)
      .map((face) => path(project(face), map, true))
      .join(''),
  )
  const bendReadings = !reference && mast.centreline.length > 2
    ? (() => {
        // North's 420/470 prebend datum is the taut line touching the mast
        // track at the lower and upper mainsail black bands. The deck section
        // below the lower band is part of the spar model, not a bend datum.
        const lower = mast.centreline[1] ?? mast.centreline[0]
        const upper = mast.centreline.at(-1)!
        const axis = {
          x: upper.x - lower.x,
          y: upper.y - lower.y,
          z: upper.z - lower.z,
        }
        const axisLengthSquared = axis.x ** 2 + axis.y ** 2 + axis.z ** 2
        const readingForPoint = (point: MastGeometry['centreline'][number]) => {
          const amount = (
            (point.x - lower.x) * axis.x +
            (point.y - lower.y) * axis.y +
            (point.z - lower.z) * axis.z
          ) / Math.max(1e-9, axisLengthSquared)
          const baseline = {
            x: lower.x + axis.x * amount,
            y: lower.y + axis.y * amount,
            z: lower.z + axis.z * amount,
          }
          return {
            point,
            baseline,
            distance: Math.hypot(
              point.x - baseline.x,
              point.y - baseline.y,
              point.z - baseline.z,
            ),
          }
        }
        const candidates = mast.centreline.slice(2, -1).map(readingForPoint)
        const maximum = candidates.reduce((current, candidate) =>
          candidate.distance > current.distance ? candidate : current,
        )
        const luffStations = mast.centreline.slice(1)
        const stations = ([
          ['upper', 0.75, 'TOP'],
          ['middle', 0.5, 'MID'],
          ['lower', 0.25, 'LOW'],
        ] as const).map(([level, height, label]) => {
          const index = Math.round((luffStations.length - 1) * height)
          return {
            level,
            height,
            label,
            ...readingForPoint(luffStations[index]),
          }
        })
        return {
          maximum,
          stations,
          straight: [lower, upper],
        }
      })()
    : undefined
  const bendMeasure = bendReadings && view !== 'aft'
    ? {
        mast: map(projectPoint(bendReadings.maximum.point)),
        baseline: map(projectPoint(bendReadings.maximum.baseline)),
        straight: bendReadings.straight.map((point) => map(projectPoint(point))),
      }
    : undefined
  const aftReadings = bendReadings && view === 'aft'
    ? bendReadings.stations.map((reading) => ({
        ...reading,
        screen: map(projectPoint(reading.point)),
        millimeters: reading.distance * SAIL_GEOMETRY_UNIT_MM,
      }))
    : []
  const planReadings = bendReadings && view === 'top'
    ? bendReadings.stations.map((reading) => ({
        ...reading,
        screen: map(projectPoint(reading.point)),
        millimeters: reading.distance * SAIL_GEOMETRY_UNIT_MM,
      }))
    : []
  const sideReadings = bendReadings && view === 'side' && showSideStations
    ? bendReadings.stations.map((reading) => ({
        ...reading,
        screen: map(projectPoint(reading.point)),
        baseline: map(projectPoint(reading.baseline)),
        millimeters: reading.distance * SAIL_GEOMETRY_UNIT_MM,
      }))
    : []
  const measuredBendMillimeters = bendReadings
    ? bendReadings.maximum.distance * SAIL_GEOMETRY_UNIT_MM
    : bendMillimeters
  const viewLabel = view === 'top' ? 'PLAN / 上から' : 'SIDE / 斜め横'

  return (
    <g className={`geometry-mast-model ${stateClass} is-${view}`}>
      <title>{reference ? '比較基準の立体マスト' : 'クラス寸法の立体マスト'}</title>
      {shadedFaces.map((facePath, shade) => (
        <path
          key={`mast-shade-${shade}`}
          className={`geometry-mast-face shade-${shade}`}
          d={facePath}
        />
      ))}
      <path className="geometry-mast-cap is-bottom" d={path(project(mast.bottom), map, true)} />
      <path className="geometry-mast-cap is-top" d={path(project(mast.top), map, true)} />
      {!reference ? (
        <path
          className="geometry-mast-groove"
          d={path(project(mast.sections.map((section) => section[0])), map)}
        />
      ) : null}
      {bendMeasure ? (
        <g
          className={`geometry-mast-bend-measurement is-${view}`}
          aria-label={`${viewLabel}の現在のマスト。実寸最大たわみ${measuredBendMillimeters.toFixed(0)} mm`}
        >
          <title>{view === 'top'
            ? '上から見た後傾基準位置と、帆走中の前後ベンドを実寸で比較'
            : '上下ブラックバンドを結ぶ直線基準と、帆走中の立体マストを実寸で比較'}</title>
          <path className="geometry-mast-bend-baseline" d={path(bendMeasure.straight, (point) => point)} />
          <path className="geometry-mast-bend-measure" d={`M${bendMeasure.mast.x.toFixed(2)} ${bendMeasure.mast.y.toFixed(2)}L${bendMeasure.baseline.x.toFixed(2)} ${bendMeasure.baseline.y.toFixed(2)}`} />
          <circle cx={bendMeasure.mast.x} cy={bendMeasure.mast.y} r="2.6" />
          {view === 'side' && !showSideStations ? (
            <text
              x={Math.min(bendMeasure.mast.x, bendMeasure.baseline.x) - 7}
              y={bendMeasure.mast.y - 8}
              textAnchor="end"
            >{`最大 ${measuredBendMillimeters.toFixed(0)} mm`}</text>
          ) : null}
        </g>
      ) : null}
      {sideReadings.length ? (
        <g
          className="geometry-mast-side-readings"
          aria-label={`SIDEの実寸マストベンド。上部${sideReadings[0].millimeters.toFixed(0)} mm、中部${sideReadings[1].millimeters.toFixed(0)} mm、下部${sideReadings[2].millimeters.toFixed(0)} mm`}
        >
          <title>上下ブラックバンド間の直線から、実寸マスト中心軸までの前後偏位</title>
          {sideReadings.map((reading) => {
            const labelX = Math.min(reading.screen.x, reading.baseline.x) - 7
            return (
              <g key={reading.level} className={`geometry-mast-side-reading is-${reading.level}`}>
                <path d={`M${reading.screen.x.toFixed(2)} ${reading.screen.y.toFixed(2)}L${reading.baseline.x.toFixed(2)} ${reading.baseline.y.toFixed(2)}`} />
                <circle cx={reading.screen.x} cy={reading.screen.y} r="2.7" />
                <text x={labelX} y={reading.screen.y - 4} textAnchor="end">
                  {`${reading.label} · ${reading.millimeters.toFixed(0)} mm`}
                </text>
              </g>
            )
          })}
        </g>
      ) : null}
      {planReadings.length ? (
        <g className="geometry-mast-plan-readings" aria-hidden="true">
          <text className="geometry-mast-plan-heading" x={canvasWidth - 118} y="13">
            {`MAST BEND · MAX ${measuredBendMillimeters.toFixed(0)} mm`}
          </text>
          {planReadings.map((reading, index) => {
            const labelX = canvasWidth - 118
            const labelY = 29 + index * 15
            return (
              <g key={reading.level} className={`geometry-mast-plan-reading is-${reading.level}`}>
                <circle cx={reading.screen.x} cy={reading.screen.y} r="3.2" />
                <path d={`M${(reading.screen.x + 4).toFixed(2)} ${reading.screen.y.toFixed(2)}L${(labelX - 8).toFixed(2)} ${labelY.toFixed(2)}`} />
                <text x={labelX} y={labelY + 2.5}>
                  {`${reading.label} · 前 ${reading.millimeters.toFixed(0)} mm`}
                </text>
              </g>
            )
          })}
        </g>
      ) : null}
      {aftReadings.length ? (
        <g
          className={`geometry-mast-depth-readings${aftShapeLens ? ' is-shape-lens' : ''}`}
          aria-label={`STERN / 真後ろのマストベンド。前後方向は奥行きに重なるため、上部${aftReadings[0].millimeters.toFixed(0)} mm、中部${aftReadings[1].millimeters.toFixed(0)} mm、下部${aftReadings[2].millimeters.toFixed(0)} mmを数値表示`}
        >
          <title>真後ろでは見えない前後ベンドを、マスト上の高さ別奥行き量で表示</title>
          {aftShapeLens ? (
            <>
              <text className="geometry-mast-depth-key-heading" x="305" y="23">マストの曲がり（奥行き）</text>
              {aftReadings.map((reading, index) => {
                const keyY = 39 + index * 15
                return (
                  <g key={reading.level} className={`geometry-mast-depth-reading is-${reading.level}`}>
                    <circle cx={reading.screen.x} cy={reading.screen.y} r="3.2" />
                    <circle className="geometry-mast-depth-key-dot" cx="308" cy={keyY} r="2.5" />
                    <text x="316" y={keyY + 2.5}>
                      {`${reading.label} · ${reading.millimeters.toFixed(0)} mm`}
                    </text>
                  </g>
                )
              })}
            </>
          ) : aftReadings.map((reading) => (
              <g key={reading.level} className={`geometry-mast-depth-reading is-${reading.level}`}>
                <circle cx={reading.screen.x} cy={reading.screen.y} r="3.2" />
                <path d={`M${(reading.screen.x + 4).toFixed(2)} ${reading.screen.y.toFixed(2)}h12`} />
                <text x={reading.screen.x + 20} y={reading.screen.y + 2.5}>
                  {`${reading.label} · 奥 ${reading.millimeters.toFixed(0)} mm`}
                </text>
              </g>
            ))}
        </g>
      ) : null}
    </g>
  )
}

function pointAtProjectedSurface(
  surface: ProjectedSurface,
  height: number,
  u: number,
) {
  const rows = surface.rows
  const upperIndex = rows.findIndex((row) => row.height >= height)
  const lowerRow = rows[Math.max(0, upperIndex <= 0 ? 0 : upperIndex - 1)]
  const upperRow = rows[upperIndex < 0 ? rows.length - 1 : upperIndex]
  const pointOnRow = (row: (typeof rows)[number]) => {
    const scaled = Math.max(0, Math.min(1, u)) * (row.points.length - 1)
    const lowerIndex = Math.floor(scaled)
    const upperPointIndex = Math.min(row.points.length - 1, lowerIndex + 1)
    const amount = scaled - lowerIndex
    const lowerPoint = row.points[lowerIndex]
    const upperPoint = row.points[upperPointIndex]
    return {
      x: lowerPoint.x + (upperPoint.x - lowerPoint.x) * amount,
      y: lowerPoint.y + (upperPoint.y - lowerPoint.y) * amount,
    }
  }
  const lowerPoint = pointOnRow(lowerRow)
  const upperPoint = pointOnRow(upperRow)
  const amount = lowerRow === upperRow
    ? 0
    : (height - lowerRow.height) / (upperRow.height - lowerRow.height)
  return {
    x: lowerPoint.x + (upperPoint.x - lowerPoint.x) * amount,
    y: lowerPoint.y + (upperPoint.y - lowerPoint.y) * amount,
  }
}

function SurfaceLayer({
  surface,
  map,
  active,
  target,
  referenceMode,
  view,
  aftAnalysis = false,
  clothState,
}: {
  surface: ProjectedSurface
  map: Mapper
  active: Focus
  target: boolean
  referenceMode?: ComparisonMode
  view: ProjectionView
  aftAnalysis?: boolean
  clothState?: MainClothState
}) {
  const spanColumns = [0, 6, 12, 18, 24]
  const prefix = target
    ? `geometry-target is-${referenceMode ?? 'target'}`
    : 'geometry-current'
  const focusClass = surface.sail === active.sail
    ? 'is-active-sail'
    : 'is-context-sail'
  const activeRow = surface.rows.find((row) => row.level === active.level)
  const faces = target ? [] : surface.rows.slice(0, -1).flatMap((row, rowIndex) => {
    const nextRow = surface.rows[rowIndex + 1]
    return row.points.slice(0, -1).map((point, column) => {
      const nextPoint = row.points[column + 1]
      const upperNext = nextRow.points[column + 1]
      const upperPoint = nextRow.points[column]
      const midpoint = (point.u + nextPoint.u) / 2
      const crown = Math.sin(midpoint * Math.PI)
      const heightBias = 0.76 + row.height * 0.24
      const viewBias = view === 'top' ? 0.78 : view === 'aft' ? 1.08 : 1
      const opacity = Math.min(
        0.42,
        (0.09 + crown * (0.12 + row.section.draftDepth * 1.65)) * heightBias * viewBias,
      )
      return (
        <path
          key={`face-${rowIndex}-${column}`}
          className="geometry-sail-face"
          d={path([point, nextPoint, upperNext, upperPoint], map, true)}
          style={{ '--face-opacity': opacity } as CSSProperties}
        />
      )
    })
  })

  return (
    <g className={`${prefix} geometry-${surface.sail} ${focusClass}`}>
      <path className="geometry-sail-fill" d={path(outlinePoints(surface), map, true)} />
      {faces}
      <path className="geometry-sail-outline" d={path(outlinePoints(surface), map, true)} />
      {!target && surface.sail === 'main' && clothState?.traces.length ? (
        <g className={`geometry-cloth-wrinkles is-${clothState.status}`} aria-label={clothState.label}>
          {clothState.traces.map((trace) => (
            <path
              key={trace.id}
              className={`geometry-cloth-wrinkle is-${trace.kind}`}
              d={path(trace.points.map((point) => pointAtProjectedSurface(surface, point.height, point.u)), map)}
              style={{ '--wrinkle-severity': trace.severity } as CSSProperties}
            />
          ))}
        </g>
      ) : null}
      {!target && view === 'aft' && aftAnalysis && surface.sail === active.sail ? (
        <g className="geometry-aft-sail-edges" aria-hidden="true">
          <path className="geometry-aft-luff" d={path(surface.rows.map((row) => row.points[0]), map)} />
          <path className="geometry-aft-leech" d={path(surface.rows.map((row) => row.points.at(-1)!), map)} />
        </g>
      ) : null}
      {!target && view === 'aft' && aftAnalysis && surface.sail === active.sail ? (
        <g className="geometry-aft-chord-guides" aria-hidden="true">
          {surface.rows.filter((row) => row.level).map((row) => (
            <path
              key={`chord-guide-${row.level}`}
              className={row.level === active.level ? 'is-selected' : ''}
              d={path([row.points[0], row.points.at(-1)!], map)}
            />
          ))}
        </g>
      ) : null}
      {!target ? spanColumns.map((column) => (
        <path
          key={column}
          className="geometry-span-line"
          d={path(surface.rows.map((row) => row.points[column]), map)}
        />
      )) : null}
      {!target ? surface.rows.map((row) => (
        <path
          key={row.height}
          className={row.level ? 'geometry-chord-line is-draft-row' : 'geometry-chord-line'}
          d={path(row.points, map)}
        />
      )) : null}
      {!target ? surface.rows.filter((row) => row.battenStartU !== undefined).map((row) => (
        <path
          key={`batten-${row.height}`}
          className="geometry-batten"
          d={path(row.points.filter((point) => point.u >= row.battenStartU!), map)}
        />
      )) : null}
      {surface.rows.filter((row) => row.level).map((row) => {
        const selected = row.level === active.level && surface.sail === active.sail
        const peak = map(row.draftPeak)
        const levelLabel = row.level ? LEVEL_LABELS[row.level] : ''
        const stripePoints = [...row.points, row.draftPeak].sort((a, b) => a.u - b.u)
        return (
          <g key={`draft-${row.level}`} className={selected ? 'geometry-draft-row is-selected' : 'geometry-draft-row'}>
            <title>{`${surface.sail === 'main' ? 'メイン' : 'ジブ'} ${levelLabel}：最大位置 ${Math.round(row.draftPeak.u * 100)}%`}</title>
            {selected && !target ? <path className="geometry-section-band" d={path(stripePoints, map)} /> : null}
            <path className="geometry-draft-stripe" d={path(stripePoints, map)} />
            {!target ? (
              <g className="geometry-draft-peak">
                <circle className="geometry-draft-peak-ring" cx={peak.x} cy={peak.y} r={selected ? 4.4 : 3.2} />
                <circle className="geometry-draft-peak-core" cx={peak.x} cy={peak.y} r={selected ? 1.8 : 1.25} />
              </g>
            ) : null}
            {!target && view === 'aft' && aftAnalysis && surface.sail === active.sail ? (
              <text className="geometry-aft-stripe-label" x={peak.x + 7} y={peak.y - 6}>
                {row.level === 'lower' ? '25%' : row.level === 'middle' ? '50%' : '75%'}
              </text>
            ) : null}
          </g>
        )
      })}
      {!target && view !== 'aft' && activeRow && surface.sail === active.sail ? (() => {
        const peak = map(activeRow.draftPeak)
        return <text className="geometry-peak-label" x={peak.x + 7} y={peak.y - 7}>{`ピーク ${Math.round(activeRow.draftPeak.u * 100)}%`}</text>
      })() : null}
    </g>
  )
}

function ProjectionPanel({
  view,
  actual,
  reference,
  active,
  referenceMode,
  boat,
  mastBend,
  mastBendProfile,
  referenceMastBend,
  referenceMastBendProfile,
  aftDisplayMode,
  onAftDisplayModeChange,
  onPick,
  clothState,
  expanded,
  onToggleExpanded,
}: {
  view: ProjectionView
  actual: RigSurfaces
  reference: RigSurfaces
  active: Focus
  referenceMode: ComparisonMode
  boat: BoatClass
  mastBend: number
  mastBendProfile: MastBendProfile
  referenceMastBend: number
  referenceMastBendProfile: MastBendProfile
  aftDisplayMode: AftDisplayMode
  onAftDisplayModeChange: (mode: AftDisplayMode) => void
  onPick?: (focus: Focus) => void
  clothState: MainClothState
  expanded: boolean
  onToggleExpanded: () => void
}) {
  const dimensions: Record<ProjectionView, { width: number; height: number }> = {
    top: { width: 760, height: 160 },
    side: { width: 500, height: 330 },
    aft: { width: 420, height: 330 },
  }
  const { width, height } = dimensions[view]
  const hull = buildHullGeometry(boat)
  const specification = HULL_SPECIFICATIONS[boat]
  const boom = buildBoomGeometry(boat, actual.main)
  const actualMastGeometry = buildMastGeometry(boat, mastBend, mastBendProfile)
  const referenceMastGeometry = buildMastGeometry(
    boat,
    referenceMastBend,
    referenceMastBendProfile,
  )
  const [boomStart, boomEnd] = boom.centreline
  const boomAzimuthDegrees = view === 'aft'
    ? Math.atan2(boomEnd.y - boomStart.y, boomEnd.x - boomStart.x) * 180 / Math.PI
    : undefined
  const sternTarget = view === 'aft'
    ? {
        x: 0,
        y: 0,
        z: boomStart.z + CLASS_SAIL_SPECIFICATIONS[boat].main.luffMm /
          SAIL_GEOMETRY_UNIT_MM * 0.47,
      }
    : undefined
  const transomDatum = {
    x: specification.mastFromAftMm / SAIL_GEOMETRY_UNIT_MM,
    y: 0,
    z: -40 / SAIL_GEOMETRY_UNIT_MM,
  }
  const sternCamera = view === 'aft' && sternTarget
    ? createSternObservationCamera(
        transomDatum,
        sternTarget,
        specification.lengthMm * STERN_CAMERA_DISTANCE_IN_HULL_LENGTHS,
      )
    : undefined
  const rigProject: CoordinateProjector = sternCamera
    ? (point) => projectBoomEndCoordinate(point, sternCamera)
    : (point) => projectCoordinate(point, view, boomAzimuthDegrees)
  const project: CoordinateProjector = view === 'aft' && aftDisplayMode === 'shape'
    ? (point) => {
        const projected = rigProject(point)
        return { x: projected.x * AFT_SHAPE_LENS_SCALE, y: projected.y }
      }
    : rigProject
  const lens = view === 'aft' && aftDisplayMode === 'shape'
  const sails = lens ? [active.sail] : ['jib', 'main'] as const
  const projectRig = (surfaces: RigSurfaces) =>
    sails.map(sail => projectSurface(surfaces[sail], view, boomAzimuthDegrees, project))
  const actualProjected = projectRig(actual)
  const referenceProjected = projectRig(reference)
  const jibOnly = lens && active.sail === 'jib'
  const projectedBoomPoints = [
    ...boom.faces.flat(),
    ...boom.limitMarkFaces.flat(),
    ...boom.outerPointSection,
    boom.outerPoint,
    boom.clew,
    ...boom.aftEnd.outer,
    ...boom.aftEnd.inner,
    ...boom.centreline,
  ].map(project)
  const projectedMastPoints = [
    ...actualMastGeometry.sections.flat(),
    ...referenceMastGeometry.sections.flat(),
  ].map(project)
  const projectedSailHeightMastPoints = [
    ...actualMastGeometry.sections.flat(),
    ...referenceMastGeometry.sections.flat(),
  ]
    .filter((point) => point.z >= boomStart.z - 0.04)
    .map(project)
  const rigHardpoints = buildRigHardpoints(boat, mastBend, mastBendProfile)
  const projectedHullPoints = hull.allPoints.map(project)
  if (onPick) {
    return <FocusBoat
      boat={boat} active={active} actual={actualProjected} reference={referenceProjected.find(surface => surface.sail === active.sail)!}
      mode={referenceMode} onPick={onPick} aft={lens}
      project={project} hull={hull} mast={actualMastGeometry} boom={boom}
      onViewChange={onAftDisplayModeChange}
    />
  }
  const map = createMapper(
    [...actualProjected, ...referenceProjected],
    width,
    height,
    view,
    boat,
    view === 'aft'
      ? (aftDisplayMode === 'shape'
          ? jibOnly ? [] : [...projectedBoomPoints, ...projectedSailHeightMastPoints]
          : [...projectedHullPoints, ...projectedBoomPoints, ...projectedMastPoints])
      : [...projectedHullPoints, ...projectedBoomPoints, ...projectedMastPoints],
    !(view === 'aft' && aftDisplayMode === 'shape'),
  )
  const meta = VIEW_META[view]
  const classSails = CLASS_SAIL_SPECIFICATIONS[boat]
  const actualJibLuff = actualProjected
    .find((surface) => surface.sail === 'jib')
    ?.rows.map((row) => row.points[0]) ?? []
  const projectedStemhead = project(hull.jibTack)
  const projectedJibHalyardHoist = project(rigHardpoints.jibHalyardHoist)
  const jibTackStrop = actualJibLuff.length
    ? [projectedStemhead, actualJibLuff[0]]
    : []
  const jibLuffAndHalyard = actualJibLuff.length
    ? [projectedStemhead, ...actualJibLuff.slice(1), projectedJibHalyardHoist]
    : []
  const aftBounds = [
    ...actualProjected.flatMap((surface) => surface.rows.flatMap((row) => row.points)),
    ...projectedBoomPoints,
    ...projectedMastPoints,
  ]
  const aftCentreline = view === 'aft' && !jibOnly
    ? [
        { x: 0, y: Math.min(...aftBounds.map((point) => point.y)) },
        { x: 0, y: Math.max(...aftBounds.map((point) => point.y)) },
      ]
    : []
  const water = view !== 'side' ? [] : projectHullLine([
    {
      id: `${boat}:water-a`,
      x: (specification.mastFromAftMm - specification.lengthMm - 120) / SAIL_GEOMETRY_UNIT_MM,
      y: 0,
      z: -0.24,
    },
    {
      id: `${boat}:water-b`,
      x: (specification.mastFromAftMm + 120) / SAIL_GEOMETRY_UNIT_MM,
      y: 0,
      z: -0.24,
    },
  ], view, boomAzimuthDegrees, project)
  const sternWaterY = view === 'aft' && aftDisplayMode === 'boat'
    ? map(project({ ...transomDatum, z: -0.13 })).y
    : undefined
  const orderedReference = [...referenceProjected].sort((a, b) =>
    Number(a.sail === active.sail) - Number(b.sail === active.sail))
  const orderedActual = [...actualProjected].sort((a, b) =>
    Number(a.sail === active.sail) - Number(b.sail === active.sail))
  const aftMiddleRow = view === 'aft'
    ? actualProjected[0]?.rows.find((row) => row.level === 'middle')
    : undefined
  const aftLuff = aftMiddleRow ? map(aftMiddleRow.points[0]) : undefined
  const aftLeech = aftMiddleRow ? map(aftMiddleRow.points.at(-1)!) : undefined
  const cameraNote = view === 'aft'
    ? (aftDisplayMode === 'shape'
        ? `真後ろの同じカメラをセールへ拡大 · 横×${AFT_SHAPE_LENS_SCALE} · ベンドは奥行きmm`
        : '真後ろでは前後ベンドが奥行きに重なるため、TOP / MID / LOWのmmで読む')
    : view === 'side'
      ? '実寸マスト · 点線は上下ブラックバンドを結ぶ直線基準 · mm値も実寸'
      : meta.note

  return (
    <figure className={`geometry-panel geometry-panel-${view}${view === 'aft' ? ` is-${aftDisplayMode}` : ''}${expanded ? ' is-expanded' : ''}`}>
      <figcaption>
        <span>{meta.index}</span>
        <div>
          <strong>{meta.view}</strong>
          <small>{meta.title}{view === 'aft' ? ` · ${boat} M${classSails.main.battens.length}バテン` : ''}</small>
        </div>
        <div className="geometry-panel-tools">
          {view === 'aft' ? (
            <div className="geometry-aft-mode-switch" aria-label="後方ビューの表示">
              <button
                type="button"
                className={aftDisplayMode === 'shape' ? 'is-active' : ''}
                aria-pressed={aftDisplayMode === 'shape'}
                onClick={() => onAftDisplayModeChange('shape')}
              >形を読む</button>
              <button
                type="button"
                className={aftDisplayMode === 'boat' ? 'is-active' : ''}
                aria-pressed={aftDisplayMode === 'boat'}
                onClick={() => onAftDisplayModeChange('boat')}
              >実艇</button>
            </div>
          ) : null}
          <button
            type="button"
            className="geometry-panel-expand"
            aria-label={`${meta.view}を${expanded ? '3視点表示へ戻す' : '拡大する'}`}
            aria-pressed={expanded}
            onClick={onToggleExpanded}
          >
            <span aria-hidden="true">{expanded ? '3視点へ戻る' : '拡大'}</span>
          </button>
        </div>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${meta.view}。単一の3Dセール面を投影し、${cameraNote}。`}
      >
        {water.length ? <path className="geometry-waterline" d={path(water, map)} /> : null}
        {sternWaterY !== undefined ? (
          <g className="geometry-stern-waterline" aria-hidden="true">
            <path d={`M0 ${sternWaterY.toFixed(2)}H${width}`} />
            <text x="14" y={sternWaterY - 6}>WATERLINE / 水面</text>
          </g>
        ) : null}
        {aftCentreline.length ? (
          <path className="geometry-camera-centreline" d={path(aftCentreline, map)} />
        ) : null}
        {view !== 'aft' || aftDisplayMode === 'boat' ? (
          <HullLayer
            boat={boat}
            view={view}
            map={map}
            aftAzimuthDegrees={boomAzimuthDegrees}
            coordinateProjector={project}
          />
        ) : null}
        {view !== 'aft' || aftDisplayMode === 'boat' ? (
          <>
            <path className="geometry-jib-tack-strop" d={path(jibTackStrop, map)} />
            <path className="geometry-forestay" d={path(jibLuffAndHalyard, map)} />
          </>
        ) : null}
        {!jibOnly && <MastLayer
          mast={referenceMastGeometry}
          view={view}
          map={map}
          canvasWidth={width}
          aftShapeLens={view === 'aft' && aftDisplayMode === 'shape'}
          aftAzimuthDegrees={boomAzimuthDegrees}
          coordinateProjector={project}
          reference
          referenceMode={referenceMode}
          bendMillimeters={mastBendMillimeters(boat, referenceMastBend)}
        />}
        {orderedActual.map((surface) => (
          <SurfaceLayer
            key={surface.sail}
            surface={surface}
            map={map}
            active={active}
            target={false}
            view={view}
            aftAnalysis={view === 'aft' && aftDisplayMode === 'shape'}
            clothState={clothState}
          />
        ))}
        {orderedReference.map((surface) => (
          <SurfaceLayer
            key={`reference-${surface.sail}`}
            surface={surface}
            map={map}
            active={active}
            target
            referenceMode={referenceMode}
            view={view}
            aftAnalysis={view === 'aft' && aftDisplayMode === 'shape'}
          />
        ))}
        {!jibOnly && <>
        <MastLayer
          mast={actualMastGeometry}
          view={view}
          map={map}
          canvasWidth={width}
          aftShapeLens={view === 'aft' && aftDisplayMode === 'shape'}
          aftAzimuthDegrees={boomAzimuthDegrees}
          coordinateProjector={project}
          showSideStations={expanded}
          reference={false}
          bendMillimeters={mastBendMillimeters(boat, mastBend)}
        />
        <BoomLayer
          boom={boom}
          view={view}
          map={map}
          aftAzimuthDegrees={boomAzimuthDegrees}
          coordinateProjector={project}
          showAftMouthLabel={view === 'aft' && aftDisplayMode === 'shape'}
        />
        </>}
        {view === 'aft' && aftDisplayMode === 'shape' && aftLuff && aftLeech ? (
          <g className="geometry-aft-edge-labels" aria-hidden="true">
            {/* Each leader and its label must fit the 38-unit projection margin. */}
            <path d={`M${aftLuff.x.toFixed(2)} ${aftLuff.y.toFixed(2)}h-9`} />
            <text x={aftLuff.x - 12} y={aftLuff.y + 3} textAnchor="end">ラフ</text>
            <path d={`M${aftLeech.x.toFixed(2)} ${aftLeech.y.toFixed(2)}h5`} />
            <text x={aftLeech.x + 7} y={aftLeech.y + 3}>リーチ</text>
          </g>
        ) : null}
        {view === 'aft' ? (
          <g className="geometry-perspective-key" aria-hidden="true">
            <rect x="12" y="11" width={aftDisplayMode === 'shape' ? 154 : 188} height="18" />
            <text x="20" y="23">
              {aftDisplayMode === 'shape'
                ? `${active.sail === 'main' ? 'メイン' : 'ジブ'} · 横幅 ×${AFT_SHAPE_LENS_SCALE}`
                : 'STERN OBSERVATION · FULL RIG'}
            </text>
          </g>
        ) : null}
        {view === 'aft' && aftDisplayMode === 'shape' ? (
          <g className="geometry-shape-reading-key" aria-hidden="true">
            <rect x="12" y={height - 32} width="246" height="20" />
            <path d={`M20 ${height - 21}h25`} />
            <text x="52" y={height - 18}>ストライプと弦の間隔が帆の深さ</text>
          </g>
        ) : (
          <text x="14" y={height - 10} className="geometry-camera-note">{cameraNote}</text>
        )}
      </svg>
    </figure>
  )
}

const PROFILE_LEFT = 24
const PROFILE_RIGHT = 336
const PROFILE_CHORD_Y = 80
const PROFILE_DEPTH_SCALE = 410

function profilePoints(row: SurfaceRow) {
  return surfaceRowProfile(row).map((point) => ({
    x: PROFILE_LEFT + point.u * (PROFILE_RIGHT - PROFILE_LEFT),
    y: PROFILE_CHORD_Y - point.depth * PROFILE_DEPTH_SCALE,
  }))
}

function profilePath(row: SurfaceRow) {
  const points = profilePoints(row)
  return `M${points.map((point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join('L')}`
}

function profileAreaPath(row: SurfaceRow) {
  return `${profilePath(row)}L${PROFILE_RIGHT} ${PROFILE_CHORD_Y}L${PROFILE_LEFT} ${PROFILE_CHORD_Y}Z`
}

function measureStripe(surface: RigSurfaces['main'], level: SailLevel) {
  const lowerRotation = getLevelRow(surface, 'lower').rotationDegrees
  return measureSurfaceRow(getLevelRow(surface, level), lowerRotation)
}

type StripeMeasurement = ReturnType<typeof measureStripe>

function diagnoseShapeDifference(
  delta: number,
  tolerance: number,
  referenceMode: ComparisonMode,
  targetLow: string,
  targetHigh: string,
  changeLow: string,
  changeHigh: string,
) {
  if (Math.abs(delta) <= tolerance) {
    return {
      label: referenceMode === 'target' ? '適正' : 'ほぼ同じ',
      tone: 'is-good',
    }
  }
  return {
    label: delta < 0
      ? (referenceMode === 'target' ? targetLow : changeLow)
      : (referenceMode === 'target' ? targetHigh : changeHigh),
    tone: 'is-warning',
  }
}

function ShapeCheckRail({ active }: { active: Focus }) {
  const sailLabel = active.sail === 'main' ? 'メイン' : 'ジブ'
  const viewpoint = active.sail === 'main'
    ? 'ブーム中央の少し風上からヘッドへ'
    : 'フット中央・デッキ近くからヘッドへ'

  return (
    <section className="shape-check-rail" aria-labelledby="shape-check-title">
      <div className="shape-check-viewpoint">
        <span id="shape-check-title">ACTUAL BOAT / 実艇の観察位置</span>
        <strong>{sailLabel}：{viewpoint}</strong>
        <small>3本をラフからリーチまで同じ画角に入れる</small>
      </div>
      <ol className="shape-check-sequence" aria-label="セールシェイプの確認順">
        <li><b>01</b><span>条件・視点</span><small>風と画角を固定</small></li>
        <li><b>02</b><span>横線全体</span><small>3本を端まで追う</small></li>
        <li><b>03</b><span>断面</span><small>深さ → ピーク</small></li>
        <li><b>04</b><span>上下差</span><small>ツイスト・入口／出口</small></li>
        <li><b>05</b><span>一操作</span><small>操作前と比較</small></li>
      </ol>
    </section>
  )
}

function SectionInspector({
  active,
  actual,
  reference,
  referenceMode,
}: {
  active: Focus
  actual: RigSurfaces
  reference: RigSurfaces
  referenceMode: ComparisonMode
}) {
  const currentRow = getLevelRow(actual[active.sail], active.level)
  const referenceRow = getLevelRow(reference[active.sail], active.level)
  const current = measureStripe(actual[active.sail], active.level)
  const compared = measureStripe(reference[active.sail], active.level)
  const currentPeakX = PROFILE_LEFT + current.draftPosition * (PROFILE_RIGHT - PROFILE_LEFT)
  const referencePeakX = PROFILE_LEFT + compared.draftPosition * (PROFILE_RIGHT - PROFILE_LEFT)
  const currentPeakY = PROFILE_CHORD_Y - current.draftDepth * PROFILE_DEPTH_SCALE
  const referencePeakY = PROFILE_CHORD_Y - compared.draftDepth * PROFILE_DEPTH_SCALE
  const sailLabel = active.sail === 'main' ? 'メイン' : 'ジブ'
  const referenceLabel = referenceMode === 'previous' ? '操作前' : '基準'
  const selectedDiagnosis = [
    {
      key: '深さ',
      ...diagnoseShapeDifference(
        current.draftDepth - compared.draftDepth,
        0.004,
        referenceMode,
        'フラットすぎ',
        '深すぎ',
        '浅くなった',
        '深くなった',
      ),
    },
    {
      key: '位置',
      ...diagnoseShapeDifference(
        current.draftPosition - compared.draftPosition,
        0.015,
        referenceMode,
        '前すぎ',
        '後ろすぎ',
        '前へ移動',
        '後ろへ移動',
      ),
    },
    {
      key: '開き',
      ...diagnoseShapeDifference(
        current.twist - compared.twist,
        1.3,
        referenceMode,
        '閉じすぎ',
        '開きすぎ',
        '閉じた',
        '開いた',
      ),
    },
  ]
  const stripeReadings = (['lower', 'middle', 'upper'] as const).map((level) => {
    return {
      level,
      actual: measureStripe(actual[active.sail], level),
      compared: measureStripe(reference[active.sail], level),
    }
  })

  return (
    <div className="geometry-inspector" aria-live="polite">
      <div className="geometry-profile-title">
        <span>モデルによる断面</span>
        <strong>{sailLabel}・{LEVEL_LABELS[active.level]}</strong>
        <small>{referenceMode === 'target' ? 'この風での基準形との差' : '操作前からの変化'}</small>
        <div className="geometry-shape-diagnosis" aria-label={`${sailLabel}${LEVEL_LABELS[active.level]}の形状診断`}>
          {selectedDiagnosis.map((item) => (
            <div key={item.key} className={item.tone}>
              <span>{item.key}</span><b>{item.label}</b>
            </div>
          ))}
        </div>
      </div>
      <svg className={`is-${active.sail}`} viewBox="0 0 360 126" role="img" aria-label={`${sailLabel}${LEVEL_LABELS[active.level]}。深さ${(current.draftDepth * 100).toFixed(1)}%、ピーク位置${Math.round(current.draftPosition * 100)}%`}>
        <path className="geometry-profile-current-fill" d={profileAreaPath(currentRow)} />
        <path className="geometry-profile-chord" d={`M${PROFILE_LEFT} ${PROFILE_CHORD_Y}H${PROFILE_RIGHT}`} />
        <path className={`geometry-profile-target is-${referenceMode}`} d={profilePath(referenceRow)} />
        <path className="geometry-profile-current" d={profilePath(currentRow)} />
        <circle className={`geometry-profile-target-point is-${referenceMode}`} cx={referencePeakX} cy={referencePeakY} r="3.2" />
        <circle className="geometry-profile-current-point" cx={currentPeakX} cy={currentPeakY} r="3.7" />
        <path className="geometry-profile-depth-measure" d={`M${currentPeakX} ${PROFILE_CHORD_Y}V${currentPeakY}`} />
        <path className="geometry-profile-position-measure" d={`M${PROFILE_LEFT} 103H${currentPeakX}`} />
        <path className="geometry-profile-measure-ticks" d={`M${currentPeakX - 4} ${PROFILE_CHORD_Y}H${currentPeakX + 4}M${currentPeakX - 4} ${currentPeakY}H${currentPeakX + 4}M${PROFILE_LEFT} 99V107M${currentPeakX} 99V107`} />
        <text className="geometry-profile-depth-label" x={currentPeakX + 7} y={(PROFILE_CHORD_Y + currentPeakY) / 2}>{`深さ ${(current.draftDepth * 100).toFixed(1)}%c`}</text>
        <text className="geometry-profile-position-label" x={(PROFILE_LEFT + currentPeakX) / 2} y="117" textAnchor="middle">{`ピーク位置 ${Math.round(current.draftPosition * 100)}%c`}</text>
        <text x={PROFILE_LEFT} y="94">LUFF 0%</text><text x={PROFILE_RIGHT} y="94" textAnchor="end">LEECH 100%</text>
      </svg>
      <div className="geometry-stripe-readings" aria-label={`${sailLabel}の3本のドラフトストライプ`}>
        {stripeReadings.map((reading) => (
          <div key={reading.level} className={reading.level === active.level ? 'is-selected' : ''}>
            <span>{LEVEL_LABELS[reading.level]}</span>
            <strong>深さ {(reading.actual.draftDepth * 100).toFixed(1)}%</strong>
            <b>ピーク {Math.round(reading.actual.draftPosition * 100)}%</b>
            <em>ツイスト {reading.actual.twist.toFixed(1)}° · 入口 {reading.actual.entryAngle.toFixed(1)}° · 出口 {reading.actual.exitAngle.toFixed(1)}°</em>
            <small>{referenceLabel} 深さ {(reading.compared.draftDepth * 100).toFixed(1)}% / ピーク {Math.round(reading.compared.draftPosition * 100)}% / ツイスト {reading.compared.twist.toFixed(1)}°</small>
          </div>
        ))}
      </div>
    </div>
  )
}

function stripeChanges(before: StripeMeasurement, after: StripeMeasurement, level: SailLevel, mode: ComparisonMode) {
  return stripeReadings({
    level,
    draftDepthPoints: (after.draftDepth - before.draftDepth) * 100,
    draftPositionPoints: (after.draftPosition - before.draftPosition) * 100,
    twistDegrees: after.twist - before.twist,
  }, mode)
}

function moveDescription({ control, from, to, released }: ControlMove) {
  const direction = ACTION_DIRECTIONS[control][to > from ? 'increase' : 'decrease']
  const action = `${CONTROL_LABELS[control]}を${direction} ${formatMovePosition(control, from)} → ${formatMovePosition(control, to)}`
  return released ? `${action}（${CONTROL_LABELS[released.control]} ${released.from} → 0 も含む）` : action
}

function FocusProfile({ active, actual, reference, mode, hasMove, onCompare }: {
  active: Focus
  actual: RigSurfaces
  reference: RigSurfaces
  mode: ComparisonMode
  hasMove: boolean
  onCompare: BoatViewProps['onComparisonModeChange']
}) {
  const { sail, level } = active
  const before = measureStripe(reference[sail], level)
  const after = measureStripe(actual[sail], level)
  const delta = stripeChanges(before, after, level, mode)
  const label = mode === 'previous' ? '操作前' : '基準形'
  const selection = `${sail === 'main' ? 'メイン' : 'ジブ'} ${LEVEL_LABELS[level]}`
  const rows = [
    ['深さ', before.draftDepth * 100, after.draftDepth * 100, '%', delta.depth],
    ['最大位置', before.draftPosition * 100, after.draftPosition * 100, '%', delta.position],
    ['ねじれ', before.twist, after.twist, '°', delta.twist],
  ] as const

  return (
    <section className={`focus-profile is-${sail} is-${mode}`}>
      <div className="profile-title">
        <h3>{selection}</h3>
        <div role="group" className="switch" aria-label="比較する形">
          <button type="button" aria-pressed={mode === 'previous'} disabled={!hasMove} onClick={() => onCompare('previous')}>操作前</button>
          <button type="button" aria-pressed={mode === 'target'} onClick={() => onCompare('target')}>基準形</button>
        </div>
      </div>
      <svg viewBox="0 -12 360 124" role="img" aria-label={`${selection}の断面`}>
        <title>前縁から後縁へ。丸は最も深い位置。深さと最大位置を比べ、ねじれは角度で読みます。</title>
        {[24, 102, 180, 258, 336].map((x, index) => (
          <g key={x}>
            <path d={`M${x} 3V84`} stroke="#c5d4e2" strokeDasharray="3 4" />
            <text x={x} y="104" textAnchor="middle">{['前縁', '25%', '50%', '75%', '後縁'][index]}</text>
          </g>
        ))}
        <path d="M24 80H336" stroke="#809ab3" />
        <path d={profileAreaPath(getLevelRow(actual[sail], level))} fill="var(--sail-color)" opacity=".1" />
        {[before, after].map((reading, i) => {
          const x = PROFILE_LEFT + reading.draftPosition * (PROFILE_RIGHT - PROFILE_LEFT)
          const y = PROFILE_CHORD_Y - reading.draftDepth * PROFILE_DEPTH_SCALE
          return (
            <g key={i} className={i ? 'line-now' : 'line-before'}>
              <path d={profilePath(getLevelRow((i ? actual : reference)[sail], level))} fill="none" strokeWidth={i ? 3.5 : 2.5} />
              <path d={`M${x} ${y}V80`} strokeWidth="1.5" />
              <circle cx={x} cy={y} r={i ? 5 : 7} />
            </g>
          )
        })}
      </svg>
      <table aria-label={`${selection}の${label}と現在`}>
        <thead>
          <tr>
            <th scope="col">モデル値</th>
            <th scope="col"><i className="line-before" />{label}</th>
            <th scope="col"><i className="line-now" />現在</th>
            <th scope="col">{label}との差</th>
          </tr>
        </thead>
        <tbody>{rows.map(([title, from, to, unit, reading]) => (
          <tr key={title}>
            <th scope="row">{title}</th>
            <td>{from.toFixed(1)}{unit}</td>
            <td>{to.toFixed(1)}{unit}</td>
            <td><strong>{reading.value}</strong><small>{reading.direction}</small></td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  )
}

function StripeComparison({
  active, actual, reference, mode, move, conditions, onSelect,
}: {
  active: Focus
  conditions: string
  actual: RigSurfaces
  reference: RigSurfaces
  mode: ComparisonMode
  move?: ControlMove
  onSelect: (focus: Focus) => void
}) {
  const sail = active.sail
  const label = mode === 'previous' ? '操作前' : '基準形'
  const sailLabel = sail === 'main' ? 'メイン' : 'ジブ'
  const peak = (reading: StripeMeasurement) => ({
    cx: PROFILE_LEFT + reading.draftPosition * (PROFILE_RIGHT - PROFILE_LEFT),
    cy: PROFILE_CHORD_Y - reading.draftDepth * PROFILE_DEPTH_SCALE,
  })
  return (
    <section className={`stripe-comparison is-${sail} is-${mode}`} id="stripe-comparison" tabIndex={-1} aria-labelledby="stripe-title">
      <header>
        <h3 id="stripe-title">{sailLabel}の{label}との差</h3>
        <span><i />現在 <i className="is-dashed" />{label}</span>
        <a href="#trim-controls">操作へ</a>
      </header>
      <p className="stripe-action">
        <span>{conditions} ｜ 現在 − {label}</span>
        {mode === 'previous' && move
          ? <strong>{moveDescription(move)}</strong>
          : move ? '「操作前」で直前の操作と比べられます。' : '一本動かすと、今の設定が「操作前」になります。'}
      </p>
      <table>
        <thead>
          <tr><th scope="col">高さ</th><th scope="col">断面</th><th scope="col">深さ</th><th scope="col">最大位置</th><th scope="col">ねじれ</th></tr>
        </thead>
        <tbody>
          {(['upper', 'middle', 'lower'] as const).map(level => {
            const before = measureStripe(reference[sail], level)
            const after = measureStripe(actual[sail], level)
            const { depth, position, twist } = stripeChanges(before, after, level, mode)
            const selected = active.level === level
            return (
              <tr key={level} className={selected ? 'is-selected' : undefined}>
                <th scope="row">
                  <button type="button" aria-pressed={selected} onClick={() => onSelect({ sail, level })}>
                    {LEVEL_LABELS[level]}
                  </button>
                </th>
                <td>
                  <svg viewBox="12 -8 336 100" aria-hidden="true">
                    <path className="stripe-chord" d="M24 80H336" />
                    <path className={`stripe-current is-${sail}`} d={profilePath(getLevelRow(actual[sail], level))} />
                    <path className={`stripe-reference is-${mode}`} d={profilePath(getLevelRow(reference[sail], level))} />
                    <circle className="stripe-peak" {...peak(before)} r="10" />
                    <circle className={`stripe-current is-${sail}`} {...peak(after)} r="6" />
                  </svg>
                </td>
                {[depth, position, twist].map(({ value, direction }, index) => (
                  <td key={index}>
                    <strong>{value}</strong>
                    <small>{direction}</small>
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p>断面は同じ幅で重ね、最大位置は前縁から測ります。pt は割合の差、ねじれは下部が基点。≈ 0 は表示上、方向を判別できません。</p>
    </section>
  )
}

const MAST_BEND_LENS_SCALE = 20

type MastBendTraceLayout = {
  baselineX: number
  topY: number
  bottomY: number
}

function mastBendTrace(
  mast: MastGeometry,
  layout: MastBendTraceLayout = { baselineX: 52, topY: 8, bottomY: 60 },
) {
  const lower = mast.centreline[0]
  const upper = mast.centreline.at(-1)
  if (!lower || !upper) throw new Error('A mast trace requires at least two stations')

  const { baselineX, topY, bottomY } = layout
  const span = Math.max(1e-9, upper.z - lower.z)
  const verticalScale = (bottomY - topY) / span
  const points = mast.centreline.map((point) => {
    const amount = (point.z - lower.z) / span
    const straightX = lower.x + (upper.x - lower.x) * amount
    return {
      x: baselineX + (point.x - straightX) * verticalScale * MAST_BEND_LENS_SCALE,
      y: bottomY - amount * (bottomY - topY),
    }
  })
  const maximum = points.reduce((current, point) =>
    Math.abs(point.x - baselineX) > Math.abs(current.x - baselineX) ? point : current,
  )

  return {
    baselineX,
    topY,
    bottomY,
    maximum,
    path: `M${points.map((point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join('L')}`,
  }
}

function MastBendTrace({
  phase,
  mast,
  bendMillimeters,
}: {
  phase: 'before' | 'after'
  mast: MastGeometry
  bendMillimeters: number
}) {
  const trace = mastBendTrace(mast)
  const phaseLabel = phase === 'before' ? '操作前' : '操作後'

  return (
    <div className={`mast-bend-trace is-${phase}`}>
      <div className="mast-bend-label">
        <span>マスト</span>
        <strong>{bendMillimeters.toFixed(0)}<small> mm</small></strong>
        <small>直線基準からの最大たわみ · 横変位 ×{MAST_BEND_LENS_SCALE}</small>
      </div>
      <svg viewBox="0 0 104 68" role="img" aria-label={`${phaseLabel}のマスト。最大たわみ${bendMillimeters.toFixed(0)} mm。艇首を左にして、直線基準との差を横方向${MAST_BEND_LENS_SCALE}倍で表示`}>
        <path className="mast-bend-straight" d={`M${trace.baselineX} ${trace.bottomY}V${trace.topY}`} />
        <path className="mast-bend-curve" d={trace.path} />
        <path className="mast-bend-measure" d={`M${trace.baselineX} ${trace.maximum.y}H${trace.maximum.x}`} />
        <circle className="mast-bend-point" cx={trace.maximum.x} cy={trace.maximum.y} r="3" />
        <text x="4" y="11">HEAD</text>
        <text className="mast-bend-direction" x="100" y="11" textAnchor="end">← BOW / 前</text>
        <text x="4" y="63">DECK</text>
        <text x="100" y="63" textAnchor="end">BEND ×{MAST_BEND_LENS_SCALE}</text>
      </svg>
    </div>
  )
}

function SectionTrace({
  phase,
  sail,
  level,
  row,
  reading,
  mast,
  mastBendMm,
  controlPosition,
}: {
  phase: 'before' | 'after'
  sail: Focus['sail']
  level: SailLevel
  row: SurfaceRow
  reading: StripeMeasurement
  mast: MastGeometry
  mastBendMm: number
  controlPosition: string
}) {
  const peakX = PROFILE_LEFT + reading.draftPosition * (PROFILE_RIGHT - PROFILE_LEFT)
  const peakY = PROFILE_CHORD_Y - reading.draftDepth * PROFILE_DEPTH_SCALE
  const phaseLabel = phase === 'before' ? '操作前' : '操作後'
  const sailLabel = sail === 'main' ? 'メイン' : 'ジブ'

  return (
    <figure className={`change-trace-card is-${phase} is-${sail}`}>
      <figcaption>
        <span>{phase === 'before' ? 'BEFORE' : 'AFTER'} / {phaseLabel}</span>
        <strong>{sailLabel}・{LEVEL_LABELS[level]}</strong>
        <small>{controlPosition}</small>
      </figcaption>
      <svg viewBox="0 0 360 108" role="img" aria-label={`${phaseLabel}の${sailLabel}${LEVEL_LABELS[level]}。深さ${(reading.draftDepth * 100).toFixed(1)}%、最大位置${(reading.draftPosition * 100).toFixed(1)}%`}>
        <path className="change-trace-grid" d={`M${PROFILE_LEFT} 24H${PROFILE_RIGHT}M${PROFILE_LEFT} 52H${PROFILE_RIGHT}`} />
        <path className="change-trace-fill" d={profileAreaPath(row)} />
        <path className="change-trace-chord" d={`M${PROFILE_LEFT} ${PROFILE_CHORD_Y}H${PROFILE_RIGHT}`} />
        <path className="change-trace-line" d={profilePath(row)} />
        <path className="change-trace-depth" d={`M${peakX} ${PROFILE_CHORD_Y}V${peakY}`} />
        <circle className="change-trace-peak" cx={peakX} cy={peakY} r="4" />
        <text x={PROFILE_LEFT} y="99">LUFF 0%</text>
        <text x={peakX} y="99" textAnchor="middle">PEAK {(reading.draftPosition * 100).toFixed(1)}%</text>
        <text x={PROFILE_RIGHT} y="99" textAnchor="end">LEECH 100%</text>
      </svg>
      <dl>
        <div><dt>深さ</dt><dd>{(reading.draftDepth * 100).toFixed(1)}<small>%c</small></dd></div>
        <div><dt>最大位置</dt><dd>{(reading.draftPosition * 100).toFixed(1)}<small>%c</small></dd></div>
        <div><dt>ツイスト</dt><dd>{reading.twist.toFixed(1)}<small>°</small></dd></div>
      </dl>
      <MastBendTrace phase={phase} mast={mast} bendMillimeters={mastBendMm} />
    </figure>
  )
}

function BeforeAfterBench({
  boat,
  active,
  before,
  after,
  beforeMastBend,
  beforeMastBendProfile,
  afterMastBend,
  afterMastBendProfile,
  move,
}: {
  boat: BoatClass
  active: Focus
  before: RigSurfaces
  after: RigSurfaces
  beforeMastBend: number
  beforeMastBendProfile: MastBendProfile
  afterMastBend: number
  afterMastBendProfile: MastBendProfile
  move: ControlMove
}) {
  const beforeSurface = before[active.sail]
  const afterSurface = after[active.sail]
  const beforeRow = getLevelRow(beforeSurface, active.level)
  const afterRow = getLevelRow(afterSurface, active.level)
  const beforeReading = measureStripe(beforeSurface, active.level)
  const afterReading = measureStripe(afterSurface, active.level)
  const beforeMast = useMemo(
    () => buildMastGeometry(boat, beforeMastBend, beforeMastBendProfile),
    [beforeMastBend, beforeMastBendProfile, boat],
  )
  const afterMast = useMemo(
    () => buildMastGeometry(boat, afterMastBend, afterMastBendProfile),
    [afterMastBend, afterMastBendProfile, boat],
  )
  const beforeMastBendMm = mastBendMillimeters(boat, beforeMastBend)
  const afterMastBendMm = mastBendMillimeters(boat, afterMastBend)
  const { depth, position, twist } = stripeChanges(beforeReading, afterReading, active.level, 'previous')
  const mastBend = deltaReading(
    afterMastBendMm - beforeMastBendMm,
    ' mm',
    '曲がりが増えた',
    '曲がりが減った',
    0.5,
  )
  const sailLabel = active.sail === 'main' ? 'メイン' : 'ジブ'
  const focusLabel = `${sailLabel}・${LEVEL_LABELS[active.level]}`
  const beforePosition = `${CONTROL_LABELS[move.control]} ${formatMovePosition(move.control, move.from)}`
  const afterPosition = `${CONTROL_LABELS[move.control]} ${formatMovePosition(move.control, move.to)}`

  return (
    <section className="before-after-bench" aria-labelledby="change-trace-title">
      <p className="change-trace-announcement" aria-live="polite" aria-atomic="true">
        {`${moveDescription(move)}。${focusLabel}は、深さ${depth.direction}、最大位置${position.direction}、ツイスト${twist.direction}。マストの曲がりは${mastBend.direction}。`}
      </p>
      <header className="change-trace-head">
        <span>CHANGE TRACE / 操作前後</span>
        <h3 id="change-trace-title">{move.released ? '前後プラーの切替' : CONTROL_LABELS[move.control]}で、{focusLabel}はどう変わった？</h3>
        <p>左は操作開始時のまま固定。右は現在の形です。</p>
        <small>{moveDescription(move)}</small>
      </header>

      <div className="change-trace-comparison">
        <SectionTrace
          phase="before"
          sail={active.sail}
          level={active.level}
          row={beforeRow}
          reading={beforeReading}
          mast={beforeMast}
          mastBendMm={beforeMastBendMm}
          controlPosition={beforePosition}
        />
        <div className="change-trace-arrow" aria-hidden="true">
          <span>SAME STRIPE</span>
          <b>→</b>
          <small>同じ高さ</small>
        </div>
        <SectionTrace
          phase="after"
          sail={active.sail}
          level={active.level}
          row={afterRow}
          reading={afterReading}
          mast={afterMast}
          mastBendMm={afterMastBendMm}
          controlPosition={afterPosition}
        />
      </div>

      <div className="change-trace-deltas" aria-label={`${focusLabel}の変化量`}>
        <div><span>深さの変化</span><strong>{depth.value}</strong><small>{depth.direction}</small></div>
        <div><span>最大位置の変化</span><strong>{position.value}</strong><small>{position.direction}</small></div>
        <div><span>ツイストの変化</span><strong>{twist.value}</strong><small>{twist.direction}</small></div>
        <div><span>マストの曲がり</span><strong>{mastBend.value}</strong><small>{mastBend.direction}</small></div>
      </div>
    </section>
  )
}

const MAST_STATION_META = [
  { level: 'upper', label: 'TOP / 上部', height: '75%' },
  { level: 'middle', label: 'MID / 中部', height: '50%' },
  { level: 'lower', label: 'LOW / 下部', height: '25%' },
] as const

function formatMastDelta(value: number) {
  if (Math.abs(value) < 0.05) return '≈ 0 mm'
  return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)} mm`
}

function MastResponsePanel({
  boat, result, reference, mode,
}: {
  boat: BoatClass
  result: TrimResult
  reference: TrimResult['actual']
  mode: ComparisonMode
}) {
  const currentStations = mastBendProfileMillimeters(
    boat,
    result.actual.main.mastBend,
    result.actual.main.mastBendProfile,
  )
  const referenceStations = mastBendProfileMillimeters(
    boat,
    reference.main.mastBend,
    reference.main.mastBendProfile,
  )
  const maximumBend = CLASS_RIG_SPECIFICATIONS[boat].loadedBendMaxMm

  return (
    <section className="mast-response-panel" aria-labelledby="mast-response-title">
      <header>
        <span>MAST LOAD MAP / マストの動き</span>
        <h3 id="mast-response-title">前方への曲がり · {mode === 'previous' ? '操作前' : '基準形'}との差</h3>
        <small>＋は曲がりが増え、−は減った高さです。</small>
      </header>

      <div className="mast-load-paths" aria-label="マストとセールの相互作用">
        <div className="is-coupled">
          <em>連成</em>
          <span>セールの深さ・ツイスト</span><b>→</b><span>風圧反力 → ベンド</span><b>↺</b><span>ベンド → セール形状</span>
        </div>
      </div>

      <div className="mast-station-readout" aria-label="高さ別の前後ベンド">
        {MAST_STATION_META.map(({ level, label, height }) => {
          const current = currentStations[level]
          const delta = current - referenceStations[level]
          const stationStyle = {
            '--mast-station': `${Math.min(100, current / maximumBend * 100)}%`,
          } as CSSProperties
          return (
            <div key={level} className={`mast-station is-${level}`} style={stationStyle}>
              <span>{label}<small>{height}高さ</small></span>
              <i aria-hidden="true"><b /></i>
              <strong>{formatMastDelta(delta)}</strong>
              <small>現在 {current.toFixed(0)} mm</small>
            </div>
          )
        })}
      </div>

    </section>
  )
}

export function BoatView({
  view,
  onViewChange,
  boat,
  angle,
  windSpeed,
  controls,
  result,
  previousResult,
  courseNotice,
  active,
  automatic,
  onFocusChange,
  comparisonMode,
  lastMove,
  shareStatus,
  onComparisonModeChange,
  onShareShape,
}: BoatViewProps) {
  const aftDisplayMode = view.aft
  const setAftDisplayMode = (aft: AftDisplayMode) => onViewChange({ ...view, aft })
  const [expandedView, setExpandedView] = useState<ProjectionView | null>(null)
  const actualSurfaces = useMemo(
    () => buildRigSurfaces(boat, result.actual),
    [boat, result.actual],
  )
  const previousSurfaces = useMemo(
    () => buildRigSurfaces(boat, previousResult.actual),
    [boat, previousResult.actual],
  )
  const referenceSurfaces = useMemo(
    () => comparisonMode === 'previous'
      ? previousSurfaces
      : buildRigSurfaces(boat, result.target),
    [boat, comparisonMode, previousSurfaces, result.target],
  )
  const referenceLabel = comparisonMode === 'previous' ? '操作前' : '基準形'
  const clothState = diagnoseMainCloth({
    boat,
    windSpeed,
    controls,
    targetControls: result.targetControls,
    mastBend: result.actual.main.mastBend,
    targetMastBend: result.target.main.mastBend,
  })
  const geometryReference = boat === '420'
    ? 'WS DRAWING #5J · NORTH M-12'
    : 'WS 470-003 · NORTH N17-L26'

  const projection = {
    actual: actualSurfaces,
    reference: referenceSurfaces,
    active,
    referenceMode: comparisonMode,
    boat,
    mastBend: result.actual.main.mastBend,
    mastBendProfile: result.actual.main.mastBendProfile,
    referenceMastBend:
      comparisonMode === 'previous'
        ? previousResult.actual.main.mastBend
        : result.target.main.mastBend,
    referenceMastBendProfile:
      comparisonMode === 'previous'
        ? previousResult.actual.main.mastBendProfile
        : result.target.main.mastBendProfile,
    aftDisplayMode,
    onAftDisplayModeChange: setAftDisplayMode,
    clothState,
  }

  return (
    <section className="boat-view geometry-view" aria-labelledby="boat-view-title">
      <div className="view-toolbar" id="boat-view-title" tabIndex={-1} aria-label="帆と断面の選択">
        <h2>{boat}の帆</h2>
        <div className="switch" role="group" aria-label="観察するセール">
          {(['main', 'jib'] as const).map(sail => (
            <button key={sail} type="button" className={`sail-choice is-${sail}`}
              aria-pressed={active.sail === sail} onClick={() => onFocusChange({ ...active, sail })}>
              {sail === 'main' ? 'メイン' : 'ジブ'}
            </button>
          ))}
        </div>
        <button type="button" className="follow-sail" aria-pressed={automatic}
          onClick={() => onFocusChange(automatic ? active : null)}>操作連動</button>
        <button type="button" className="geometry-share-button" onClick={onShareShape}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M9 9H4v12h16V9h-5M12 15V3m-5 5 5-5 5 5" />
          </svg>共有
        </button>
      </div>
      {shareStatus ? <div className="geometry-share-status" role="status">
          {shareStatus.startsWith('共有URL: ') ? (
            <label>設定と選択断面のURLをコピーしてください。操作履歴は含みません。
              <textarea readOnly rows={3} style={{ width: '100%' }} value={shareStatus.slice('共有URL: '.length)}
                onFocus={event => event.currentTarget.select()} />
            </label>
          ) : shareStatus}
        </div> : null}

      <div className="sail-analysis">
        <ProjectionPanel {...projection} view={aftDisplayMode === 'shape' ? 'aft' : 'side'}
          expanded={false} onToggleExpanded={() => {}} onPick={onFocusChange} />
        <FocusProfile active={active} actual={actualSurfaces} reference={referenceSurfaces}
          mode={comparisonMode} hasMove={Boolean(lastMove)} onCompare={onComparisonModeChange} />
      </div>
      <StripeComparison
        active={active}
        conditions={`${boat}・真風 ${angle}° / ${windSpeed} kt`}
        actual={actualSurfaces}
        reference={referenceSurfaces}
        mode={comparisonMode}
        move={lastMove}
        onSelect={onFocusChange}
      />
      <details className="all-views" open={view.threeViews} onToggle={event => {
        const threeViews = event.currentTarget.open
        if (view.threeViews !== threeViews) onViewChange({ ...view, threeViews })
      }}>
        <summary>上・横・後ろの三面図を比べる</summary>
        <p>{geometryReference} · 真風 {angle}° / {windSpeed} kt → 見かけ風 {result.apparentWindAngle.toFixed(1)}° / {result.apparentWindSpeed.toFixed(1)} kt · ブーム {result.actual.main.angle.toFixed(1)}°</p>
        <div className="geometry-legend" aria-label="形状の凡例">
          <span><i className="legend-main" />メイン</span>
          <span><i className="legend-jib" />ジブ</span>
          <span><i className="legend-draft" />ストライプ／ピーク</span>
          <span><i className="legend-black-band" />ブラックバンド</span>
          <span><i className={`legend-reference is-${comparisonMode}`} />{referenceLabel}</span>
        </div>
        {view.threeViews && <div className={`geometry-stage${expandedView ? ` is-expanded is-expanded-${expandedView}` : ''}`}>
          {(['top', 'side', 'aft'] as const).map(view => (
            <ProjectionPanel key={view} view={view} {...projection}
              expanded={expandedView === view}
              onToggleExpanded={() => setExpandedView(current => current === view ? null : view)}
            />
          ))}
        </div>}
      </details>
      <ShapeCheckRail active={active} />
      <details className="measurement-detail">
        <summary>{active.sail === 'main' ? 'メイン' : 'ジブ'}・{LEVEL_LABELS[active.level]}の断面とマストを詳しく見る</summary>
        {lastMove && comparisonMode === 'previous' ? (
          <BeforeAfterBench
            boat={boat}
            active={active}
            before={previousSurfaces}
            after={actualSurfaces}
            beforeMastBend={previousResult.actual.main.mastBend}
            beforeMastBendProfile={previousResult.actual.main.mastBendProfile}
            afterMastBend={result.actual.main.mastBend}
            afterMastBendProfile={result.actual.main.mastBendProfile}
            move={lastMove}
          />
        ) : (
          <>
            <SectionInspector
              active={active}
              actual={actualSurfaces}
              reference={referenceSurfaces}
              referenceMode={comparisonMode}
            />
            <div className="course-notice geometry-course-notice">
              <span>LIVE CAUSE → SHAPE</span>
              <p>{courseNotice}</p>
            </div>
          </>
        )}
        <MastResponsePanel
          boat={boat}
          result={result}
          reference={comparisonMode === 'previous' ? previousResult.actual : result.target}
          mode={comparisonMode}
        />
      </details>
      <div className={`geometry-cloth-readout is-${clothState.tone}`} role="status">
        <span>CLOTH / シワを読む</span>
        <strong>{clothState.label}</strong>
        <p>{clothState.explanation}</p>
        <small>
          {`推定ベンド ${clothState.mastBendMm.toFixed(0)} mm · 基準 ${clothState.targetMastBendMm.toFixed(0)} mm · ${boat}ガイド ${CLASS_RIG_SPECIFICATIONS[boat].tuningPrebendRangeMm.join('–')} mm`}
        </small>
      </div>

    </section>
  )
}
