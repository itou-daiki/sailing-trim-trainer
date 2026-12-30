import { fitProjection } from '../domain/sailGeometry'
import type { BoomGeometry, CoordinateProjector, MastGeometry, ProjectedSurface } from '../domain/sailGeometry'
import type { HullGeometry } from '../domain/hullGeometry'
import type { BoatClass } from '../domain/types'
import { LEVEL_LABELS, type ShapeFocus, type ComparisonMode } from '../domain/shapeComparison'
import { outlinePoints, path } from './projectionPaths'

type FocusBoatProps = {
  boat: BoatClass
  active: ShapeFocus
  actual: ProjectedSurface[]
  reference: ProjectedSurface
  mode: ComparisonMode
  aft: boolean
  hull: HullGeometry
  boom: BoomGeometry
  mast: MastGeometry
  project: CoordinateProjector
  onPick: (focus: ShapeFocus) => void
  onViewChange: (mode: 'shape' | 'boat') => void
}

const stations = ['upper', 'middle', 'lower'] as const
const stripe = (row: ProjectedSurface['rows'][number]) =>
  [...row.points, row.draftPeak].sort((a, b) => a.u - b.u)

// Use the same projection and draft peaks as the three detailed views.
// Reserve the right edge for touch targets, independent of the sail's shape.
export function FocusBoat({ boat, active, actual, reference, mode, aft, project, hull, boom, mast, onPick, onViewChange }: FocusBoatProps) {
  const selected = actual.find(surface => surface.sail === active.sail)!
  const frame: Array<{ x: number; y: number }> = [...actual, reference].flatMap(surface => surface.rows.flatMap(row => row.points))
  if (!aft) frame.push(...hull.allPoints.map(project))
  const map = fitProjection(frame, 260, 284, 'side', 11)
  const keel = hull.sections.map(points => points.reduce((a, b) => a.z < b.z ? a : b))
  const sailName = active.sail === 'main' ? 'メイン' : 'ジブ'

  return (
    <div className={`focus-boat is-${active.sail}`}>
      <div className="camera-controls">
        <div role="group" aria-label="帆を見る向き">
          <button type="button" aria-pressed={!aft} onClick={() => onViewChange('boat')}>斜め横</button>
          <button type="button" aria-pressed={aft} onClick={() => onViewChange('shape')}>後ろ</button>
        </div>
        <span>{boat} · {aft ? '横幅 ×3' : '全景'}</span>
      </div>
      <div className="sail-canvas">
        <svg viewBox="0 0 360 284" role="img" aria-label={`${aft ? '後方・横幅3倍' : '斜め横'}の${sailName}、${LEVEL_LABELS[active.level]}を選択中`}>
          {!aft && (
            <g strokeLinejoin="round">
              <path d={path([...hull.gunwaleLines[0], ...keel.reverse()].map(project), map, true)} fill="#90ccde" stroke="#c3eff8" />
              <path d={path(hull.deckOutline.map(project), map, true)} fill="#e1f3f8" stroke="#62afc0" />
              <path d={path(hull.cockpitOutline.map(project), map, true)} fill="#347991" stroke="#0f465b" />
              <path d={path(hull.mainsheetTrack.map(project), map)} stroke="white" />
              <path d={path(mast.centreline.map(project), map)} stroke="#b3d2dd" fill="none" strokeWidth="3" />
              <path d={path(boom.centreline.map(project), map)} stroke="#f1ceb3" strokeWidth="3" />
              <path d={path([project(hull.jibTack), ...actual.find(s => s.sail === 'jib')!.rows.map(row => row.points[0])], map)} stroke="#92dacc" fill="none" />
            </g>
          )}
          {actual.map(surface => (
            <g key={surface.sail} className={`plot-sail is-${surface.sail}`} opacity={surface === selected ? 1 : 0.72}>
              <path d={path(outlinePoints(surface), map, true)} className="cloth" />
              {surface.rows.filter((_, i) => i % 3 === 0).map(row => (
                <path key={row.height} d={path(row.points, map)} fill="none" stroke="#396384" strokeOpacity=".22" strokeWidth=".7" />
              ))}
              {surface.rows.filter(row => row.battenStartU !== undefined).map(row => (
                <path key={row.height} d={path(row.points.filter(p => p.u >= row.battenStartU!), map)}
                  stroke="#627c8c" strokeWidth="1.4" fill="none" />
              ))}
              {surface.rows.filter(row => row.level).map(row => (
                <path key={row.level} d={path(stripe(row), map)} className="seam" />
              ))}
            </g>
          ))}
          <path d={path(outlinePoints(reference), map, true)} className={`prior-sail is-${mode}`} />
          {stations.map((level, i) => {
            const row = selected.rows.find(r => r.level === level)!
            const prior = reference.rows.find(r => r.level === level)!
            const peak = map(row.draftPeak)
            const chosen = active.level === level
            return (
              <g key={level} className={chosen ? 'plot-level is-picked' : 'plot-level'}>
                <path d={path(stripe(prior), map)} className={`prior-sail is-${mode}`} />
                <path d={path(stripe(row), map)} className="live-stripe" />
                <path d={`M${peak.x} ${peak.y} H255 L276 ${66 + 76 * i} H350`} className="leader" />
                <circle cx={peak.x} cy={peak.y} r={chosen ? 5 : 3.3} />
              </g>
            )
          })}
        </svg>
        {stations.map((level, i) => (
          <button type="button" key={level} style={{ top: `${(66 + 76 * i) / 284 * 100}%` }}
            aria-label={`${LEVEL_LABELS[level]}を選択`} aria-pressed={level === active.level} onClick={() => onPick({ sail: active.sail, level })}>
            {LEVEL_LABELS[level]}
          </button>
        ))}
      </div>
    </div>
  )
}
