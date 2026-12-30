import { useEffect, useRef } from 'react'
import { CONTROL_LABELS } from '../domain/trimModel'
import type { LearningProgress } from '../domain/progress'
import type { ControlKey, TrimResult } from '../domain/types'
import { compareShapeChange, LEVEL_LABELS, stripeReadings } from '../domain/shapeComparison'
import { challengeFocus, CHALLENGE_STAGE_LABELS, SHAPE_EVIDENCE_OPTIONS } from '../domain/challenges'
import type { PredictionConfidence, ShapeEvidence, TrimChallenge } from '../domain/challenges'

export type ChallengePhase = 'preview' | 'practice' | 'reflect' | 'complete'

type ChallengeDeckProps = {
  challenges: TrimChallenge[]
  active: TrimChallenge
  progress: LearningProgress
  phase: ChallengePhase
  prediction?: ControlKey
  confidence?: PredictionConfidence
  evidenceAnswer?: ShapeEvidence
  moveCount: number
  startResult: TrimResult
  result: TrimResult
  hintLevel: number
  moveFeedback: string
  shareStatus: string
  assisted: boolean
  onSelect: (id: string) => void
  onPredict: (control: ControlKey) => void
  onConfidence: (confidence: PredictionConfidence) => void
  onStart: () => void
  onHint: () => void
  onRetry: () => void
  onEvidence: (evidence: ShapeEvidence) => void
  onFinishReflection: () => void
  onNext: () => void
  onShare: () => void
}

const CONFIDENCE_OPTIONS: Array<{
  key: PredictionConfidence
  label: string
  description: string
}> = [
  { key: 'guess', label: '迷う', description: 'まだ根拠が弱い' },
  { key: 'likely', label: 'たぶん', description: '見る場所は分かる' },
  { key: 'certain', label: '確信', description: '図から説明できる' },
]

function StepRail({
  phase,
  prediction,
}: {
  phase: ChallengePhase
  prediction?: ControlKey
}) {
  const current = phase === 'complete' ? 5 : phase === 'reflect' ? 4 : phase === 'practice' ? 3 : prediction ? 2 : 1
  const labels = ['状況を読む', '一手を予想', '一本ずつ試す', '形で説明', '別条件へ']

  return (
    <ol className="challenge-steps" aria-label={`学習段階 ${current} / 5`}>
      {labels.map((label, index) => (
        <li className={index + 1 <= current ? 'is-reached' : ''} aria-current={index + 1 === current ? 'step' : undefined} key={label}>
          <span>{index + 1}</span>
          <small>{label}</small>
        </li>
      ))}
    </ol>
  )
}

