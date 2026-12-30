import { useState, type ReactNode } from 'react'
import { courseName, WIND_ANGLE, WIND_SPEED } from '../domain/course'

type CourseBoardProps = {
  angle: number
  windSpeed: number
  apparentWindAngle: number
  apparentWindSpeed: number
  boomAngle: number
  mainTrimLabel: string
  mobileAction: ReactNode
  locked?: boolean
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
  mobileAction,
  locked = false,
  onCourseChange,
  onWindChange,
}: CourseBoardProps) {
  const [expanded, setExpanded] = useState(false)
  return (
    <section className="wind-station" aria-label="風とコース">
      <button className="wind-summary" type="button" aria-expanded={expanded} aria-controls="wind-fields"
        onClick={() => setExpanded(!expanded)}>
        <strong>真風 {angle}° / {windSpeed} kt</strong>
        <span className="visually-hidden">{locked ? '固定中' : expanded ? '閉じる' : '風を変える'}</span>
      </button>
      <div className="mobile-wind-action">{mobileAction}</div>
      <div id="wind-fields" className={expanded ? 'wind-fields is-open' : 'wind-fields'}>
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
      </div>
      <div className="wind-instruments">
        <span>見かけ風 <b>{apparentWindAngle.toFixed(1)}°</b> <b>{apparentWindSpeed.toFixed(1)} kt</b></span>
        <span>ブーム角 <b>{boomAngle.toFixed(1)}°</b></span>
        <small>{mainTrimLabel.startsWith(courseName(angle)) ? mainTrimLabel : `${courseName(angle)} · ${mainTrimLabel}`}</small>
      </div>
    </section>
  )
}
