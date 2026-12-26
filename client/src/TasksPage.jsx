import { useEffect, useState } from 'react'

async function taskRequest(path = '', { method = 'GET', data, signal } = {}) {
  const options = { method, signal }

  if (data !== undefined) {
    options.headers = { 'Content-Type': 'application/json' }
    options.body = JSON.stringify(data)
  }

  const response = await fetch(`/api/tasks${path}`, options)

  if (response.status === 204) return null
  if (response.status === 401) {
    throw new Error('Your session expired. Refresh the page to log in again.')
  }

  const result = await response.json().catch(() => null)

  if (!response.ok || !result) {
    throw new Error(result?.message ?? 'Could not reach the Tasks API.')
  }

  return result
}

export default function TasksPage() {
  const [tasks, setTasks] = useState([])
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadTasks() {
      try {
        const data = await taskRequest('', { signal: controller.signal })
        if (!controller.signal.aborted) setTasks(data.tasks)
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadFailed(true)
          setError(error.message)
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadTasks()
    return () => controller.abort()
  }, [])

  function resetForm() {
    setEditingId(null)
    setTitle('')
    setDueDate('')
  }

  function startEditing(task) {
    setError('')
    setEditingId(task.id)
    setTitle(task.title)
    setDueDate(task.dueDate ?? '')
  }

  function replaceTask(updatedTask) {
    setTasks((current) => current.map((task) =>
      task.id === updatedTask.id ? updatedTask : task,
    ))
  }

  async function saveTask(event) {
    event.preventDefault()
    setBusy(true)
    setError('')

    const data = { title, dueDate: dueDate || null }

    try {
      if (editingId) {
        const { task } = await taskRequest(`/${editingId}`, { method: 'PATCH', data })
        replaceTask(task)
      } else {
        const { task } = await taskRequest('', { method: 'POST', data })
        setTasks((current) => [task, ...current])
      }

      resetForm()
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleTask(task) {
    setBusy(true)
    setError('')

    try {
      const result = await taskRequest(`/${task.id}`, {
        method: 'PATCH',
        data: { completed: !task.completed },
      })

      replaceTask(result.task)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function deleteTask(task) {
    if (!window.confirm(`Delete "${task.title}"?`)) return

    setBusy(true)
    setError('')

    try {
      await taskRequest(`/${task.id}`, { method: 'DELETE' })
      setTasks((current) => current.filter((item) => item.id !== task.id))
      if (editingId === task.id) resetForm()
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const groups = [
    { heading: 'Open tasks', items: tasks.filter((task) => !task.completed) },
    { heading: 'Completed tasks', items: tasks.filter((task) => task.completed) },
  ]

  return (
    <section aria-labelledby="tasks-heading">
      <h1 id="tasks-heading">Tasks</h1>
      {error && <p role="alert">{error}</p>}
      {loading && <p>Loading tasks…</p>}

      {!loading && !loadFailed && (
        <>
          <form onSubmit={saveTask}>
            <fieldset disabled={busy}>
              <legend>{editingId ? 'Edit task' : 'New task'}</legend>

              <p>
                <label>
                  Task title{' '}
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    maxLength={100}
                    required
                  />
                </label>
              </p>

              <p>
                <label>
                  Due date (optional){' '}
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(event) => setDueDate(event.target.value)}
                  />
                </label>
              </p>

              <button type="submit">
                {editingId ? 'Save changes' : 'Add task'}
              </button>
              {editingId && (
                <button type="button" onClick={resetForm}>Cancel</button>
              )}
            </fieldset>
          </form>

          {groups.map(({ heading, items }) => (
            <section key={heading}>
              <h2>{heading}</h2>
              {items.length === 0 ? (
                <p>No {heading.toLowerCase()}.</p>
              ) : (
                <ul>
                  {items.map((task) => (
                    <li key={task.id}>
                      <strong>{task.title}</strong>
                      {task.dueDate && (
                        <p>Due <time dateTime={task.dueDate}>{task.dueDate}</time></p>
                      )}
                      <button disabled={busy} onClick={() => toggleTask(task)}>
                        {task.completed ? 'Reopen' : 'Complete'}
                      </button>{' '}
                      <button disabled={busy} onClick={() => startEditing(task)}>Edit</button>{' '}
                      <button disabled={busy} onClick={() => deleteTask(task)}>Delete</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
    </section>
  )
}