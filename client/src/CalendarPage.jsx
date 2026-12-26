import { useEffect, useState } from 'react'
import './CalendarPage.css'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const emptyDraft = { title: '', date: null, time: '' }

function toDateKey(date) {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

async function calendarRequest(path, { method = 'GET', data, signal } = {}) {
  const options = { method, signal }

  if (data !== undefined) {
    options.headers = { 'Content-Type': 'application/json' }
    options.body = JSON.stringify(data)
  }

  const response = await fetch(`/api/calendar${path}`, options)

  if (response.status === 204) return null
  if (response.status === 401) {
    throw new Error('Your session expired. Refresh the page to log in again.')
  }

  const result = await response.json().catch(() => null)

  if (!response.ok || !result) {
    throw new Error(result?.message ?? 'Could not reach the Calendar API.')
  }

  return result
}

export default function CalendarPage() {
  const [selectedDay, setSelectedDay] = useState(() => toDateKey(new Date()))
  const [draft, setDraft] = useState(emptyDraft)
  const [editingId, setEditingId] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  const month = selectedDay.slice(0, 7)
  const requestKey = `${month}/${refresh}`

  useEffect(() => {
    const controller = new AbortController()

    async function loadMonth() {
      try {
        const data = await calendarRequest(`?month=${month}`, {
          signal: controller.signal,
        })

        if (!controller.signal.aborted) setResult({ requestKey, data })
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ requestKey, error: error.message })
        }
      }
    }

    loadMonth()
    return () => controller.abort()
  }, [month, requestKey])

  const current = result?.requestKey === requestKey ? result : null
  const events = current?.data?.events ?? []
  const tasks = current?.data?.tasks ?? []
  const dayEvents = events.filter((event) => event.date === selectedDay)
  const dayTasks = tasks.filter((task) => task.dueDate === selectedDay)

  const firstDay = new Date(`${month}-01T12:00:00`)
  const lastDay = new Date(firstDay)
  lastDay.setMonth(lastDay.getMonth() + 1, 0)
  const monthLabel = firstDay.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  })

  function selectDay(day) {
    setSelectedDay(day)
    setEditingId(null)
    setDraft(emptyDraft)
    setActionError('')
  }

  function moveMonth(amount) {
    const next = new Date(firstDay)
    next.setMonth(next.getMonth() + amount)
    selectDay(toDateKey(next))
  }

  function startEditing(event) {
    setEditingId(event.id)
    setDraft({ title: event.title, date: event.date, time: event.time })
    setActionError('')
  }

  async function saveEvent(event) {
    event.preventDefault()
    setBusy(true)
    setActionError('')

    try {
      const { event: saved } = await calendarRequest(
        editingId ? `/events/${editingId}` : '/events',
        {
          method: editingId ? 'PUT' : 'POST',
          data: { ...draft, date: draft.date ?? selectedDay },
        },
      )

      selectDay(saved.date)
      setRefresh((value) => value + 1)
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function deleteEvent(event) {
    if (!window.confirm(`Delete "${event.title}"?`)) return

    setBusy(true)
    setActionError('')

    try {
      await calendarRequest(`/events/${event.id}`, { method: 'DELETE' })
      if (editingId === event.id) selectDay(selectedDay)
      setRefresh((value) => value + 1)
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="calendar-heading">
      <h1 id="calendar-heading">Calendar</h1>

      <div className="calendar-toolbar">
        <button disabled={busy} onClick={() => moveMonth(-1)}>Previous month</button>
        <h2 aria-live="polite">{monthLabel}</h2>
        <button disabled={busy} onClick={() => moveMonth(1)}>Next month</button>
      </div>

      <div className="calendar-grid">
        {weekdays.map((day) => <strong key={day}>{day}</strong>)}

        {Array.from({ length: firstDay.getDay() }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}

        {Array.from({ length: lastDay.getDate() }, (_, index) => {
          const day = index + 1
          const date = `${month}-${String(day).padStart(2, '0')}`
          const eventCount = events.filter((event) => event.date === date).length
          const taskCount = tasks.filter((task) => task.dueDate === date).length

          return (
            <button
              key={date}
              className="calendar-day"
              aria-pressed={date === selectedDay}
              disabled={busy}
              onClick={() => selectDay(date)}
            >
              <span>{day}</span>
              {eventCount > 0 && <small className="calendar-events">{eventCount} evt</small>}
              {taskCount > 0 && <small className="calendar-tasks">{taskCount} task</small>}
            </button>
          )
        })}
      </div>

      {!current && <p role="status">Loading calendar…</p>}
      {current?.error && (
        <p role="alert">
          {current.error}{' '}
          <button onClick={() => setRefresh((value) => value + 1)}>Retry</button>
        </p>
      )}
      {actionError && <p role="alert">{actionError}</p>}

      {current?.data && (
        <section aria-labelledby="day-heading">
          <h2 id="day-heading">{selectedDay}</h2>

          <h3>Events</h3>
          {dayEvents.length === 0 ? <p>No events scheduled.</p> : (
            <ul>
              {dayEvents.map((event) => (
                <li key={event.id}>
                  <time dateTime={event.time}>{event.time}</time> {event.title}{' '}
                  <button disabled={busy} onClick={() => startEditing(event)}>Edit</button>{' '}
                  <button disabled={busy} onClick={() => deleteEvent(event)}>Delete</button>
                </li>
              ))}
            </ul>
          )}

          <h3>Task deadlines</h3>
          {dayTasks.length === 0 ? <p>No tasks due.</p> : (
            <ul>
              {dayTasks.map((task) => (
                <li key={task.id}>
                  {task.title}{task.completed && ' (completed)'}
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={saveEvent}>
            <fieldset disabled={busy}>
              <legend>{editingId ? 'Edit event' : 'New event'}</legend>
              <p>
                <label>
                  Title{' '}
                  <input
                    required
                    maxLength={100}
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                </label>
              </p>
              <p>
                <label>
                  Date{' '}
                  <input
                    type="date"
                    required
                    value={draft.date ?? selectedDay}
                    onChange={(event) => setDraft({ ...draft, date: event.target.value })}
                  />
                </label>
              </p>
              <p>
                <label>
                  Start time{' '}
                  <input
                    type="time"
                    required
                    value={draft.time}
                    onChange={(event) => setDraft({ ...draft, time: event.target.value })}
                  />
                </label>
              </p>
              <button type="submit">{editingId ? 'Save changes' : 'Add event'}</button>
              {editingId && (
                <button type="button" onClick={() => selectDay(selectedDay)}>Cancel</button>
              )}
            </fieldset>
          </form>
        </section>
      )}
    </section>
  )
}