export function ChallengeDeck({
  challenges,
  active,
  progress,
  phase,
  prediction,
  confidence,
  evidenceAnswer,
  moveCount,
  startResult,
  result,
  hintLevel,
  moveFeedback,
  shareStatus,
  assisted,
  onSelect,
  onPredict,
  onConfidence,
  onStart,
  onHint,
  onRetry,
  onEvidence,
  onFinishReflection,
  onNext,
  onShare,
}: ChallengeDeckProps) {
  const activeButtonRef = useRef<HTMLButtonElement>(null)
  const completedCount = challenges.filter((challenge) => progress.records[challenge.id]?.completed).length
  const selectedOption = active.prediction.options.find((option) => option.control === prediction)
  const predictionCorrect = prediction === active.prediction.correctControl
  const selectedEvidence = SHAPE_EVIDENCE_OPTIONS.find((option) => option.key === evidenceAnswer)
  const evidenceCorrect = evidenceAnswer === active.evidence.correct
  const activeRecord = progress.records[active.id]
  const focus = challengeFocus(active)
  const changes = stripeReadings(compareShapeChange(startResult, result, focus), 'previous')
  const currentEfficiency = result.metrics.efficiency

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [active.id])

  return (
    <section className="challenge-deck" data-phase={phase} aria-labelledby="challenge-title">
      <div className="challenge-index">
        <div className="challenge-index-head">
          <div>
            <span>問題場面</span>
            <strong>{completedCount} / {challenges.length} 完了</strong>
          </div>
          <div
            className="challenge-progress"
            role="progressbar"
            aria-label="全チャレンジ進捗"
            aria-valuemin={0}
            aria-valuemax={challenges.length}
            aria-valuenow={completedCount}
            aria-valuetext={`${completedCount} / ${challenges.length} 完了`}
          >
            <span style={{ width: `${(completedCount / challenges.length) * 100}%` }} />
          </div>
        </div>

        <select className="quick-challenge" aria-label="問題場面を選ぶ" value={active.id} onChange={event => onSelect(event.target.value)}>
          {challenges.map(challenge => (
            <option key={challenge.id} value={challenge.id}>
              {challenge.order}. {challenge.title}（{challenge.boat}）{progress.records[challenge.id]?.completed ? ' 済' : ''}
            </option>
          ))}
        </select>
        <ol className="challenge-list">
          {challenges.map((challenge) => {
            const record = progress.records[challenge.id]
            return (
              <li key={challenge.id}>
                <button
                  ref={challenge.id === active.id ? activeButtonRef : undefined}
                  type="button"
                  className={challenge.id === active.id ? 'is-active' : ''}
                  aria-current={challenge.id === active.id ? 'step' : undefined}
                  onClick={() => { if (challenge.id !== active.id) onSelect(challenge.id) }}
                >
                  <span>{String(challenge.order).padStart(2, '0')}</span>
                  <span><strong>{challenge.title}</strong><small>{CHALLENGE_STAGE_LABELS[challenge.stage]} · {challenge.boat} / {challenge.band}</small></span>
                  <i aria-label={record?.completed ? '完了' : '未完了'}>{record?.completed ? '済' : '—'}</i>
                </button>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="challenge-sheet">
        <header className="challenge-sheet-head">
          <div>
            <span className="challenge-number">DRILL {String(active.order).padStart(2, '0')} · {CHALLENGE_STAGE_LABELS[active.stage]} · {active.boat}</span>
            <h2 id="challenge-title" tabIndex={-1}>{active.title}</h2>
            <p>{active.question}</p>
          </div>
          <button type="button" className="share-button" onClick={onShare}>
            条件を共有
            <span aria-hidden="true">↗</span>
          </button>
        </header>

        <StepRail phase={phase} prediction={prediction} />

        <div className="challenge-criteria">
          <div><span>目標</span><p>{active.objective}</p></div>
          <div><span>達成条件 · {phase === 'preview' ? '残りの調整をゼロに' : `残りの調整 ${result.actions.length} 本`}</span><p>{active.successCriterion}</p></div>
        </div>

        {phase === 'preview' ? (
          <div className="prediction-block">
            <fieldset>
              <legend>{active.prediction.prompt}</legend>
              <div className="prediction-options">
                {active.prediction.options.map((option) => (
                  <button
                    type="button"
                    className={prediction === option.control ? 'is-selected' : ''}
                    aria-pressed={prediction === option.control}
                    onClick={() => onPredict(option.control)}
                    key={option.control}
                  >
                    <span>{CONTROL_LABELS[option.control]}</span>
                    <strong>{option.label}</strong>
                  </button>
                ))}
              </div>
            </fieldset>

            {prediction ? (
              <fieldset className="confidence-check">
                <legend>その予想に、どのくらい自信がある？</legend>
                <div className="confidence-options">
                  {CONFIDENCE_OPTIONS.map((option) => (
                    <button
                      type="button"
                      className={confidence === option.key ? 'is-selected' : ''}
                      aria-pressed={confidence === option.key}
                      onClick={() => onConfidence(option.key)}
                      key={option.key}
                    >
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {selectedOption && confidence ? (
              <div className={predictionCorrect ? 'prediction-response is-correct' : 'prediction-response is-misconception'} role="status">
                <strong>{predictionCorrect ? '予想の筋が通っています' : 'ここを見分けよう'}</strong>
                <p>{selectedOption.feedback}</p>
              </div>
            ) : !prediction ? (
              <p className="prediction-wait">最初に動かす一本を選びましょう。</p>
            ) : <p className="prediction-wait">正解を見る前に、いまの確信度を選びます。</p>}

            <button type="button" className="challenge-start" disabled={!prediction || !confidence} onClick={onStart}>
              この条件で実験を始める
              <span aria-hidden="true">→</span>
            </button>
          </div>
        ) : null}

        {phase === 'practice' ? (
          <div className="practice-status" aria-live="polite">
            <div className="practice-readout">
              <div><span>開始</span><strong>{startResult.metrics.efficiency.toFixed(1)}%</strong></div>
              <div><span>適合度</span><strong>{currentEfficiency.toFixed(1)}%</strong></div>
              <div><span>操作</span><strong>{moveCount}<small> 回 / 目安 {active.moveBudget}</small></strong></div>
            </div>
            <p className="move-feedback">{moveFeedback || '下のコントロールを一本だけ動かし、三面図と艇速の変化を見ます。'}</p>
            <a className="controls-link" href="#trim-controls">トリム操作へ ↓</a>
            <div className="hint-line">
              {hintLevel > 0 ? (
                <p><span>HINT {hintLevel}</span>{active.hints[hintLevel - 1]}</p>
              ) : (
                <p>迷ったら、観察ヒントで見る場所を確認できます。</p>
              )}
              <button type="button" onClick={onRetry}>やり直す</button>
              <button type="button" onClick={onHint} disabled={hintLevel >= active.hints.length}>
                {hintLevel === 0 ? '観察ヒント' : hintLevel < active.hints.length ? 'もう一段ヒント' : 'ヒント表示済み'}
              </button>
            </div>
          </div>
        ) : null}

        {phase === 'reflect' ? (
          <div className="reflection-block" aria-live="polite">
            <div className="reflection-head">
              <span>形で説明</span>
              <h3>基準範囲に戻った根拠は？</h3>
              <p>課題開始 → 現在（{moveCount}回） · {focus.sail === 'main' ? 'メイン' : 'ジブ'} {LEVEL_LABELS[focus.level]}</p>
              <div className="evidence-delta">
                <span>深さ <strong>{changes.depth.value}</strong></span>
                <span>最大位置 <strong>{changes.position.value}</strong></span>
                <span>ねじれ <strong>{changes.twist.value}{focus.level === 'lower' && '（基点）'}</strong></span>
              </div>
            </div>
            <fieldset>
              <legend>今回、直ったと判断する主な形の変化は？</legend>
              <div className="evidence-options">
                {SHAPE_EVIDENCE_OPTIONS.map((option) => (
                  <button
                    type="button"
                    className={evidenceAnswer === option.key ? 'is-selected' : ''}
                    aria-pressed={evidenceAnswer === option.key}
                    onClick={() => onEvidence(option.key)}
                    key={option.key}
                  >
                    <strong>{option.label}</strong>
                    <small>{option.description}</small>
                  </button>
                ))}
              </div>
            </fieldset>
            {selectedEvidence ? (
              <div className={evidenceCorrect ? 'evidence-response is-correct' : 'evidence-response is-misconception'} role="status">
                <strong>{evidenceCorrect ? '形を根拠にできました' : '成功条件と図を結び直そう'}</strong>
                <p>{evidenceCorrect ? active.evidence.statement : `「${selectedEvidence.label}」以外にも注目して、達成条件と課題開始からの差を確かめます。`}</p>
              </div>
            ) : (
              <p className="prediction-wait">数字だけではなく、どの形が動いたかを選びます。</p>
            )}
            <button type="button" className="challenge-start" disabled={!evidenceCorrect} onClick={onFinishReflection}>
              根拠を確定して完了
              <span aria-hidden="true">→</span>
            </button>
          </div>
        ) : null}

        {phase === 'complete' ? (
          <div className="challenge-complete" role="status">
            <div className="completion-stamp"><span>適合度</span><strong>{currentEfficiency.toFixed(1)}%</strong></div>
            <div>
              <span>次の条件へ</span>
              <h3>基準範囲へ戻せました</h3>
              <p>
                {moveCount}回の操作で完了{assisted ? '（ヒント使用）' : ''}。
                根拠は「{active.evidence.statement}」次は条件を変えて判断を使い直します。
              </p>
              {activeRecord?.bestMoves ? <small>この端末の最少操作：{activeRecord.bestMoves}回</small> : null}
            </div>
            <div className="completion-actions">
              <button type="button" onClick={onRetry}>もう一度</button>
              <button type="button" className="next-challenge" onClick={onNext}>次の条件へ <span aria-hidden="true">→</span></button>
            </div>
          </div>
        ) : null}

        {shareStatus ? <div className="share-status" role="status">
          {shareStatus.startsWith('共有URL: ') ? (
            <label>URLを選んでコピーしてください
              <textarea readOnly rows={3} style={{ width: '100%' }} value={shareStatus.slice('共有URL: '.length)}
                onFocus={event => event.currentTarget.select()} />
            </label>
          ) : shareStatus}
        </div> : null}
      </div>
    </section>
  )
}
