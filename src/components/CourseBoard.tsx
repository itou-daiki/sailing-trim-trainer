import { courseName, WIND_ANGLE, WIND_SPEED } from '../domain/course'

type CourseBoardProps = {
  angle: number
  windSpeed: number
  apparentWindAngle: number
  apparentWindSpeed: number
  boomAngle: number
  mainTrimLabel: string
  locked?: boolean
  onToggleComparison?: () => void
  onCourseChange: (angle: number) => void
  onWindChange: (speed: number) => void
}

const COURSES = [
  { angle: 45, jp: 'クローズ', en: 'CLOSE' },
  { angle: 90, jp: 'ビーム', en: 'BEAM' },
  { angle: 140, jp: 'ブロード', en: 'BROAD' },
]

export function CourseBoard({
  angle,
  windSpeed,
  apparentWindAngle,
  apparentWindSpeed,
  boomAngle,
  mainTrimLabel,
  locked = false,
  onToggleComparison,
  onCourseChange,
  onWindChange,
}: CourseBoardProps) {
  return (
    <section className="course-board" aria-labelledby="course-title">
      <div className="section-heading">
        <span className="section-index">A</span>
        <div>
          <p>WIND &amp; COURSE</p>
          <h2 id="course-title">{locked ? '今回の風' : '風を変える'}</h2>
        </div>
      </div>

      <div className="wind-dial" aria-hidden="true">
        <svg viewBox="0 0 180 180" role="img" aria-label={`真風角 ${angle}度`}>
          <circle cx="90" cy="90" r="66" className="dial-ring" />
          <path d="M90 18V32M24 90H38M142 90H156" className="dial-tick" />
          <path d="M90 42L84 56H96Z" className="boat-nose" />
          <path d="M84 56L78 126H102L96 56Z" className="boat-mini" />
          <g transform={`rotate(${-angle} 90 90)`}>
            <path d="M90 154V64" className="wind-arrow" />
            <path d="M78 78L90 62L102 78" className="wind-arrow" />
          </g>
          <text x="90" y="102" textAnchor="middle" className="dial-value">
            {angle}°
          </text>
        </svg>
        <div>
          <span>TRUE WIND ANGLE</span>
          <strong>{courseName(angle)}</strong>
        </div>
      </div>

      <div className="course-presets">
        {COURSES.map((course) => (
          <button
            key={course.angle}
            type="button"
            className={angle === course.angle ? 'is-active' : ''}
            aria-pressed={angle === course.angle}
            disabled={locked}
            onClick={() => onCourseChange(course.angle)}
          >
            <span>{course.angle}°</span>
            <strong>{course.jp}</strong>
            <small>{course.en}</small>
          </button>
        ))}
      </div>

      <label className="field-range" htmlFor="wind-angle">
        <span>
          <strong>真風角</strong>
          <output>{angle}°</output>
        </span>
        <input
          id="wind-angle"
          type="range"
          min={WIND_ANGLE.min}
          max={WIND_ANGLE.max}
          value={angle}
          aria-valuetext={`船首から ${angle} 度`}
          disabled={locked}
          onInput={(event) => onCourseChange(Number(event.currentTarget.value))}
        />
        <small><span>上る（風上）</span><span>ベア（風下）</span></small>
      </label>

      <label className="field-range" htmlFor="wind-speed">
        <span>
          <strong>風速</strong>
          <output>{windSpeed} kt</output>
        </span>
        <input
          id="wind-speed"
          type="range"
          min={WIND_SPEED.min}
          max={WIND_SPEED.max}
          step="1"
          value={windSpeed}
          aria-valuetext={`${windSpeed} ノット`}
          disabled={locked}
          onInput={(event) => onWindChange(Number(event.currentTarget.value))}
        />
        <small><span>弱い</span><span>強い</span></small>
      </label>

      {onToggleComparison ? (
        <button type="button" className="course-rule wind-lock" aria-pressed={locked} onClick={onToggleComparison}>
          {locked ? '固定を解除する' : '風を固定して一本だけ試す'}
        </button>
      ) : (
        <p className="course-rule">課題中は条件を固定。予想後に操作します。</p>
      )}

      <div className="auto-trim-readout" aria-label="見かけ風からメインセール角までの自動計算">
        <span>
          <small>真風 / TWA</small>
          <strong>{angle.toFixed(0)}° <i>{windSpeed.toFixed(0)} kt</i></strong>
        </span>
        <b aria-hidden="true">→</b>
        <span>
          <small>見かけ風 / AWA</small>
          <strong>{apparentWindAngle.toFixed(1)}° <i>{apparentWindSpeed.toFixed(1)} kt</i></strong>
        </span>
        <b aria-hidden="true">→</b>
        <span className="is-boom">
          <small>ブーム / 中心線から</small>
          <strong>{boomAngle.toFixed(1)}°</strong>
        </span>
        <p>{mainTrimLabel}</p>
      </div>
    </section>
  )
}
