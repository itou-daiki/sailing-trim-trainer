import type { CSSProperties } from 'react'
import { BOATS } from '../data/boats'
import { controlRestriction, type ComparisonLock } from '../domain/shapeComparison'
import { CONTROL_LABELS, outhaulEaseMillimeters } from '../domain/trimModel'
import type { BoatClass, ControlKey, TrimAction, TrimControls } from '../domain/types'

type ControlPanelProps = {
  boat: BoatClass
  controls: TrimControls
  targets: TrimControls
  actions: TrimAction[]
  priorityOrder: ControlKey[]
  lastControl?: ControlKey
  locked?: boolean
  comparisonLock?: ComparisonLock
  revealGuidance?: boolean
  onControlChangeStart: (control: ControlKey) => void
  onControlChangeEnd: (control: ControlKey) => void
  onControlChange: (control: ControlKey, value: number) => void
}

type SliderMeta = {
  key: ControlKey
  left: string
  right: string
  short: string
}

const SHAPE: SliderMeta[] = [
  { key: 'vang', left: '出す', right: '引く', short: '上部ツイスト' },
  { key: 'cunningham', left: '出す', right: '引く', short: 'ドラフト位置' },
  { key: 'outhaul', left: '25 mm出す', right: 'ブラックバンド', short: '下部の深さ／バンドから' },
]

function formatControlValue(key: ControlKey, value: number) {
  if (key !== 'outhaul') return String(value)
  return `${outhaulEaseMillimeters(value)} mm`
}

const ADVANCED: Record<BoatClass, SliderMeta[]> = {
  '420': [
    { key: 'chock', left: '薄い', right: '厚い', short: 'くさびで下部の曲がりを抑える' },
    { key: 'jibHeight', left: '低い', right: '高い', short: 'ジブのリード角' },
  ],
  '470': [
    { key: 'forePuller', left: '解除', right: '前へ', short: 'ロワーマストを前へ' },
    { key: 'aftPuller', left: '解除', right: '後ろへ', short: 'ロワーマストを後ろへ' },
    { key: 'jibLeadForeAft', left: '後ろ', right: '前へ', short: 'ジブのツイスト' },
  ],
}

const OBSERVATION: Partial<Record<ControlKey, string>> = {
  vang: '上部の開きとリーチリボンの流れを見比べる。',
  cunningham: 'ラフの横ジワとストライプの最も深い位置を一緒に見る。',
  outhaul: 'ブラックバンドからの距離と下部のふくらみを比べる。',
  chock: 'マスト下部の曲がりとメイン下部のふくらみを見る。',
  forePuller: 'マストの前への曲がりとメイン中部の深さを見る。',
  aftPuller: 'マスト下部の曲がりとメイン中部の深さを見る。',
  jibHeight: 'ジブの上部と下部の開き、テルテールの動きを見る。',
  jibLeadForeAft: 'ジブの上部と下部の開き、テルテールの動きを見る。',
}

function ControlSlider({
  meta,
  value,
  target,
  action,
  rank,
  locked,
  restriction,
  comparisonLock,
  revealGuidance,
  onChangeStart,
  onChangeEnd,
  onChange,
}: {
  meta: SliderMeta
  value: number
  target: number
  action?: TrimAction
  rank?: number
  locked: boolean
  restriction?: string
  comparisonLock: ComparisonLock
  revealGuidance: boolean
  onChangeStart: () => void
  onChangeEnd: () => void
  onChange: (value: number) => void
}) {
  const rangeStyle = {
    '--range-value': `${value}%`,
    '--range-target': `${target}%`,
  } as CSSProperties

  return (
    <label className={action && rank === 1 && revealGuidance && comparisonLock === 'free' ? 'control-slider is-highlighted' : 'control-slider'}>
      {restriction ? (
        <span className="control-priority is-restricted">{restriction}</span>
      ) : comparisonLock !== 'free' ? (
        <span className="control-priority">
          {comparisonLock === 'waiting' ? '選択できます' : 'この一本を比較中'}
        </span>
      ) : revealGuidance ? (
        <span className={`control-priority${action ? '' : rank ? ' is-complete' : ' is-idle'}`}>
          <strong>{action ? `優先 ${rank}` : rank ? `完了 ${rank}` : '待機'}</strong>
          <span>{action
            ? <>{action.direction}{action.gain > 0.05 && <small>予測 +{action.gain.toFixed(1)} pt</small>}</>
            : rank ? '基準範囲に入りました' : 'いまは調整不要'}</span>
        </span>
      ) : null}
      <span className="control-title">
        <strong>{CONTROL_LABELS[meta.key]}</strong>
        <small>{meta.short}</small>
        <output>{formatControlValue(meta.key, value)}</output>
      </span>
      <span className="range-wrap" style={rangeStyle}>
        <input
          type="range"
          min="0"
          max="100"
          value={value}
          disabled={locked || Boolean(restriction)}
          aria-label={CONTROL_LABELS[meta.key]}
          aria-valuetext={meta.key === 'outhaul'
            ? `ブラックバンドから${formatControlValue(meta.key, value)}出す`
            : meta.key === 'chock' ? `くさびの目盛り ${value}` : undefined}
          onKeyDown={event => {
            if (!event.repeat && /^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(event.key)) {
              onChangeStart()
            }
          }}
          onPointerDown={onChangeStart}
          onPointerUp={onChangeEnd}
          onPointerCancel={onChangeEnd}
          onLostPointerCapture={onChangeEnd}
          onKeyUp={onChangeEnd}
          onBlur={onChangeEnd}
          onInput={(event) => onChange(Number(event.currentTarget.value))}
        />
        {revealGuidance ? <i className="target-notch" aria-hidden="true" /> : null}
      </span>
      <small className="range-ends"><span>{meta.left}</span><span>{meta.right}</span></small>
    </label>
  )
}

