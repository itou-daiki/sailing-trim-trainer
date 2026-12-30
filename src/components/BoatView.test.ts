import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { calculateTrim, targetControls } from '../domain/trimModel'
import type { ControlMove, ShapeFocus } from '../domain/shapeComparison'
import { BoatView } from './BoatView'

function renderBoatView(move?: ControlMove, focus?: ShapeFocus, reference: 'previous' | 'target' = move ? 'previous' : 'target', aft: 'boat' | 'shape' = 'boat') {
  const baseline = targetControls('420', 90, 12)
  const control = move?.control ?? 'vang'
  const beforeControls = { ...baseline, [control]: move?.from ?? 20 }
  const afterControls = { ...baseline, [control]: move?.to ?? 80 }
  const before = calculateTrim('420', 90, 12, beforeControls)
  const after = calculateTrim('420', 90, 12, afterControls)

  return renderToStaticMarkup(createElement(BoatView, {
    view: { aft, threeViews: true },
    onViewChange: () => undefined,
    boat: '420',
    angle: 90,
    windSpeed: 12,
    controls: afterControls,
    result: after,
    previousResult: before,
    courseNotice: '一本動かすと比較できます。',
    active: focus ?? { sail: 'main', level: 'middle' },
    automatic: !focus,
    onFocusChange: () => undefined,
    comparisonMode: reference,
    lastMove: move,
    shareStatus: '',
    onComparisonModeChange: () => undefined,
    onShareShape: () => undefined,
  }))
}

describe('teaching-oriented before and after comparison', () => {
  it('connects the selected jib stripe to the live profile and readings', () => {
    const markup = renderBoatView(
      { control: 'jibHeight', from: 20, to: 80 },
      { sail: 'jib', level: 'middle' },
      'previous',
      'shape',
    )
    const aftPanel = markup.slice(markup.indexOf('geometry-panel-aft'))
    expect(aftPanel).toContain('geometry-current geometry-jib is-active-sail')
    expect(aftPanel).not.toContain('geometry-current geometry-main')
    expect(markup).toContain('後方・横幅3倍のジブ、中部 50%を選択中')
    expect(markup.includes('aria-label="ジブ 中部 50%の断面"')).toBe(true)
    expect(markup).toContain('aria-label="ジブ 中部 50%の操作前と現在"')
    expect(markup).toContain('aria-label="中部 50%を選択" aria-pressed="true"')
    expect(markup).toContain('ジブの操作前との差')
  })

  it('shows the lower reference point and never implies it twisted', () => {
    const markup = renderBoatView(undefined, { sail: 'main', level: 'lower' })
    expect(markup.includes('aria-label="メイン 下部 25%の基準形と現在"')).toBe(true)
    expect(markup).toContain('0°')
    expect(markup).toContain('基点')
  })

  it('uses the selected target for all three heights even after a move', () => {
    const move = { control: 'vang', from: 20, to: 80 } as const
    const focus = { sail: 'main', level: 'upper' } as const
    const target = renderBoatView(move, focus, 'target')
    expect(target).toContain('メインの基準形との差')
    expect(target).toContain('現在 − 基準形')
    expect(target).not.toContain('閉じた')
    expect(target.match(/class="stripe-reference is-target"/g)).toHaveLength(3)
    expect(target.includes('モデルによる断面')).toBe(true)
    expect(target).not.toContain('CHANGE TRACE / 操作前後')
  })

  it('puts the fixed pre-trim section beside the live post-trim section', () => {
    const markup = renderBoatView(
      { control: 'vang', from: 20, to: 80 },
      { sail: 'main', level: 'upper' },
    )

    expect(markup).toContain('メインの操作前との差')
    expect(markup).toContain('バングを引く')
    expect(markup).toContain('現在 − 操作前')
    expect(markup.match(/class="stripe-reference is-previous"/g)).toHaveLength(3)
    expect(markup).toContain('下部 25%')
    expect(markup).toContain('中部 50%')
    expect(markup).toContain('閉じた')

    expect(markup).toContain('CHANGE TRACE / 操作前後')
    expect(markup).toContain('BEFORE / 操作前')
    expect(markup).toContain('AFTER / 操作後')
    expect(markup).toContain('バングで、メイン・上部 75%はどう変わった？')
    expect(markup).toContain('左は操作開始時のまま固定')
    expect(markup).toContain('バング 20')
    expect(markup).toContain('バング 80')
    expect(markup).toContain('ツイストの変化')
    expect(markup).toContain('ラフからリーチ／後傾・ベンド')
    expect(markup).toContain('PLAN / 上からの現在のマスト')
    expect(markup).toContain('SIDE / 斜め横の現在のマスト')
    expect(markup).toContain('実寸最大たわみ')
    expect(markup).toContain('geometry-mast-bend-measurement')
    expect(markup).toContain('実寸マスト · 点線は上下ブラックバンドを結ぶ直線基準')
    expect(markup).toContain('上下ブラックバンドを結ぶ直線基準と、帆走中の立体マストを実寸で比較')
    expect(markup).not.toContain('is-bend-emphasized')
    expect(markup).not.toContain('ベンド強調')
    expect(markup).not.toContain('BEND ×4')
    expect(markup).not.toContain('geometry-side-bend-lens')
    expect(markup).not.toContain('BEND LENS · ×20')
    expect(markup).toContain('風圧反力 → ベンド')
    expect(markup).toContain('ベンド → セール形状')
    expect(markup).toContain('STERN / 真後ろのマストベンド')
    expect(markup).toContain('前後方向は奥行きに重なる')
    expect(markup).toContain('geometry-mast-depth-readings')
    expect(markup).toContain('TOP · 奥')
    expect(markup).toContain('MID · 奥')
    expect(markup).toContain('LOW · 奥')
    expect(markup).toContain('PLAN / 上からを拡大する')
    expect(markup).toContain('SIDE / 斜め横を拡大する')
    expect(markup).toContain('STERN / 真後ろを拡大する')
    expect(markup).toContain('<span>マスト</span>')
    expect(markup).toContain('直線基準からの最大たわみ')
    expect(markup).toContain('横変位 ×20')
    expect(markup).toContain('マストの曲がり')
    expect(markup).toContain('BEND ×20')
  })

  it('shows the measured target comparison before the first control move', () => {
    const markup = renderBoatView()

    expect(markup.includes('モデルによる断面')).toBe(true)
    expect(markup.includes('MEASURED SECTION')).toBe(false)
    expect(markup).toContain('一本動かすと比較できます。')
    expect(markup).not.toContain('CHANGE TRACE / 操作前後')
  })
})
