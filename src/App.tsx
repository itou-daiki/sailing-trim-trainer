import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { BoatView, type ViewSettings } from './components/BoatView'
import { ChallengeDeck } from './components/ChallengeDeck'
import type { ChallengePhase } from './components/ChallengeDeck'
import { CoachPanel } from './components/CoachPanel'
import { ControlPanel } from './components/ControlPanel'
import { CourseBoard } from './components/CourseBoard'
import { Masthead } from './components/Masthead'
import { MetricsRail } from './components/MetricsRail'
import { BOATS } from './data/boats'
import { actionPriority, keepActionPriority } from './domain/actionPriority'
import { challengeFocus, assessAdjustment, buildChallengeSetup, getChallenge, TRIM_CHALLENGES } from './domain/challenges'
import type { PredictionConfidence, ShapeEvidence } from './domain/challenges'
import { courseName } from './domain/course'
import { labSnapshotUrl, matchesRigTemplate, parseLabSnapshot, sameLabSettings, type LabSnapshot } from './domain/labShare'
import { loadProgress, saveProgress, updateRecord } from './domain/progress'
import {
  controlMove, controlRestriction, focusForControl, formatMovePosition, moveSummary, sectionLabel, sectionPrompt,
  type ComparisonLock, type ComparisonMode, type ControlMove, type ShapeFocus,
} from './domain/shapeComparison'
import {
  calculateTrim,
  CONTROL_LABELS,
  guidanceForActions,
  targetControls,
} from './domain/trimModel'
import type { BoatClass, ControlKey, TrimControls, TrimResult } from './domain/types'

