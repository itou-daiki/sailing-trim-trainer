import type { ReactNode } from 'react'
import { BOATS } from '../data/boats'
import type { BoatClass } from '../domain/types'

type MastheadProps = {
  boat: BoatClass
  children: ReactNode
  locked?: boolean
  onBoatChange: (boat: BoatClass) => void
}

export function Masthead({ boat, children, locked = false, onBoatChange }: MastheadProps) {
  return (
    <header className="masthead">
      <div className="app-identity">
        <a data-dit-logo="" href="https://dit-lab.jp/">
          <img src={`${import.meta.env.BASE_URL}dit-lab.svg`} alt="Dit-Lab." />
        </a>
        <div>
          <a className="brand" href="#top" aria-label="TRIM NOTE 420・470 セールトリム練習">
            <strong>TRIM NOTE</strong>
          </a>
          <a data-dit-credit="header" href="https://dit-lab.jp/profile/">Created by Dit-Lab,(Daiki ITO)</a>
        </div>
      </div>

      {children}

      <div className="boat-switch" role="group" aria-label="艇種を選ぶ">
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
          </button>
        ))}
      </div>
      <button type="button" data-dit-theme-toggle="" aria-label="ダークモード" aria-pressed="false" />
    </header>
  )
}
