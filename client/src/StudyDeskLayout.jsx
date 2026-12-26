import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import FocusSession from './FocusSession'
import './StudyDeskLayout.css'

export default function StudyDeskLayout({ user, onLogout, busy, error }) {
  const profileRef = useRef(null)
  const { pathname } = useLocation()
  const [focusOpen, setFocusOpen] = useState(false)

  useEffect(() => {
    function closeOnOutsideClick(event) {
      const dropdown = profileRef.current

      if (dropdown?.open && !dropdown.contains(event.target)) {
        dropdown.open = false
      }
    }

    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [])

  function closeOnEscape(event) {
    if (event.key !== 'Escape' || !event.currentTarget.open) return

    event.preventDefault()
    event.currentTarget.open = false
    event.currentTarget.querySelector('summary')?.focus()
  }

  return (
    <div className="study-shell">
      <header className="study-header">
        <div className="study-header-inner">
          <Link className="study-brand" to="/notes">Study Desk</Link>

          <nav className="study-nav" aria-label="Main navigation">
            <NavLink to="/notes" end>Notes</NavLink>
            <NavLink to="/tasks" end>Tasks</NavLink>
            <NavLink to="/calendar" end>Calendar</NavLink>
          </nav>

          <button
            className="focus-launch"
            type="button"
            onClick={() => setFocusOpen(true)}
          >
            <span className="focus-launch-label">Start focus session</span>
            <span className="focus-launch-short">Focus</span>
          </button>

          <details
            key={pathname}
            ref={profileRef}
            className="study-profile"
            onKeyDown={closeOnEscape}
          >
            <summary>Profile</summary>
            <div className="study-profile-panel">
              <strong>{user.name}</strong>
              <p>{user.email}</p>
              <button type="button" onClick={onLogout} disabled={busy}>
                {busy ? 'Signing out…' : 'Log out'}
              </button>
            </div>
          </details>
        </div>
      </header>

      <main className="study-content">
        {error && <p role="alert">{error}</p>}
        <Outlet />
      </main>
      {focusOpen && <FocusSession onClose={() => setFocusOpen(false)} />}
    </div>
  )
}