function ControlGroup({
  name,
  note,
  sliders,
  controls,
  targets,
  actions,
  priorityOrder,
  locked,
  comparisonLock,
  revealGuidance,
  onControlChangeStart,
  onControlChangeEnd,
  onControlChange,
}: {
  name: string
  note: string
  sliders: SliderMeta[]
  controls: TrimControls
  targets: TrimControls
  actions: TrimAction[]
  priorityOrder: ControlKey[]
  locked: boolean
  comparisonLock: ComparisonLock
  revealGuidance: boolean
  onControlChangeStart: (control: ControlKey) => void
  onControlChangeEnd: (control: ControlKey) => void
  onControlChange: (control: ControlKey, value: number) => void
}) {
  return (
    <fieldset className="control-group">
      <legend><span>{name}</span><small>{note}</small></legend>
      <div className="control-group-grid">
        {sliders.map((meta) => {
          const actionIndex = actions.findIndex((action) => action.control === meta.key)
          const action = actionIndex >= 0 ? actions[actionIndex] : undefined
          const priorityIndex = priorityOrder.indexOf(meta.key)
          const rank = action ? actionIndex + 1 : priorityIndex >= 0 ? priorityIndex + 1 : undefined
          return (
            <ControlSlider
              key={meta.key}
              meta={meta}
              value={controls[meta.key]}
              target={targets[meta.key]}
              action={action}
              rank={rank}
              locked={locked}
              restriction={controlRestriction(comparisonLock, meta.key, controls)}
              comparisonLock={comparisonLock}
              revealGuidance={revealGuidance}
              onChangeStart={() => onControlChangeStart(meta.key)}
              onChangeEnd={() => onControlChangeEnd(meta.key)}
              onChange={(value) => onControlChange(meta.key, value)}
            />
          )
        })}
      </div>
    </fieldset>
  )
}

export function ControlPanel({
  boat,
  controls,
  targets,
  actions,
  priorityOrder,
  lastControl,
  locked = false,
  comparisonLock = 'free',
  revealGuidance = true,
  onControlChangeStart,
  onControlChangeEnd,
  onControlChange,
}: ControlPanelProps) {
  const available = [...SHAPE, ...ADVANCED[boat]]

  return (
    <section className={locked ? 'control-panel is-locked' : 'control-panel'} aria-labelledby="controls-title">
      <div className="control-panel-head">
        <div className="section-heading">
          <span className="section-index">C</span>
          <div>
            <p>TRIM CONTROLS</p>
            <h2 id="controls-title">トリム操作</h2>
          </div>
        </div>
        <div className="target-key">{locked ? '課題の条件を固定中' : <><i />細い印＝基準位置</>}</div>
      </div>

      <p className="automatic-scope">
        シート角は自動。見かけ風とブーム角は推定艇速で変わります。操作値は目盛り（0〜100）、アウトホールはバンドからの距離です。
      </p>
      <ControlGroup
        name={comparisonLock === 'free' ? '調整する順番' : '一本だけ比較'}
        note={locked
          ? '課題の設問を確認してください。'
          : comparisonLock === 'free' ? '優先番号に沿って一本ずつ動かします。'
          : '同じ一本を何度動かしても、最初の形と比べます。'}
        sliders={available}
        controls={controls}
        targets={targets}
        actions={actions}
        priorityOrder={priorityOrder}
        locked={locked}
        comparisonLock={comparisonLock}
        revealGuidance={revealGuidance}
        onControlChangeStart={onControlChangeStart}
        onControlChangeEnd={onControlChangeEnd}
        onControlChange={onControlChange}
      />
      <p className="class-shape-note">{lastControl && OBSERVATION[lastControl]
        ? <><strong>実艇で確認</strong> {OBSERVATION[lastControl]}</>
        : <><strong>{boat}：</strong>{BOATS[boat].note}</>}</p>
    </section>
  )
}