function browserStorage() {
  if (typeof window === 'undefined') return undefined
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function requestedChallengeFromUrl() {
  if (typeof window === 'undefined') return undefined
  const id = new URLSearchParams(window.location.search).get('challenge')
  return id ? getChallenge(id) : undefined
}

function initialSetup() {
  const requestedChallenge = requestedChallengeFromUrl()
  const challenge = requestedChallenge ?? TRIM_CHALLENGES[0]
  const challengeSetup = buildChallengeSetup(challenge)
  const shared = typeof window === 'undefined'
    ? undefined
    : parseLabSnapshot(window.location.search)
  const workspaceMode: 'challenge' | 'free' | 'shared' = shared
    ? 'shared'
    : requestedChallenge
      ? 'challenge'
      : 'free'
  const boat = shared?.boat ?? challengeSetup.boat
  const angle = shared?.angle ?? challengeSetup.angle
  const windSpeed = shared?.windSpeed ?? challengeSetup.windSpeed
  return {
    challenge,
    shared,
    invalidLink: typeof window !== 'undefined' && !shared && !requestedChallenge &&
      ['mode', 'challenge'].some((key) => new URLSearchParams(window.location.search).has(key)),
    workspaceMode,
    boat,
    angle,
    windSpeed,
    controls: shared?.controls ?? (workspaceMode === 'free'
      ? targetControls(boat, angle, windSpeed)
      : challengeSetup.controls),
  }
}

function sharedFocus({ section, boat, controls }: LabSnapshot): ShapeFocus {
  return section ?? focusForControl(boat === '420' ? 'chock' : controls.aftPuller ? 'aftPuller' : 'forePuller')
}

function App() {
  const [initial] = useState(initialSetup)
  const [view, setView] = useState<ViewSettings>({ aft: 'boat', threeViews: false })
  const rigTemplate = initial.shared && matchesRigTemplate(initial.shared)
  const [activeChallengeId, setActiveChallengeId] = useState(initial.challenge.id)
  const activeChallenge = getChallenge(activeChallengeId) ?? TRIM_CHALLENGES[0]
  const [boat, setBoat] = useState<BoatClass>(initial.boat)
  const [angle, setAngle] = useState(initial.angle)
  const [windSpeed, setWindSpeed] = useState(initial.windSpeed)
  const [controls, setControls] = useState<TrimControls>(initial.controls)
  const [establishedActionOrder, setEstablishedActionOrder] = useState<ControlKey[]>(() =>
    actionPriority(
      calculateTrim(initial.boat, initial.angle, initial.windSpeed, initial.controls).actions,
    ),
  )
  const [previousControls, setPreviousControls] = useState<TrimControls>(initial.controls)
  // A link can point to a section without implying a control was moved.
  const [linkedFocus, setLinkedFocus] = useState<ShapeFocus>(() => initial.shared ? sharedFocus(initial.shared)
    : initial.workspaceMode === 'challenge' ? challengeFocus(initial.challenge) : focusForControl('vang'))
  const [inspectionFocus, setInspectionFocus] = useState<ShapeFocus | null>(null)
  const [lastOperation, setLastOperation] = useState<ControlMove | 'undone'>()
  const lastMove = lastOperation === 'undone' ? undefined : lastOperation
  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>('target')
  const [comparisonLock, setComparisonLock] = useState<ComparisonLock>('free')
  const [labShareStatus, setLabShareStatus] = useState('')
  const [workspaceMode, setWorkspaceMode] = useState<'challenge' | 'free' | 'shared'>(initial.workspaceMode)
  const [phase, setPhase] = useState<ChallengePhase>('preview')
  const [prediction, setPrediction] = useState<ControlKey>()
  const [confidence, setConfidence] = useState<PredictionConfidence>()
  const [evidenceAnswer, setEvidenceAnswer] = useState<ShapeEvidence>()
  const [moveCount, setMoveCount] = useState(0)
  const [hintLevel, setHintLevel] = useState(0)
  const [moveFeedback, setMoveFeedback] = useState('')
  const [assisted, setAssisted] = useState(false)
  const [shareStatus, setShareStatus] = useState('')
  const [progress, setProgress] = useState(() => loadProgress(browserStorage()))
  const [courseNotice, setCourseNotice] = useState(initial.workspaceMode === 'shared'
    ? `共有された${initial.boat}の形を読み込みました。三面図と断面を見ながら、同じ条件から比較できます。`
    : initial.workspaceMode === 'free'
      ? '自由練習です。風と艇種を変え、一本ずつ動かして形の応答を見ます。'
      : `真風角${initial.angle}° / ${initial.windSpeed} kt。予想用にあえて崩した形を表示しています。`)
  const controlStartRef = useRef<{ control: ControlKey; controls: TrimControls; changed?: boolean } | undefined>(undefined)
  // Only the visible lab owns the canvas. Keep the other tab's comparison in memory.
  const otherLab = useRef<(LabSnapshot & {
    mode: typeof workspaceMode
    view: ViewSettings
    courseNotice: string
    previousControls: TrimControls
    linkedFocus: ShapeFocus
    inspectionFocus: ShapeFocus | null
    lastOperation: typeof lastOperation
    comparisonMode: ComparisonMode
    establishedActionOrder: ControlKey[]
  }) | undefined>(undefined)
  const freePracticeTabRef = useRef<HTMLButtonElement>(null)
  const problemScenesTabRef = useRef<HTMLButtonElement>(null)

  const minimumFit = workspaceMode === 'challenge' ? activeChallenge.threshold : 0
  const challengeStart = useMemo(() => {
    const setup = buildChallengeSetup(activeChallenge)
    return calculateTrim(setup.boat, setup.angle, setup.windSpeed, setup.controls)
  }, [activeChallenge])
  const result = useMemo(
    () => calculateTrim(boat, angle, windSpeed, controls, minimumFit),
    [angle, boat, controls, windSpeed, minimumFit],
  )
  const previousResult = useMemo(
    () => calculateTrim(boat, angle, windSpeed, previousControls),
    [angle, boat, previousControls, windSpeed],
  )
  const displayedActions = useMemo(
    () => keepActionPriority(result.actions, establishedActionOrder),
    [establishedActionOrder, result.actions],
  )
  const displayedGuidance = useMemo(
    () => guidanceForActions(
      boat,
      controls,
      result.targetControls,
      result.metrics.efficiency,
      displayedActions,
    ),
    [boat, controls, displayedActions, result.metrics.efficiency, result.targetControls],
  )
  const challengeMode = workspaceMode === 'challenge'
  const activeFocus = inspectionFocus ?? linkedFocus
  const lock = challengeMode ? 'free' : comparisonLock
  const windFixed = lock !== 'free'
  const workspaceTab = challengeMode ? 'problem-scenes' : 'free-practice'
  const previewingChallenge = challengeMode && phase === 'preview'
  const controlLocked = challengeMode && phase !== 'practice'

  useEffect(() => {
    saveProgress(progress, browserStorage())
  }, [progress])

  const resetAttemptState = () => {
    setPhase('preview')
    setPrediction(undefined)
    setConfidence(undefined)
    setEvidenceAnswer(undefined)
    setMoveCount(0)
    setHintLevel(0)
    setMoveFeedback('')
    setAssisted(false)
    setShareStatus('')
  }

  const resetShapeHistory = (nextControls: TrimControls, reason: 'settings' | 'undo' | 'next' = 'settings') => {
    controlStartRef.current = undefined
    // Undo and another run in the same conditions keep the manually chosen stripe.
    if (reason === 'settings') setInspectionFocus(null)
    setPreviousControls(nextControls)
    setLastOperation(reason === 'undo' ? 'undone' : undefined)
    setComparisonMode('target')
    setLabShareStatus('')
  }

  const establishActionOrder = (
    nextBoat: BoatClass,
    nextAngle: number,
    nextWindSpeed: number,
    nextControls: TrimControls,
  ) => {
    setEstablishedActionOrder(
      actionPriority(
        calculateTrim(nextBoat, nextAngle, nextWindSpeed, nextControls).actions,
      ),
    )
  }

  const selectChallenge = (id: string) => {
    const nextChallenge = getChallenge(id)
    if (!nextChallenge) return
    const setup = buildChallengeSetup(nextChallenge)
    setActiveChallengeId(nextChallenge.id)
    setWorkspaceMode('challenge')
    setBoat(setup.boat)
    setAngle(setup.angle)
    setWindSpeed(setup.windSpeed)
    setControls(setup.controls)
    establishActionOrder(setup.boat, setup.angle, setup.windSpeed, setup.controls)
    resetShapeHistory(setup.controls)
    setLinkedFocus(challengeFocus(nextChallenge))
    setCourseNotice(
      `${BOATS[nextChallenge.boat].name} / 真風角${setup.angle}° / ${setup.windSpeed} kt。予想用にあえて崩した形を表示しています。`,
    )
    resetAttemptState()
  }

  const recordCompletion = (moves: number) => {
    setProgress((current) => updateRecord(current, activeChallenge.id, (record) => ({
      ...record,
      completed: true,
      assisted: record.assisted || assisted,
      bestMoves: record.bestMoves === undefined ? moves : Math.min(record.bestMoves, moves),
      evidenceCorrect: true,
    })))
  }

  const startChallenge = () => {
    if (!prediction || !confidence) return
    const setup = buildChallengeSetup(activeChallenge)
    setBoat(setup.boat)
    setWorkspaceMode('challenge')
    setAngle(setup.angle)
    setWindSpeed(setup.windSpeed)
    setControls(setup.controls)
    establishActionOrder(setup.boat, setup.angle, setup.windSpeed, setup.controls)
    resetShapeHistory(setup.controls)
    setLinkedFocus(challengeFocus(activeChallenge))
    setPhase('practice')
    setMoveCount(0)
    const predictionCorrect = prediction === activeChallenge.prediction.correctControl
    const highConfidenceMiss = !predictionCorrect && confidence === 'certain'
    setHintLevel(highConfidenceMiss ? 1 : 0)
    setMoveFeedback(highConfidenceMiss
      ? '予想と違ったところを、下のヒントで確かめます。'
      : '一本動かし、操作前からの差を確かめます。')
    setAssisted(highConfidenceMiss)
    setCourseNotice(
      `${activeChallenge.boat} / 真風角 ${setup.angle}° / ${setup.windSpeed} kt。あえて崩れたトリムから始めます。`,
    )
    setProgress((current) => updateRecord(current, activeChallenge.id, (record) => ({
      ...record,
      attempts: record.attempts + 1,
      predictionCorrect,
      predictionConfidence: confidence,
    })))
  }

  const changeBoat = (nextBoat: BoatClass) => {
    if (nextBoat === boat || challengeMode || windFixed) return
    const nextControls = targetControls(nextBoat, angle, windSpeed)
    setBoat(nextBoat)
    setLinkedFocus(focusForControl('vang'))
    setControls(nextControls)
    establishActionOrder(nextBoat, angle, windSpeed, nextControls)
    resetShapeHistory(nextControls)
    setCourseNotice(
      `${BOATS[nextBoat].name}へ切り替えました。現在の風に合う基準トリムから始めます。`,
    )
  }

  const changeCourse = (nextAngle: number) => {
    if (nextAngle === angle || challengeMode || windFixed) return
    const before = courseName(angle)
    const after = courseName(nextAngle)
    setAngle(nextAngle)
    establishActionOrder(boat, nextAngle, windSpeed, controls)
    resetShapeHistory(controls)
    setCourseNotice(
      `${before}から${after}へ変更。艇速を含む見かけ風へ基本角度が追従しました。深さ・位置・ツイストを作り直します。`,
    )
  }

  const changeWind = (nextWind: number) => {
    if (nextWind === windSpeed || challengeMode || windFixed) return
    setWindSpeed(nextWind)
    establishActionOrder(boat, angle, nextWind, controls)
    resetShapeHistory(controls)
    setCourseNotice(
      `風速を${nextWind} ktへ変更。見かけ風とブーム角も再計算しました。次にドラフト深さ・位置・ツイストの差を見ます。`,
    )
  }

  const beginControlChange = (control: ControlKey) => {
    // Keep the starting mark even if a second drag passes through it mid-gesture.
    controlStartRef.current = { control, controls: lock === control ? previousControls : controls }
  }

  const scoreAdjustment = (before: TrimResult, after: TrimResult, move?: ControlMove) => {
    if (!challengeMode || phase !== 'practice' || !move) return
    const score = assessAdjustment(activeChallenge, before, after, move)
    if (!score) return

    setMoveCount(moveCount + 1)
    if (score.reached) {
      setPhase('reflect')
      setEvidenceAnswer(undefined)
      setCourseNotice('課題開始時から変わった形を確かめます。')
      return
    }

    const next = keepActionPriority(after.actions, establishedActionOrder)[0]
    const gain = Math.abs(score.gain) < 0.05 ? 'ほぼ同じ'
      : `${score.gain > 0 ? '+' : ''}${score.gain.toFixed(1)} pt`
    const cue = next ? `次は${CONTROL_LABELS[next.control]}を${next.direction}。` : ''
    setMoveFeedback(`この操作で適合度は${gain}。${cue}`)
    if (score.gain < -0.7) {
      setHintLevel(current => Math.max(current, 1))
      setAssisted(true)
    }
    if (moveCount + 1 >= activeChallenge.moveBudget && after.metrics.efficiency < 80) {
      setHintLevel(current => Math.max(current, 2))
    }
  }

  const endControlChange = (control: ControlKey) => {
    const gesture = controlStartRef.current
    if (gesture?.control !== control) return
    controlStartRef.current = undefined
    if (gesture.changed) scoreAdjustment(previousResult, result, lastMove)
  }

  const changeControl = (control: ControlKey, value: number) => {
    if (controlLocked || controls[control] === value || controlRestriction(lock, control, controls)) return
    if (displayedActions.length === 0) setEstablishedActionOrder([control])
    setLabShareStatus('')
    const gesture = controlStartRef.current
    const baseline = lock === control ? previousControls :
      gesture?.control === control ? gesture.controls : controls
    const { controls: nextControls, move } = controlMove(baseline, control, value)
    // Keep a chosen height on the same sail, but follow a control that acts on the other sail.
    const focus = challengeMode && control === activeChallenge.prediction.correctControl
      ? challengeFocus(activeChallenge) : focusForControl(control)
    if (inspectionFocus && inspectionFocus.sail !== focus.sail) setInspectionFocus(null)
    if (windFixed) setComparisonLock(move ? control : 'waiting')
    setPreviousControls(baseline)
    setLinkedFocus(focus)
    setLastOperation(move)
    setComparisonMode(move ? 'previous' : 'target')
    setControls(nextControls)

    // Input events redraw the sail. Only release scores a gesture, even when
    // it crosses the goal and comes back. Assistive input may have no key or pointer.
    if (gesture?.control === control) gesture.changed = true
    else if (challengeMode) scoreAdjustment(result, calculateTrim(boat, angle, windSpeed, nextControls, minimumFit), move)
  }

  const canUndo = (Object.keys(controls) as ControlKey[]).some(key => controls[key] !== previousControls[key])

  const comparisonPrompt = () => {
    if (previewingChallenge) return '予想と自信を選んでから操作します'
    if (lastOperation === 'undone') return '操作を戻しました。基準形との差を表示中'
    if (lock === 'waiting') return '今の設定から一本を比較'
    if (canUndo) return '基準トリムの操作前へ'
    if (challengeMode) return sectionPrompt(activeFocus, 'challenge')
    if (!initial.shared) return sectionPrompt(activeFocus, 'free')
    return sameLabSettings(initial.shared, { boat, angle, windSpeed, controls })
      ? '共有時の設定から一本を比較'
      : `${boat}・真風 ${angle}° / ${windSpeed} kt から比較`
  }

  const undoControl = () => {
    if (controlLocked || !canUndo) return
    if (challengeMode) setMoveFeedback('操作前の形に戻しました。試した回数は残ります。')
    if (windFixed) setComparisonLock('waiting')
    setControls(previousControls)
    establishActionOrder(boat, angle, windSpeed, previousControls)
    resetShapeHistory(previousControls, 'undo')
    setCourseNotice('操作前の設定に戻しました。風と艇種はそのままです。')
  }

  const chooseNextControl = () => {
    resetShapeHistory(controls, 'next')
    setComparisonLock('waiting')
  }

  const toggleComparison = () => {
    if (!windFixed) return chooseNextControl()
    controlStartRef.current = undefined
    setComparisonLock('free')
  }

  const restoreShared = () => {
    if (!initial.shared || challengeMode) return
    const { boat, angle, windSpeed, controls } = initial.shared
    setBoat(boat)
    setAngle(angle)
    setWindSpeed(windSpeed)
    setControls(controls)
    setComparisonLock('free')
    setLinkedFocus(sharedFocus(initial.shared))
    resetShapeHistory(controls)
    establishActionOrder(boat, angle, windSpeed, controls)
    setCourseNotice('共有時の艇種・風・操作値に戻しました。')
  }

  const tryBaseline = () => {
    const keys = Object.keys(controls) as ControlKey[]
    if (challengeMode) {
      setComparisonMode('target')
      document.getElementById('stripe-comparison')?.focus()
      return
    }
    if (windFixed || keys.every(key => controls[key] === result.targetControls[key])) return
    controlStartRef.current = undefined
    setPreviousControls(controls)
    setControls(result.targetControls)
    establishActionOrder(boat, angle, windSpeed, result.targetControls)
    setLastOperation(undefined)
    setComparisonMode('target')
    setLabShareStatus('')
    setCourseNotice(
      '比較用の基準形状を入れました。大きな断面の現在線が基準帯へ入る様子を確認してください。',
    )
  }

  const showHint = () => {
    setHintLevel((current) => Math.min(activeChallenge.hints.length, current + 1))
    setAssisted(true)
  }

  const retryChallenge = () => {
    startChallenge()
  }

  const choosePrediction = (control: ControlKey) => {
    setPrediction(control)
    setConfidence(undefined)
  }

  const finishReflection = () => {
    if (evidenceAnswer !== activeChallenge.evidence.correct) return
    setPhase('complete')
    setCourseNotice('操作と形の変化を一つの因果として説明できました。')
    recordCompletion(moveCount)
  }

  const openWorkspaceTab = (nextTab: 'free-practice' | 'problem-scenes') => {
    if (nextTab === workspaceTab) return
    document.getElementById('top')?.scrollIntoView({ block: 'start' })
    const draft = otherLab.current
    otherLab.current = {
      mode: workspaceMode, view, boat, angle, windSpeed, controls, courseNotice,
      previousControls, linkedFocus, inspectionFocus, lastOperation, comparisonMode, establishedActionOrder,
    }
    controlStartRef.current = undefined
    setLabShareStatus('')
    setShareStatus('')
    setView(draft?.view ?? { aft: 'boat', threeViews: false })
    if (draft) {
      setWorkspaceMode(draft.mode)
      setBoat(draft.boat)
      setAngle(draft.angle)
      setWindSpeed(draft.windSpeed)
      setControls(draft.controls)
      setPreviousControls(draft.previousControls)
      setLinkedFocus(draft.linkedFocus)
      setInspectionFocus(draft.inspectionFocus)
      setLastOperation(draft.lastOperation)
      setComparisonMode(draft.comparisonMode)
      setEstablishedActionOrder(draft.establishedActionOrder)
      setCourseNotice(draft.courseNotice)
    } else if (nextTab === 'problem-scenes') {
      selectChallenge(activeChallenge.id)
    } else {
      const nextControls = targetControls(boat, angle, windSpeed)
      setWorkspaceMode('free')
      setControls(nextControls)
      setLinkedFocus(focusForControl('vang'))
      establishActionOrder(boat, angle, windSpeed, nextControls)
      resetShapeHistory(nextControls)
      setCourseNotice('自由練習です。風と艇種を変え、一本ずつ動かして形の応答を見ます。')
    }
  }

  const handleWorkspaceTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentTab: 'free-practice' | 'problem-scenes',
  ) => {
    const nextTab = event.key === 'ArrowRight' || event.key === 'ArrowLeft'
      ? currentTab === 'free-practice' ? 'problem-scenes' : 'free-practice'
      : event.key === 'Home'
        ? 'free-practice'
        : event.key === 'End'
          ? 'problem-scenes'
          : undefined
    if (!nextTab) return
    event.preventDefault()
    openWorkspaceTab(nextTab)
    const nextTabRef = nextTab === 'free-practice' ? freePracticeTabRef : problemScenesTabRef
    nextTabRef.current?.focus()
  }

  const nextChallenge = () => {
    const activeIndex = TRIM_CHALLENGES.findIndex((challenge) => challenge.id === activeChallenge.id)
    const following = TRIM_CHALLENGES[(activeIndex + 1) % TRIM_CHALLENGES.length]
    selectChallenge(following.id)
  }

  const shareChallenge = async () => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    url.search = ''
    url.hash = ''
    url.searchParams.set('challenge', activeChallenge.id)

    try {
      await navigator.clipboard.writeText(url.toString())
      setShareStatus('共有URLをコピーしました。同じ崩れ方と問いを開けます。')
    } catch {
      setShareStatus(`共有URL: ${url.toString()}`)
    }
  }

  const shareCurrentShape = async () => {
    if (typeof window === 'undefined') return
    const url = labSnapshotUrl(window.location.href, { boat, angle, windSpeed, controls, section: activeFocus })

    try {
      await navigator.clipboard.writeText(url)
      setLabShareStatus('設定と選択断面のURLをコピーしました。操作履歴は含みません。')
    } catch {
      setLabShareStatus(`共有URL: ${url}`)
    }
  }

  const renderWindLock = (label: string) => (
    <button type="button" className="dit-action" aria-pressed={windFixed} onClick={toggleComparison}>
      {windFixed ? '固定を解除' : label}
    </button>
  )

  return (
    <div className="app-shell" id="top">
      <a className="skip-link" href="#simulator">セール形状モデルへスキップ</a>
      <Masthead
        boat={boat}
        locked={challengeMode || windFixed}
        onBoatChange={changeBoat}
      >
        <nav className="workspace-tabs" aria-label="練習モード" role="tablist">
          <button
            type="button"
            ref={freePracticeTabRef}
            id="free-practice-tab"
            role="tab"
            aria-controls="free-practice-panel"
            aria-selected={workspaceTab === 'free-practice'}
            tabIndex={workspaceTab === 'free-practice' ? 0 : -1}
            className={workspaceTab === 'free-practice' ? 'is-active' : ''}
            onClick={() => openWorkspaceTab('free-practice')}
            onKeyDown={(event) => handleWorkspaceTabKeyDown(event, 'free-practice')}
          >
            <strong>自由練習</strong>
          </button>
          <button
            type="button"
            ref={problemScenesTabRef}
            id="problem-scenes-tab"
            role="tab"
            aria-controls="problem-scenes-panel"
            aria-selected={workspaceTab === 'problem-scenes'}
            tabIndex={workspaceTab === 'problem-scenes' ? 0 : -1}
            className={workspaceTab === 'problem-scenes' ? 'is-active' : ''}
            onClick={() => openWorkspaceTab('problem-scenes')}
            onKeyDown={(event) => handleWorkspaceTabKeyDown(event, 'problem-scenes')}
          >
            <strong>問題場面</strong>
          </button>
        </nav>
      </Masthead>

      <main>
        <h1 className="visually-hidden">風をそろえて帆の形を比べる</h1>
        <div
          className="workspace-panel"
          id={`${workspaceTab}-panel`}
          role="tabpanel"
          aria-labelledby={`${workspaceTab}-tab`}
        >
        {initial.invalidLink && !challengeMode && <p role="status">共有条件を読み込めなかったため、自由練習の初期条件で開きました。</p>}
        <a className="skip-link" href="#trim-controls">トリム操作へ</a>
        {!challengeMode && initial.shared && (
          <div className="received-setup">
            <div>
              <strong>共有時 {initial.shared.boat}・真風 {initial.shared.angle}° / {initial.shared.windSpeed} kt</strong>
              <span>{initial.shared.boat === '420'
                ? `チョック ${initial.controls.chock}` + (rigTemplate ? `（RIG NOTE 換算でくさび ${initial.controls.chock / 5} mm）` : '')
                : `フォアプラー ${initial.controls.forePuller} ／ アフタープラー ${initial.controls.aftPuller}`}</span>
              {initial.shared.releasedForePuller && <small>両側に値があったため、フォアプラー {initial.shared.releasedForePuller} → 0 に補正しました。</small>}
              <small>
                {initial.shared.section && `共有断面は${sectionLabel(initial.shared.section)}。`}
                操作履歴は含みません。{rigTemplate && 'RIG NOTE からは風と艤装を引き継ぎ、他の操作は例示値です。レーキとテンションは対象外です。'}
              </small>
            </div>
            <button type="button" onClick={restoreShared}>共有時の設定に戻す</button>
          </div>
        )}

        {challengeMode ? (
          <section className="practice-library is-tabbed" aria-label="問題場面">
            <h2 className="visually-hidden">問題場面を選ぶ</h2>
            <ChallengeDeck
              challenges={TRIM_CHALLENGES}
              active={activeChallenge}
              progress={progress}
              phase={phase}
              prediction={prediction}
              confidence={confidence}
              evidenceAnswer={evidenceAnswer}
              moveCount={moveCount}
              startResult={challengeStart}
              result={result}
              hintLevel={hintLevel}
              moveFeedback={moveFeedback}
              shareStatus={shareStatus}
              assisted={assisted}
              onSelect={selectChallenge}
              onPredict={choosePrediction}
              onConfidence={setConfidence}
              onStart={() => {
                startChallenge()
                requestAnimationFrame(() => {
                  const lab = document.getElementById('simulator')
                  lab?.focus({ preventScroll: true })
                  lab?.scrollIntoView({ block: 'start' })
                })
              }}
              onHint={showHint}
              onRetry={retryChallenge}
              onEvidence={setEvidenceAnswer}
              onFinishReflection={finishReflection}
              onNext={nextChallenge}
              onShare={shareChallenge}
            />
          </section>
        ) : null}

        <section className="live-training-area" id="simulator" tabIndex={-1} aria-label="セール形状とトリム操作">
          <div className="condition-bar">
            <CourseBoard
              angle={angle}
              windSpeed={windSpeed}
              apparentWindAngle={result.apparentWindAngle}
              apparentWindSpeed={result.apparentWindSpeed}
              boomAngle={result.actual.main.angle}
              mainTrimLabel={result.mainTrim.label}
              mobileAction={challengeMode ? <a href="#challenge-title">課題 {activeChallenge.order} に戻る ↑</a> : renderWindLock('風を固定して比較')}
              locked={challengeMode || windFixed}
              onCourseChange={changeCourse}
              onWindChange={changeWind}
            />
          </div>

          <div className="trim-workbench">
            <div className="live-visual-column">
              <BoatView
                view={view}
                onViewChange={setView}
                key={`${workspaceTab}:${boat}`}
                boat={boat}
                angle={angle}
                windSpeed={windSpeed}
                controls={controls}
                result={result}
                previousResult={previousResult}
                courseNotice={courseNotice}
                active={activeFocus}
                automatic={inspectionFocus === null}
                onFocusChange={focus => {
                  setInspectionFocus(focus)
                  setLabShareStatus('')
                }}
                comparisonMode={comparisonMode}
                lastMove={lastMove}
                shareStatus={labShareStatus}
                onComparisonModeChange={setComparisonMode}
                onShareShape={shareCurrentShape}
              />
              <MetricsRail result={result} />
            </div>

            <div className="live-control-column">
              <div className="control-bank" id="trim-controls" tabIndex={-1}>
                <div className="comparison-tools">
                  <div className="comparison-actions">
                    <h2 id="controls-title">トリム操作</h2>
                    {challengeMode ? (
                      <a href="#challenge-title">課題 {activeChallenge.order} · {moveCount}回 ↑</a>
                    ) : renderWindLock('風を固定して一本だけ試す')}
                  </div>
                  <div className="trim-undo">
                    <span role="status">
                      {lastMove ? (
                        <>
                          <b>{comparisonMode === 'target' ? '基準形との差' : '操作前 → 現在'}</b>
                          {comparisonMode === 'previous' && <>
                            {' '}{CONTROL_LABELS[lastMove.control]} {formatMovePosition(lastMove.control, lastMove.from)} → {formatMovePosition(lastMove.control, lastMove.to)}
                            {lastMove.released && `（${CONTROL_LABELS[lastMove.released.control]} ${lastMove.released.from} → 0）`}
                          </>}
                          <br />{moveSummary(previousResult, result, lastMove, activeFocus, comparisonMode)}
                        </>
                      ) : comparisonPrompt()}
                    </span>
                    {windFixed && (
                      <button type="button" disabled={lock === 'waiting'} onClick={chooseNextControl}>次の一本</button>
                    )}
                    {controlLocked
                      ? <a href="#challenge-title">{phase === 'reflect' ? '根拠を選ぶ' : phase === 'complete' ? '結果へ' : '予想へ'} ↑</a>
                      : <button type="button" disabled={!canUndo} onClick={undoControl}>操作を戻す</button>}
                  </div>
                </div>
                <ControlPanel
                  boat={boat}
                  controls={controls}
                  targets={result.targetControls}
                  actions={displayedActions}
                  priorityOrder={establishedActionOrder}
                  lastControl={lastMove?.control}
                  locked={controlLocked}
                  comparisonLock={lock}
                  revealGuidance={!previewingChallenge}
                  onControlChangeStart={beginControlChange}
                  onControlChangeEnd={endControlChange}
                  onControlChange={changeControl}
                />
              </div>
              <CoachPanel
                guidance={displayedGuidance}
                efficiency={result.metrics.efficiency}
                actions={displayedActions}
                mode={previewingChallenge ? 'observe' : 'guide'}
                compareOnly={challengeMode}
                onShowBaseline={controlLocked || windFixed ? undefined : tryBaseline}
              />
            </div>
          </div>
        </section>

        <section className="model-note" aria-label="モデルについて">
          <span>MODEL NOTE</span>
          <p>
            形の変化を比べるための学習モデルです。固定するのは真風角と風速。見かけ風とブーム角は推定艇速に応じて変わります。
            乗員バランスとセンターボードは最適と仮定し、波・帆の裁断・マストの硬さの違いは再現しません。
            420のくさびと470の前後プラーは艤装の一例です。プラーを片側ずつ使うのは教材上の設定です。
            形状・艇速・適合度は実測値や実艇での推奨値ではありません。
          </p>
        </section>

        <details className="method-note">
          <summary>詳しく見る：このモデルの考え方と参考資料</summary>
          <div>
            <p>
              一つの3Dセール面に上・中・下の計測断面とマストの曲がりを与え、その間を全高へ連続させ、上・斜め横・実艇の真後ろから観察します。上と斜め横は正投影、後方は船体中心線上の約2.1艇身後方、トランサム基準より260 mm上に仮想カメラを置き、リグ中央へ見上げる透視投影です。カメラ位置と視線は形状コントロールを動かしても固定します。マスト本体は、ガイドのレーキ寸法から求めた後傾、上部テーパー、局所接線に直交する楕円断面を持つ実寸の閉立体です。PLANは前後偏位、SIDEは倍率を掛けない実寸の立体マストとメインのラフを表示します。点線は上下ブラックバンド間の測定基準で、SIDE拡大時にはTOP / MID / LOWの実寸偏位を同じマスト上へ重ねます。真後ろでは前後変位が視線の奥行きへ重なり、左右の輪郭からは量を読めないため、見かけの横曲がりを捏造せず、同じ3D中心軸から求めたTOP / MID / LOWの奥行きmmをマスト上へ対応表示します。「実艇」では水面、船体、マスト、ジブ、メインを全景表示し、「形を読む」では同じ投影をセール中心へ切り直して横座標だけを3倍にし、ドラフトとツイストの差を可視化します。倍率は画面内へ常時表示します。コード方向の面メッシュは等間隔、各断面の最大ドラフト点は断面式から別に生成し、3本のストライプ、ピークリング、寸法値へ同じ点を使います。マストヒール、メイン下部点、ジブ揚程、船首取付点は420 / 470それぞれの公式寸法から同じ座標系へ置き、ジブは固定ラフの局所基底で回転しながらクラス規則の三辺長とトップ幅を維持する面として生成します。無荷重マスト単体の曲率規則40 mmと帆走中のチューニング量を分離し、全操作を出しても420は55 mm、470は40 mmの基準プリベンドを下限に残します。スプレッダー位置の計測値を含む25 / 50 / 75%の局所応答は、突出や折れを作らない一山の形状保持スプラインで接続します。メインシート／バングの上部荷重、420チョックと470プラーの下〜中部荷重、カニンガムの上部寄り二次作用を同じ立体へ反映します。470プラーはフォアとアフターを同時加算せず、両方解除・フォアのみ・アフターのみの三状態から一つを使います。反対方向へ切り替えるときは現在の側を先に解除し、課題の優先順位もその実操作順に固定します。さらに各断面の深さ・ツイストと風速から分布反力を求め、更新したベンドで断面を再計算する負帰還を安定するまで反復します。カニンガムや分布反力のmm係数はマスト型式別の実測同定値ではなく、公開ガイドと流体構造連成研究に基づく方向・相対強度の学習用近似です。クロスのシワは同じ3D面へ沿わせますが、流体・布の有限要素解析ではなく、画像診断を学ぶための種類別表示です。メインのフットボルトロープ長はタック–クリュー間の直線長に使わず、ブーム外側点（420: 2400 mm、470: 2650 mm）と実寸アウトホール量からクリューを置きます。艇速と真風のベクトルから見かけ風を反復計算し、クローズはNorthのクラス別基準、リーチは見かけ風に対する迎角15°、ブロードはシュラウド位置を上限としてメイン角を連続計算します。各断面の深さ・最大深さ位置・ツイストから揚力係数、抗力係数、見かけ風方向の前進力代理値を積分し、推定艇速へ変換します。<strong>真風＋艇速 → 見かけ風 → 基本角度 → マストベンド ↔ セール形状 → 断面性能 → 推定艇速</strong>を反復する準定常の学習モデルで、実艇の実測ポーラやCFDではありません。
            </p>
            <ul>
              <li><a href="https://www.sailing.org/document/2025-performance-scholarship-420-470-tuning-and-speed-guide/" target="_blank" rel="noreferrer">World Sailing — 420 / 470 Tuning and Speed Guide（目盛りと比較方法）</a></li>
              <li><a href="https://www.uksailmakers.com/encyclopedia/mainsail-trim/" target="_blank" rel="noreferrer">UK Sailmakers — Mainsail Trim（深さ・最大位置・リーチ）</a></li>
              <li><a href="https://www.northsails.co.jp/wordpress/wp-content/uploads/2026/03/420-M12-Tuning-Guide_j.pdf" target="_blank" rel="noreferrer">North Sails Japan — 420 M11 / M12 Tuning Guide</a></li>
              <li><a href="https://www.northsails.com/en-fr/blogs/north-sails-blog/420-tuning-guide" target="_blank" rel="noreferrer">North Sails — 420 Tuning Guide</a></li>
              <li><a href="https://www.northsails.com/en-ca/blogs/north-sails-blog/470-speed-guide" target="_blank" rel="noreferrer">North Sails — 470 Speed Guide</a></li>
              <li><a href="https://colorcode.northsails.com/sailing/wp-content/uploads/2017/05/470_tuning_guide_e01.pdf" target="_blank" rel="noreferrer">North Sails Japan — 470 Tuning Guide / mast puller and Cunningham</a></li>
              <li><a href="https://www.waterwind.it/new/images/pdf/Manuale_470.pdf" target="_blank" rel="noreferrer">International 470 Manual — mainsheet / vang mast-bend load path</a></li>
              <li><a href="https://damiansaponara.blogspot.com/2007/04/470-tuning-guide-boat-set-up-english.html" target="_blank" rel="noreferrer">470 tuning notes — flexible Superspar top-section Cunningham response</a></li>
              <li><a href="https://www.northsails.com/products/470-n17-l26-mainsail" target="_blank" rel="noreferrer">North Sails — 470 N17-L26 Mainsail</a></li>
              <li><a href="https://media.sailing.org/sailing/wp-content/uploads/2022/03/17092130/420_CR_2026-03-31.pdf" target="_blank" rel="noreferrer">World Sailing — International 420 Class Rules 2026</a></li>
              <li><a href="https://media.sailing.org/sailing/wp-content/uploads/2022/07/02133245/420_BuildingSpec_2022-09Sep-01.pdf" target="_blank" rel="noreferrer">World Sailing — 420 Building Specification, Drawing 5 Issue J</a></li>
              <li><a href="https://www.sailing.org/wp-content/uploads/2022/03/470_CR_2025-09-01-II.pdf" target="_blank" rel="noreferrer">World Sailing — International 470 Class Rules 2025</a></li>
              <li><a href="https://media.sailing.org/sailing/wp-content/uploads/2023/01/19160058/470_005_080623_GA.pdf" target="_blank" rel="noreferrer">World Sailing — 470 Building Specification Plan 2023</a></li>
              <li><a href="https://media.sailing.org/sailing/wp-content/uploads/2024/06/04011421/Equipment-Rules-of-Sailing-2025-2028-v.2.pdf" target="_blank" rel="noreferrer">World Sailing — Equipment Rules of Sailing 2025–2028</a></li>
              <li><a href="https://cmst.curtin.edu.au/products/sailtool-software/" target="_blank" rel="noreferrer">Curtin University CMST — SailTool / draft stripe measurement</a></li>
              <li><a href="https://www.northsails.com/blogs/north-sails-blog/tips-for-taking-proper-sail-scan-photos" target="_blank" rel="noreferrer">North Sails — onboard Sail Scan photo position</a></li>
              <li><a href="https://www.uksailmakers.com/wp-content/uploads/2024/03/UKSailmakersAccuMeasure2011.pdf" target="_blank" rel="noreferrer">UK Sailmakers — AccuMeasure photo and section method</a></li>
              <li><a href="https://northu.com/sail-trim-simulator-user-guide/" target="_blank" rel="noreferrer">North U — Sail Trim Simulator User Guide</a></li>
              <li><a href="https://github.com/flyinggorilla/simulator.atterwind.info" target="_blank" rel="noreferrer">Atterwind — model assumptions and shareable views</a></li>
              <li><a href="https://www.nauticed.org/sailing-simulator" target="_blank" rel="noreferrer">NauticEd NED — wind-angle trim and efficiency feedback</a></li>
              <li><a href="https://americansailing.com/apps/sailing-challenge-app/" target="_blank" rel="noreferrer">ASA Sailing Challenge — apparent wind and trim modules</a></li>
              <li><a href="https://sailaway.world/aboutsa3" target="_blank" rel="noreferrer">Sailaway — visible airflow and real-time sail trim</a></li>
              <li><a href="https://www.grc.nasa.gov/WWW/k-12/FoilSim/Manual/fsim0007.htm" target="_blank" rel="noreferrer">NASA Glenn — The Lift Coefficient</a></li>
              <li><a href="https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/induced-drag-coefficient/" target="_blank" rel="noreferrer">NASA Glenn — Induced Drag Coefficient</a></li>
              <li><a href="https://doksi.net/en/get.php?lid=34356" target="_blank" rel="noreferrer">Science of the 470 Sailing Performance — VPP / experimental study</a></li>
            </ul>
          </div>
        </details>
        </div>
      </main>

      <footer>
        <span>TRIM NOTE / TRAINING BUILD 0.22.4</span>
        <a data-dit-credit="footer" href="https://dit-lab.jp/profile/">Created by Dit-Lab,(Daiki ITO)</a>
        <p>タック、ジャイブ、レース戦術を扱わず、420 / 470のセール形状づくりに集中しています。</p>
      </footer>
    </div>
  )
}

export default App
