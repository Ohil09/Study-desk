import { useEffect, useState } from 'react'
import NotesPage from './NotesPage'
import TasksPage from './TasksPage'
import CalendarPage from './CalendarPage'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import StudyDeskLayout from './StudyDeskLayout'


async function authRequest(action, body) {
  const options = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }

  const response = await fetch(`/api/auth/${action}`, options)

  if (action === 'me' && response.status === 401) return null
  if (response.status === 204) return null

  const data = await response.json().catch(() => null)

  if (!response.ok || !data) {
    throw new Error(data?.message ?? 'Could not reach the Study Desk API.')
  }

  return data
}

export default function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const [user, setUser] = useState(null)
  const [mode, setMode] = useState('login')
  const [checkingSession, setCheckingSession] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const isSignup = mode === 'signup'

  useEffect(() => {
    let active = true

    authRequest('me')
      .then((data) => {
        if (active) setUser(data?.user ?? null)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) setCheckingSession(false)
      })

    return () => { active = false }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))

    setBusy(true)
    setError('')
    setNotice('')

    try {
      const data = await authRequest(mode, fields)

      if (isSignup) {
        form.reset()
        setMode('login')
        setNotice(data.message)
      } else {
        setUser(data.user)
      }
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    setBusy(true)
    setError('')

    try {
      await authRequest('logout', {})
      setUser(null)
      navigate('/login', { replace: true })
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  if (checkingSession) return <p>Checking your session…</p>


  const loginForm = (
    <main className="auth-page">
      <h1>Study Desk</h1>
      <h2>{isSignup ? 'Create an account' : 'Log in'}</h2>

      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}

      <form key={mode} onSubmit={handleSubmit}>
        <fieldset disabled={busy}>
          {isSignup && (
            <p>
              <label>
                Name <input name="name" autoComplete="name" maxLength={80} required />
              </label>
            </p>
          )}
          <p>
            <label>
              Email <input name="email" type="email" autoComplete="username" required />
            </label>
          </p>
          <p>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                minLength={isSignup ? 7 : undefined}
                maxLength={128}
                required
              />
            </label>
          </p>
          {isSignup && <p>Use at least 7 characters.</p>}
          <button type="submit">{isSignup ? 'Sign up' : 'Log in'}</button>
        </fieldset>
      </form>

      <button
        disabled={busy}
        onClick={() => {
          setMode(isSignup ? 'login' : 'signup')
          setError('')
          setNotice('')
        }}
      >
        {isSignup ? 'Back to login' : 'Create an account'}
      </button>
    </main>
  )
  const requestedPage = location.state?.from
const returnTo = ['/notes', '/tasks', '/calendar'].includes(requestedPage)
  ? requestedPage
  : '/notes'

return (
  <Routes>
    <Route
      path="/login"
      element={user ? <Navigate to={returnTo} replace /> : loginForm}
    />

    <Route
      element={
        user ? (
          <StudyDeskLayout
            user={user}
            onLogout={handleLogout}
            busy={busy}
            error={error}
          />
        ) : (
          <Navigate to="/login" replace state={{ from: location.pathname }} />
        )
      }
    >
      <Route index element={<Navigate to="/notes" replace />} />
      <Route path="notes" element={<NotesPage />} />
      <Route path="tasks" element={<TasksPage />} />
      <Route path="calendar" element={<CalendarPage />} />
    </Route>

    <Route path="*" element={<Navigate to={user ? '/notes' : '/login'} replace />} />
  </Routes>
)
}