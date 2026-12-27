import { BOATS } from '../data/boats'
import type { BoatClass } from '../domain/types'

type MastheadProps = {
  boat: BoatClass
  lesson: string
  lessonTitle: string
  locked?: boolean
  onBoatChange: (boat: BoatClass) => void
}

export function Masthead({ boat, lesson, lessonTitle, locked = false, onBoatChange }: MastheadProps) {
  return (
    <header className="masthead">
      <a className="dit-lab" href="https://dit-lab.jp/" target="_blank" rel="noopener noreferrer" aria-label="DIT-Lab（新しいタブで開く）">
        <img src={`${import.meta.env.BASE_URL}dit-lab.png`} alt="" />
      </a>
      <a className="brand" href="#top">
        <span>
          <strong>TRIM NOTE</strong>
          <small>420・470 セールトリム練習</small>
        </span>
      </a>

      <div className="masthead-center">
        <span className="eyebrow">{lesson}</span>
        <span>{lessonTitle}</span>
      </div>

      <div className="boat-switch" aria-label="艇種を選ぶ">
        {(Object.keys(BOATS) as BoatClass[]).map((id) => (
          <button
            type="button"
            className={boat === id ? 'is-active' : ''}
            aria-pressed={boat === id}
            disabled={locked}
            onClick={() => onBoatChange(id)}
            key={id}
          >
            <span>{id}</span>
            <small>{id === '420' ? 'YOUTH' : 'PERFORMANCE'}</small>
          </button>
        ))}
      </div>
    </header>
  )
}
