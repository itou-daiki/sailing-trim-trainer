import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

describe('workspace tabs', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('offers a way back to the received RIG NOTE settings in the original URL format', () => {
    vi.stubGlobal('window', { location: {
      search: '?mode=lab&boat=420&twa=45&tws=9&vang=50&cunningham=20&outhaul=70&chock=50&jibHeight=50',
    } })
    const markup = renderToStaticMarkup(createElement(App))
    expect(markup).toContain('共有時の設定に戻す')
    expect(markup).toContain('420・真風 45° / 9 kt')
    expect(markup).toContain('くさび 10 mm')
    expect(markup).toContain('7.5 mm')
    expect(markup).toContain('風を固定して一本だけ試す')
  })

  it('starts in the free-practice tab without stacking problem scenes below it', () => {
    const markup = renderToStaticMarkup(createElement(App))

    expect(markup).toContain('role="tablist"')
    expect(markup).toContain('role="tab"')
    expect(markup).toContain('id="free-practice-tab" role="tab" aria-controls="free-practice-panel" aria-selected="true"')
    expect(markup).toContain('id="problem-scenes-tab" role="tab" aria-controls="problem-scenes-panel" aria-selected="false"')
    expect(markup).not.toContain('問題場面を選ぶ')
    expect(markup).toMatch(/<button[^>]+disabled=""[^>]*>操作を戻す<\/button>/)
  })
})
