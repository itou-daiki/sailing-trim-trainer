import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import entry from '../index.html?raw'
import App from './App'

describe('shared header and footer', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sets the theme synchronously before the first stylesheet on subpath deployments', () => {
    const head = entry.split('</head>')[0]
    const script = '<script src="/dit-theme.js"></script>'
    expect(head.match(/dit-theme\.js/g)).toHaveLength(1)
    expect(head).toContain(script)
    expect(head).toContain('href="/dit-chrome.css"')
    expect(head.indexOf(script)).toBeLessThan(head.indexOf('rel="stylesheet"'))
  })

  it.each(['', '?challenge=chock-shape-420'])('keeps the shared controls unique across modes (%s)', search => {
    vi.stubGlobal('window', { location: { search } })
    const markup = renderToStaticMarkup(createElement(App))
    const header = markup.match(/<header class="masthead">[\s\S]*?<\/header>/)?.[0] ?? ''
    const footer = markup.match(/<footer>[\s\S]*?<\/footer>/)?.[0] ?? ''
    expect(markup.match(/data-dit-logo/g)).toHaveLength(1)
    expect(header).toMatch(/<a [^>]*data-dit-logo[^>]*href="https:\/\/dit-lab.jp\/"[^>]*><img [^>]*dit-lab.svg" alt="Dit-Lab\."/)
    expect(markup.match(/data-dit-theme-toggle/g)).toHaveLength(1)
    expect(header).toMatch(/<button type="button" data-dit-theme-toggle="" aria-label="ダークモード" aria-pressed="false"/)
    expect(markup.match(/Created by Dit-Lab,\(Daiki ITO\)/g)).toHaveLength(2)
    for (const [place, region] of Object.entries({ header, footer })) {
      expect(region).toContain(`data-dit-credit="${place}" href="https://dit-lab.jp/profile/">Created by Dit-Lab,(Daiki ITO)</a>`)
    }
  })
})

describe('workspace tabs', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('opens the shared jib section against the model without fabricating a previous move', () => {
    vi.stubGlobal('window', { location: {
      search: '?mode=lab&boat=470&twa=45&tws=10&vang=50&cunningham=20&outhaul=70&forePuller=0&aftPuller=35&jibLeadForeAft=50&section=jib-upper',
    } })
    const markup = renderToStaticMarkup(createElement(App))
    expect(markup.includes('aria-label="ジブ 上部 75%の基準形と現在"')).toBe(true)
    expect(markup.includes('モデル値')).toBe(true)
    expect(markup.includes('RIG NOTE から')).toBe(false)
    expect(markup).toMatch(/<button[^>]+disabled=""[^>]*>操作前<\/button>/)
  })

  it('shows the correction when a legacy link requests both 470 pullers', () => {
    vi.stubGlobal('window', { location: {
      search: '?mode=lab&boat=470&twa=45&tws=4&vang=50&cunningham=20&outhaul=70&forePuller=65&aftPuller=60&jibLeadForeAft=50',
    } })
    const markup = renderToStaticMarkup(createElement(App))
    expect(markup).toContain('フォアプラー 0 ／ アフタープラー 60')
    expect(markup).toContain('フォアプラー 65 → 0')
  })

  it('does not label arbitrary shared trim as RIG NOTE rigging', () => {
    vi.stubGlobal('window', { location: {
      search: '?mode=lab&boat=420&twa=90&tws=4&vang=100&cunningham=20&outhaul=70&chock=25&jibHeight=0',
    } })
    const markup = renderToStaticMarkup(createElement(App))
    expect(markup).toContain('チョック 25')
    expect(markup).not.toContain('RIG NOTE 換算')
  })

  it('offers a way back to the received RIG NOTE settings in the original URL format', () => {
    vi.stubGlobal('window', { location: {
      search: '?mode=lab&boat=420&twa=45&tws=9&vang=50&cunningham=20&outhaul=70&chock=50&jibHeight=50',
    } })
    const markup = renderToStaticMarkup(createElement(App))
    expect(markup).toContain('共有時の設定に戻す')
    expect(markup).toContain('420・真風 45° / 9 kt')
    expect(markup).toContain('くさび 10 mm')
    expect(markup).toContain('メイン・下部 25%の断面')
    expect(markup).toContain('7.5 mm')
    expect(markup).toContain('風を固定して一本だけ試す')
    expect(markup.includes('風を固定して比較')).toBe(true)
  })

  it('opens a shared 470 on the puller stripe without suggesting a move has already happened', () => {
    vi.stubGlobal('window', { location: {
      search: '?mode=lab&boat=470&twa=45&tws=15&vang=50&cunningham=20&outhaul=70&forePuller=35&aftPuller=0&jibLeadForeAft=50',
    } })
    const markup = renderToStaticMarkup(createElement(App))
    const stripes = markup.slice(markup.indexOf('id="stripe-comparison"'), markup.indexOf('class="shape-check-rail"'))
    expect(stripes).toContain('470・真風 45° / 15 kt')
    expect(stripes).toContain('基準形との差')
    expect(stripes).toContain('後ろ寄り')
    expect(stripes).not.toMatch(/なった|移動|閉じた|開いた/)
    expect(markup).toContain('メイン・中部 50%の断面')
    expect(markup).toMatch(/<button[^>]+disabled=""[^>]*>操作前<\/button>/)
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
