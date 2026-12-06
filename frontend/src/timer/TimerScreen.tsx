import { emptyTimerStartDraft } from './timerStartDraft'
import type { TimerStartDraft } from './timerStartDraft'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type Dispatch, type SetStateAction } from 'react'
import type { SessionResponse } from '../api/sessionTypes'
import { sessionApi, type SessionApi, type TimerOverride } from '../api/sessionApi'
import type { AppSettings } from '../api/settingsApi'
import type { TimerAction, TimerController } from './useTimerSession'
import { overviewSummary } from '../pages/futureData'
import { localDateKey, mapOverviewAnalytics, type OverviewAnalytics } from '../pages/overviewAnalytics'
import { formatFocusDuration, formatHistoryDateTime } from '../pages/historyRange'
import { useSessionHistory } from '../pages/useSessionHistory'

export interface TimerScreenProps {
  startDraft?: TimerStartDraft
  onStartDraftChange?: Dispatch<SetStateAction<TimerStartDraft>>
  onRequestStart?(name: string, override?: TimerOverride): void
  checkingProtection?: boolean
  timer: TimerController
  onViewHistory?: () => void
  api?: Pick<SessionApi, 'getSessionHistory'> & Partial<Pick<SessionApi, 'getAnalyticsSummary'>>
  settings?: AppSettings | null
}

function intervalLabel(type: SessionResponse['intervalType']): string {
  switch (type) {
    case 'WORK': return 'Focus interval'
    case 'SHORT_BREAK': return 'Short break'
    case 'LONG_BREAK': return 'Long break'
  }
}

