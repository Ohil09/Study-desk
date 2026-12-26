import { useEffect, useState } from 'react'

async function notesRequest(path = '', options = {}) {
  const response = await fetch(`/api/notes${path}`, options)

  if (response.status === 204) return null

  const data = await response.json().catch(() => null)

  if (response.status === 401) {
    throw new Error('Your session expired. Refresh the page to log in again.')
  }

  if (!response.ok || !data) {
    throw new Error(data?.message ?? 'Could not reach the Notes API.')
  }

  return data
}

export default function NotesPage() {
  const [notes, setNotes] = useState([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadNotes() {
      try {
        const data = await notesRequest('', { signal: controller.signal })
        if (!controller.signal.aborted) setNotes(data.notes)
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadFailed(true)
          setError(error.message)
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadNotes()
    return () => controller.abort()
  }, [])

  function resetForm() {
    setEditingId(null)
    setTitle('')
    setBody('')
  }

  function startEditing(note) {
    setError('')
    setEditingId(note.id)
    setTitle(note.title)
    setBody(note.body)
  }

  async function saveNote(event) {
    event.preventDefault()
    setBusy(true)
    setError('')

    try {
      const { note } = await notesRequest(editingId ? `/${editingId}` : '', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, body }),
      })

      setNotes((current) => [note, ...current.filter((item) => item.id !== note.id)])
      resetForm()
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function deleteNote(note) {
    if (!window.confirm(`Delete "${note.title}"?`)) return

    setBusy(true)
    setError('')

    try {
      await notesRequest(`/${note.id}`, { method: 'DELETE' })
      setNotes((current) => current.filter((item) => item.id !== note.id))
      if (editingId === note.id) resetForm()
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="notes-heading">
      <h1 id="notes-heading">Notes</h1>

      {error && <p role="alert">{error}</p>}
      {loading && <p>Loading notes…</p>}

      {!loading && !loadFailed && (
        <>
          <form onSubmit={saveNote}>
            <fieldset disabled={busy}>
              <legend>{editingId ? 'Edit note' : 'New note'}</legend>
              <p>
                <label>
                  Title{' '}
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
                  Note{' '}
                  <textarea
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    maxLength={4000}
                    rows={6}
                    required
                  />
                </label>
              </p>
              <button type="submit">
                {editingId ? 'Save changes' : 'Add note'}
              </button>
              {editingId && (
                <button type="button" onClick={resetForm}>Cancel</button>
              )}
            </fieldset>
          </form>

          {notes.length === 0 && <p>No notes yet. Add your first note above.</p>}

          {notes.map((note) => (
            <article key={note.id}>
              <h2>{note.title}</h2>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {note.body}
              </p>
              <button onClick={() => startEditing(note)} disabled={busy}>Edit</button>
              <button onClick={() => deleteNote(note)} disabled={busy}>Delete</button>
            </article>
          ))}
        </>
      )}
    </section>
  )
}