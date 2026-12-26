import { useEffect, useRef, useState } from 'react'
import './FocusSession.css'

async function focusRequest(path = '', { method = 'GET', data, signal } = {}) {
  const options = { method, signal }

  if (data !== undefined) {
    options.headers = { 'Content-Type': 'application/json' }
    options.body = JSON.stringify(data)
  }

  const response = await fetch(`/api/focus-sessions${path}`, options)

  if (response.status === 204) return null
  if (response.status === 401) {
    throw new Error('Your session expired. Refresh the page to log in again.')
  }

  const result = await response.json().catch(() => null)

  if (!response.ok || !result) {
    throw new Error(result?.message ?? 'Could not reach the Focus Sessions API.')
  }

  return result
}

async function taskRequest(signal) {
  const response = await fetch('/api/tasks', { signal })

  if (response.status === 401) {
    throw new Error('Your session expired. Refresh the page to log in again.')
  }

  const result = await response.json().catch(() => null)

  if (!response.ok || !result) {
    throw new Error(result?.message ?? 'Could not reach the Tasks API.')
  }

  return result.tasks
}

function formatClock(seconds) {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}

function formatDuration(seconds) {
  const wholeSeconds = Math.floor(seconds)
  const minutes = Math.floor(wholeSeconds / 60)

  if (minutes > 0) {
    return `${minutes} min${minutes === 1 ? '' : 's'}`
  }

  return `${wholeSeconds} sec${wholeSeconds === 1 ? '' : 's'}`
}