function formatTime(totalSeconds: number | null): string {
  if (totalSeconds === null) return '—:—'
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function formatSummaryDuration(totalSeconds: number): string {
  const totalMinutes = Math.floor(totalSeconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return hours > 0 ? `${hours} h ${String(minutes).padStart(2, '0')} min` : `${minutes} min`
}

function completedWorkIntervals(session: SessionResponse): number {
  const earlier = session.intervalType === 'WORK'
    ? Math.floor((session.intervalSequence - 1) / 2)
    : Math.floor(session.intervalSequence / 2)
  const currentEnded = session.intervalType === 'WORK'
    && (session.state === 'COMPLETED' || session.state === 'ABANDONED')
  return earlier + (currentEnded ? 1 : 0)
}

function statusLabel(session: SessionResponse | null): string {
  if (!session) return 'Ready to focus'
  switch (session.state) {
    case 'RUNNING': return 'In progress'
    case 'PAUSED': return 'Paused'
    case 'WAITING_FOR_NEXT_INTERVAL': return 'Ready for next interval'
    case 'COMPLETED': return 'Session complete'
    case 'ABANDONED': return 'Session ended'
    case 'IDLE': return 'Ready to focus'
  }
}

export function TimerScreen({ timer, onViewHistory, api = sessionApi, settings = null, startDraft, onStartDraftChange, onRequestStart, checkingProtection = false }: TimerScreenProps) {
  const [confirmStop, setConfirmStop] = useState(false)
  const [localDraft, setLocalDraft] = useState<TimerStartDraft>(emptyTimerStartDraft)
  const { durations, projectDraft } = startDraft ?? localDraft
  const setDraft = onStartDraftChange ?? setLocalDraft
  const [projectNameError, setProjectNameError] = useState('')
  const [durationError, setDurationError] = useState('')
  const cancelStopRef = useRef<HTMLButtonElement>(null)
  const stopTriggerRef = useRef<HTMLButtonElement>(null)
  const session = timer.session
  const [today, setToday] = useState(() => new Date())
  const [summaryRevision, setSummaryRevision] = useState(0)
  const [overviewState, setOverviewState] = useState<{ analytics: OverviewAnalytics | null; error: string | null } | null>(null)
  const getAnalyticsSummary = api.getAnalyticsSummary
  useEffect(() => {
    if (!getAnalyticsSummary) return
    let current = true
    let pending = false
    let timeout: ReturnType<typeof setTimeout> | undefined
    async function load() {
      if (pending || !current || !getAnalyticsSummary) return
      clearTimeout(timeout)
      pending = true
      const date = new Date()
      const yesterday = new Date(date)
      yesterday.setDate(yesterday.getDate() - 1)
      try {
        const summary = await getAnalyticsSummary({ from: localDateKey(yesterday), to: localDateKey(date) })
        if (current) {
          setToday(date)
          setOverviewState({ analytics: mapOverviewAnalytics(summary, date), error: null })
        }
      } catch (cause: unknown) {
        if (current) setOverviewState({
          analytics: null,
          error: cause instanceof Error ? cause.message : 'Could not load today’s summary.',
        })
      } finally {
        pending = false
        if (current) timeout = setTimeout(() => { void load() }, 15_000)
      }
    }
    const onFocus = () => { void load() }
    void load()
    window.addEventListener('focus', onFocus)
    return () => {
      current = false
      clearTimeout(timeout)
      window.removeEventListener('focus', onFocus)
    }
  }, [getAnalyticsSummary, summaryRevision])
  const overview = overviewState?.analytics ?? {
    focusSecondsToday: overviewSummary.focusSecondsToday,
    focusSecondsYesterday: overviewSummary.focusSecondsYesterday,
    completedSessionsToday: overviewSummary.completedSessionsToday,
    distractionsBlockedToday: overviewSummary.distractionsBlockedToday,
  }
  const overviewLoading = Boolean(getAnalyticsSummary) && overviewState === null
  const canEditProjectName = !session || session.state === 'COMPLETED' || session.state === 'ABANDONED'
  const projectName = session && (!canEditProjectName || projectDraft.sessionId !== session.sessionId)
    ? session.projectName : projectDraft.value
  const historyQuery = useMemo(() => ({ page: 0, size: 3 }), [])
  const recentHistory = useSessionHistory(historyQuery, api)
  const refreshRecentHistory = recentHistory.retry
  const isRunning = session?.state === 'RUNNING'
  const isPaused = session?.state === 'PAUSED'
  const isWaiting = session?.state === 'WAITING_FOR_NEXT_INTERVAL'
  const defaultProfile = settings?.profiles.find((profile) => profile.id === settings.defaultProfileId)
  const configuredSeconds = session?.plannedDurationSeconds ?? defaultProfile?.workSeconds ?? 25 * 60
  const remaining = session ? timer.remainingSeconds : (timer.isLoading ? null : configuredSeconds)
  const progress = session && (isRunning || isPaused)
    ? Math.min(100, Math.max(0, ((session.plannedDurationSeconds - (remaining ?? 0)) / Math.max(1, session.plannedDurationSeconds)) * 100))
    : session?.state === 'COMPLETED' ? 100 : 0
  const ringStyle = { '--progress': `${progress}%` } as CSSProperties
  const activeSessionIsToday = Boolean(session && session.startedAt
    && ['RUNNING', 'PAUSED', 'WAITING_FOR_NEXT_INTERVAL'].includes(session.state)
    && localDateKey(new Date(session.startedAt)) === localDateKey(today))
  let activeFocusSeconds = session && activeSessionIsToday ? session.actualFocusDurationSeconds : 0
  if (session && activeSessionIsToday && session.intervalType === 'WORK'
      && (session.state === 'RUNNING' || session.state === 'PAUSED')) {
    const currentWorkSeconds = session.state === 'RUNNING'
      ? Math.max(0, session.plannedDurationSeconds - (remaining ?? session.remainingSeconds))
      : session.actualDurationSeconds
    activeFocusSeconds = Math.max(0, session.actualFocusDurationSeconds - session.actualDurationSeconds)
      + (currentWorkSeconds >= 300 ? currentWorkSeconds : 0)
  }
  const goalHours = settings?.dailyGoalHours ?? 3
  const goalSeconds = goalHours * 60 * 60
  const goalFocusSeconds = overview.focusSecondsToday + activeFocusSeconds
  const dailyProgress = goalSeconds > 0
    ? Math.min(100, Math.round((goalFocusSeconds / goalSeconds) * 100))
    : 0
  const focusTimeDifferenceMinutes = Math.round((overview.focusSecondsToday - overview.focusSecondsYesterday) / 60)

  useEffect(() => {
    if (confirmStop) cancelStopRef.current?.focus()
  }, [confirmStop])

  const previousSessionRef = useRef<{ id: string; state: SessionResponse['state'] } | null>(null)
  const sessionId = session?.sessionId
  const sessionState = session?.state
  useEffect(() => {
    const previous = previousSessionRef.current
    const terminal = sessionState === 'COMPLETED' || sessionState === 'ABANDONED'
    if (terminal && previous && (previous.id !== sessionId || previous.state !== sessionState)) {
      refreshRecentHistory()
      setSummaryRevision((revision) => revision + 1)
    }
    previousSessionRef.current = sessionId && sessionState ? { id: sessionId, state: sessionState } : null
  }, [sessionId, sessionState, refreshRecentHistory])

  function startSession() {
    const normalized = projectName.trim()
    if (!normalized) {
      setProjectNameError('Enter a project name before starting.')
      return
    }
    if (normalized.length > 120) {
      setProjectNameError('Project names can contain at most 120 characters.')
      return
    }
    setProjectNameError('')
    setDurationError('')
    const profile = defaultProfile
    const fields = [
      { key: 'workSeconds' as const, value: durations.work, minimum: 1, maximum: 180 },
      { key: 'shortBreakSeconds' as const, value: durations.short, minimum: 1, maximum: 60 },
      { key: 'longBreakSeconds' as const, value: durations.long, minimum: 1, maximum: 120 },
    ]
    const override: TimerOverride = {}
    for (const field of fields) {
      if (!field.value.trim()) continue
      const minutes = Number(field.value)
      if (!Number.isInteger(minutes) || minutes < field.minimum || minutes > field.maximum) {
        setDurationError(`Timer durations must be whole minutes from ${field.minimum} to ${field.maximum}.`)
        return
      }
      override[field.key] = minutes * 60
    }
    const effectiveShort = override.shortBreakSeconds ?? profile?.shortBreakSeconds ?? 5 * 60
    const effectiveLong = override.longBreakSeconds ?? profile?.longBreakSeconds ?? 15 * 60
    if (effectiveLong < effectiveShort) {
      setDurationError('The long break must be at least as long as the short break.')
      return
    }
    if (onRequestStart) onRequestStart(normalized, Object.keys(override).length ? override : undefined)
    else if (Object.keys(override).length) void timer.runAction('start', normalized, override)
    else void timer.runAction('start', normalized)
  }

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      setConfirmStop(false)
      stopTriggerRef.current?.focus()
    }
    if (event.key !== 'Tab') return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    const first = buttons[0]
    const last = buttons.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  function actionButton(action: TimerAction, label: string, primary = false, accessibleName = label) {
    return <button className={`button ${primary ? 'button-primary' : 'button-secondary'}`} type="button"
      aria-label={accessibleName} disabled={timer.pendingAction !== null || checkingProtection}
      onClick={() => action === 'start' ? startSession() : void timer.runAction(action)}>
      {checkingProtection && action === 'start' ? 'Checking blocking…' : timer.pendingAction === action ? 'Please wait…' : label}
    </button>
  }

  function stopButton() {
    return <button ref={stopTriggerRef} className="button button-quiet" type="button" disabled={timer.pendingAction !== null} onClick={() => setConfirmStop(true)}>Stop</button>
  }

  function renderSessionActions() {
    if (timer.isLoading && !session) return <span className="loading-copy" role="status">Connecting to your local session…</span>
    if (!session || session.state === 'IDLE' || session.state === 'COMPLETED' || session.state === 'ABANDONED') {
      return actionButton('start', 'Start session', true, session ? 'Start a new session' : 'Start focus session')
    }
    if (session.state === 'RUNNING') return <>{actionButton('pause', 'Pause session', true)}{stopButton()}</>
    if (session.state === 'PAUSED') return <>{actionButton('resume', 'Resume session', true)}{session.intervalType !== 'WORK' && actionButton('skipBreak', 'Skip break')}{stopButton()}</>
    if (isWaiting) return <>{actionButton('startNextInterval', 'Start next interval', true)}{session.intervalType !== 'WORK' && session.intervalState === 'PENDING' && actionButton('skipBreak', 'Skip break')}{stopButton()}</>
    return null
  }

  return <div className="overview-layout">
    <section className="overview-stats" aria-label="Today's focus summary">
      <article className="stat-card"><p>Focus time today</p><strong>{overviewLoading || overviewState?.error ? '—' : formatSummaryDuration(overview.focusSecondsToday)}</strong><small>{overviewState?.error ?? (overviewLoading ? 'Loading today’s summary…' : `${focusTimeDifferenceMinutes >= 0 ? '+' : ''}${focusTimeDifferenceMinutes} min compared to yesterday`)}</small></article>
      <article className="stat-card"><p>Working sessions completed</p><strong>{overviewLoading || overviewState?.error ? '—' : overview.completedSessionsToday}</strong><small>{overviewState?.error ? 'Summary unavailable' : 'Sessions completed today'}</small></article>
      <article className="stat-card"><p>Distractions blocked</p><strong>{overviewLoading || overviewState?.error ? '—' : overview.distractionsBlockedToday}</strong><small>{overviewState?.error ? 'Summary unavailable' : 'Blocked distractions today'}</small></article>
    </section>

    <div className="overview-columns">
      <section className="focus-panel" aria-label="Focus session setup">
        <div className="panel-title-row">
          <h2>Time to find your flow</h2>
          <span className="ready-badge">{timer.isLoading ? 'SYNCING' : statusLabel(session).toUpperCase()}</span>
        </div>
        <div className="focus-panel-body">
          <div className="timer-column">
            <div className="timer-art" style={ringStyle}>
              <img className="timer-dial" src="/figma/timer-dial.svg" width="236" height="236" alt="" />
              <span className="timer-stage">{session ? intervalLabel(session.intervalType).toUpperCase() : 'FOCUS SESSION'}</span>
              <span className="timer-display" role="timer" aria-label={`Time remaining ${formatTime(remaining)}`}>{formatTime(remaining)}</span>
              <span className="timer-caption">{timer.isLoading ? 'connecting to local session' : isRunning ? 'No rush. No distractions.' : isPaused ? 'Time paused' : isWaiting ? 'Ready when you are' : session ? statusLabel(session) : 'No rush. No distractions.'}</span>
            </div>
            {session && <div className="session-progress"><strong>{String(Math.max(1, Math.min(4, completedWorkIntervals(session) + (session.intervalType === 'WORK' ? 1 : 0)))).padStart(2, '0')}</strong><span>/ 04 until your long break</span></div>}
            {session && <span className="sr-only">{completedWorkIntervals(session)} work {completedWorkIntervals(session) === 1 ? 'interval' : 'intervals'} completed</span>}
            {session && <span className="sr-only">{intervalLabel(session.intervalType)}</span>}
            {!session && <span className="sr-only">Ready to focus</span>}
          </div>

          <div className="session-setup">
            <label className="field-label" htmlFor="project-name">What will you work on?</label>
            <input className="project-field" id="project-name" type="text" required maxLength={120}
              placeholder="Name your next project" value={projectName} disabled={!canEditProjectName}
              aria-invalid={projectNameError ? 'true' : undefined}
              aria-describedby={projectNameError ? 'project-name-error' : undefined}
              onChange={(event) => { setDraft((current) => ({ ...current, projectDraft: { sessionId: session?.sessionId ?? null, value: event.target.value } })); setProjectNameError('') }} />
            {projectNameError && <p className="field-error" id="project-name-error" role="alert">{projectNameError}</p>}
            <p className="field-label">Session duration</p>
            <div className="duration-options" aria-label="Session duration in minutes">
              <label className="duration-field">Work<input className="duration-option" type="number" min="1" max="180" step="1" inputMode="numeric" aria-label="Work duration in minutes" placeholder={String(Math.round((defaultProfile?.workSeconds ?? 25 * 60) / 60))} value={durations.work} onChange={(event) => { setDurationError(''); setDraft((current) => ({ ...current, durations: { ...current.durations, work: event.target.value } })) }} /></label>
              <label className="duration-field">Short<input className="duration-option" type="number" min="1" max="60" step="1" inputMode="numeric" aria-label="Short break duration in minutes" placeholder={String(Math.round((defaultProfile?.shortBreakSeconds ?? 5 * 60) / 60))} value={durations.short} onChange={(event) => { setDurationError(''); setDraft((current) => ({ ...current, durations: { ...current.durations, short: event.target.value } })) }} /></label>
              <label className="duration-field">Long<input className="duration-option" type="number" min="1" max="120" step="1" inputMode="numeric" aria-label="Long break duration in minutes" placeholder={String(Math.round((defaultProfile?.longBreakSeconds ?? 15 * 60) / 60))} value={durations.long} onChange={(event) => { setDurationError(''); setDraft((current) => ({ ...current, durations: { ...current.durations, long: event.target.value } })) }} /></label>
            </div>
            {durationError && <p className="field-error" role="alert">{durationError}</p>}
            <div className="session-meta">
              <div><p className="field-label">Session controls</p><p className="profile-summary">Choose a session interval.</p></div>
            </div>
            <div className="overview-actions">{renderSessionActions()}</div>
            {timer.error && <div className="error-message" role="alert"><span>{timer.error}</span><button type="button" className="retry-button" onClick={timer.retry}>Retry sync</button></div>}
          </div>
        </div>
      </section>

      <aside className="daily-goal-panel">
        <h2>Focus is a habit.</h2><p className="goal-intro">And you’re making room for it.</p>
        <p className="goal-label">DAILY GOAL</p>
        <div className="goal-total"><strong>{overviewLoading || overviewState?.error ? '—' : formatSummaryDuration(goalFocusSeconds)}</strong><span>/ {formatSummaryDuration(goalSeconds)}</span></div>
        <div className="goal-progress"><span style={{ width: `${dailyProgress}%` }} /></div>
        <p className="goal-complete">{dailyProgress}% complete</p>
        <p className="goal-remaining">{formatSummaryDuration(Math.max(0, goalSeconds - goalFocusSeconds))} left to reach your goal.</p>
        <p className="goal-copy">Every session counts. Go at your own pace.</p>
        <p className="goal-footer">Taking a break is progress, too.</p>
      </aside>
    </div>

    <section className="recent-panel">
      <div className="recent-heading"><h2>Recent sessions</h2><button className="text-action" type="button" onClick={onViewHistory}>View history <span aria-hidden="true">→</span></button></div>
      <div className="recent-table" role="table" aria-label="Recent focus sessions">
        <div className="recent-row recent-header" role="row"><span role="columnheader">PROJECT</span><span role="columnheader">DATE &amp; TIME</span><span role="columnheader">FOCUS TIME</span><span role="columnheader">STATUS</span></div>
        {recentHistory.loading && <div className="future-empty-state table-empty-state" role="status">Loading recent sessions…</div>}
        {recentHistory.error && <div className="history-inline-error" role="alert"><span>{recentHistory.error}</span><button type="button" className="retry-button" onClick={recentHistory.retry}>Retry</button></div>}
        {!recentHistory.loading && !recentHistory.error && recentHistory.data?.items.length === 0
          && <div className="future-empty-state table-empty-state" role="row">No sessions recorded yet.</div>}
        {!recentHistory.loading && !recentHistory.error && recentHistory.data?.items.map((entry) => <div className="recent-row" role="row" key={entry.sessionId}>
          <span role="cell">{entry.projectName}</span><span role="cell">{formatHistoryDateTime(entry.startedAt)}</span>
          <span role="cell">{formatFocusDuration(entry.actualFocusDurationSeconds)}</span>
          <span role="cell"><span className={`status-pill status-${entry.status.toLowerCase()}`}>{entry.status === 'COMPLETED' ? 'Completed' : 'Abandoned'}</span></span>
        </div>)}
      </div>
    </section>

    {confirmStop && <div className="dialog-backdrop"><div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="stop-title" aria-describedby="stop-description" onKeyDown={handleDialogKeyDown}>
      <span className="dialog-icon" aria-hidden="true">Ⅱ</span><h2 id="stop-title">Stop this session?</h2>
      <p id="stop-description">This ends your current session. Its final status is based on the focus time recorded by FocusDesktop.</p>
      <div className="dialog-actions"><button ref={cancelStopRef} className="button button-secondary" type="button" onClick={() => { setConfirmStop(false); stopTriggerRef.current?.focus() }}>Keep going</button>
        <button className="button button-danger" type="button" disabled={timer.pendingAction !== null} onClick={() => { setConfirmStop(false); void timer.runAction('stop') }}>{timer.pendingAction === 'stop' ? 'Stopping…' : 'Stop session'}</button></div>
    </div></div>}
  </div>
}