function formatSessionDate(value) {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function FocusSession({ onClose }) {
  const dialogRef = useRef(null)
  const mutationLock = useRef(false)
  const mutationRef = useRef(null)
  const [activeSession, setActiveSession] = useState(null)
  const [history, setHistory] = useState([])
  const [tasks, setTasks] = useState([])
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(0)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog?.open) dialog?.showModal()

    function closeOnBackdrop(event) {
      if (event.target === dialog) onClose()
    }

    dialog?.addEventListener('click', closeOnBackdrop)
    return () => dialog?.removeEventListener('click', closeOnBackdrop)
  }, [onClose])

  useEffect(() => {
    const controller = new AbortController()
    let mounted = true

    async function loadData() {
      try {
        const [sessionData, taskData] = await Promise.all([
          focusRequest('', { signal: controller.signal }),
          taskRequest(controller.signal),
        ])

        if (!mounted) return
        const clientAnchor = Date.now()
        setActiveSession(
          sessionData.activeSession
            ? { ...sessionData.activeSession, clientAnchor }
            : null,
        )
        setHistory(sessionData.sessions)
        setTasks(taskData.filter((task) => !task.completed))
        setNow(clientAnchor)
      } catch (loadError) {
        if (mounted && !controller.signal.aborted) setError(loadError.message)
      } finally {
        if (mounted) setLoading(false)
      }
    }

    loadData()
    return () => {
      mounted = false
      controller.abort()
    }
  }, [])

  const elapsedSeconds = activeSession
    ? Math.min(
      activeSession.durationSeconds,
      activeSession.elapsedSeconds + (
        activeSession.status === 'running'
          ? Math.max(0, now - activeSession.clientAnchor) / 1000
          : 0
      ),
    )
    : 0
  const remainingSeconds = activeSession
    ? Math.ceil(Math.max(0, activeSession.durationSeconds - elapsedSeconds))
    : 0

  useEffect(() => {
    if (!activeSession || activeSession.status !== 'running') return undefined

    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [activeSession])

  async function refreshData() {
    const [sessionData, taskData] = await Promise.all([
      focusRequest(),
      taskRequest(),
    ])

    const clientAnchor = Date.now()
    setActiveSession(
      sessionData.activeSession
        ? { ...sessionData.activeSession, clientAnchor }
        : null,
    )
    setHistory(sessionData.sessions)
    setTasks(taskData.filter((task) => !task.completed))
    setNow(clientAnchor)
  }

  async function mutate(path, data, successMessage) {
    if (mutationLock.current) return

    mutationLock.current = true
    setBusy(true)
    setError('')
    setNotice('')

    try {
      await focusRequest(path, { method: 'POST', data })
      await refreshData()
      if (successMessage) setNotice(successMessage)
    } catch (mutationError) {
      setError(mutationError.message)
      try {
        await refreshData()
      } catch (refreshError) {
        setError(refreshError.message)
      }
    } finally {
      mutationLock.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    mutationRef.current = mutate
  })

  useEffect(() => {
    if (
      activeSession?.status === 'running' &&
      remainingSeconds === 0
    ) {
      mutationRef.current?.(
        `/${activeSession.id}/finish`,
        {},
        'Lovely work. Your focus session is saved.',
      )
    }
  }, [activeSession, remainingSeconds])

  function startSession() {
    void mutate(
      '/',
      { taskId: selectedTaskId || null },
      'Your 25-minute focus session has started.',
    )
  }

  function handleAction(action) {
    if (!activeSession) return

    const messages = {
      pause: 'Your session is paused.',
      resume: 'Your session is back on.',
      finish: 'Lovely work. Your focus session is saved.',
    }
    void mutate(
      `/${activeSession.id}/${action}`,
      {},
      messages[action],
    )
  }

  function cancelSession() {
    if (!activeSession || !window.confirm('Cancel this focus session? It won’t be saved to your history.')) {
      return
    }

    void mutate(`/${activeSession.id}/cancel`, {}, 'Session cancelled.')
  }

  const progress = activeSession
    ? Math.min(100, (elapsedSeconds / activeSession.durationSeconds) * 100)
    : 0

  return (
    <dialog
      ref={dialogRef}
      className="focus-dialog"
      aria-labelledby="focus-heading"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="focus-panel">
        <header className="focus-panel-header">
          <div>
            <p className="focus-kicker">A little time for you</p>
            <h2 id="focus-heading">Focus session</h2>
          </div>
          <button
            className="focus-close"
            type="button"
            aria-label="Close focus session"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {error && <p className="focus-message" role="alert">{error}</p>}
        {notice && <p className="focus-message focus-notice" role="status">{notice}</p>}

        {loading ? (
          <p role="status">Getting your focus space ready…</p>
        ) : (
          <>
            {activeSession ? (
              <section className="focus-timer" aria-label="Active focus session">
                <p className="focus-timer-label">
                  {activeSession.status === 'paused' ? 'Paused' : 'You’re doing great'}
                </p>
                <p className="focus-clock" aria-live="off">
                  {formatClock(remainingSeconds)}
                </p>
                <div
                  className="focus-progress"
                  role="progressbar"
                  aria-label="Focus session progress"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={Math.floor(progress)}
                >
                  <span style={{ width: `${progress}%` }} />
                </div>
                <p className="focus-task-name">
                  {activeSession.taskTitle
                    ? `Working on: ${activeSession.taskTitle}`
                    : 'A little focused time, just for you'}
                </p>
                <div className="focus-actions">
                  {activeSession.status === 'running' ? (
                    <button type="button" onClick={() => handleAction('pause')} disabled={busy}>
                      Pause
                    </button>
                  ) : (
                    <button type="button" onClick={() => handleAction('resume')} disabled={busy}>
                      Resume
                    </button>
                  )}
                  <button
                    className="focus-primary"
                    type="button"
                    onClick={() => handleAction('finish')}
                    disabled={busy}
                  >
                    Finish session
                  </button>
                  <button type="button" onClick={cancelSession} disabled={busy}>
                    Cancel
                  </button>
                </div>
              </section>
            ) : (
              <section className="focus-start" aria-label="Start a focus session">
                <div className="focus-duration-badge">25 minutes</div>
                <p>One small step at a time. What would you like to focus on?</p>
                <label htmlFor="focus-task">Link to a task <span>(optional)</span></label>
                <select
                  id="focus-task"
                  value={selectedTaskId}
                  onChange={(event) => setSelectedTaskId(event.target.value)}
                  disabled={busy}
                >
                  <option value="">No task — just focus</option>
                  {tasks.map((task) => (
                    <option key={task.id} value={task.id}>{task.title}</option>
                  ))}
                </select>
                <button
                  className="focus-primary focus-start-button"
                  type="button"
                  onClick={startSession}
                  disabled={busy}
                >
                  Start focus session
                </button>
              </section>
            )}

            <section className="focus-history" aria-labelledby="focus-history-heading">
              <h3 id="focus-history-heading">Recent sessions</h3>
              {history.length === 0 ? (
                <p className="focus-empty">Your completed sessions will show up here.</p>
              ) : (
                <ul>
                  {history.map((session) => (
                    <li key={session.id}>
                      <span className="focus-history-mark" aria-hidden="true">✦</span>
                      <span className="focus-history-details">
                        <strong>{session.taskTitle || 'Study time'}</strong>
                        <small>{formatSessionDate(session.endedAt)}</small>
                      </span>
                      <span className="focus-history-duration">
                        {formatDuration(session.elapsedSeconds)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </dialog>
  )
}
