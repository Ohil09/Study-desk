import { Router } from 'express'
import { ObjectId } from 'mongodb'

function toNote(document) {
  return {
    id: document._id.toString(),
    title: document.title,
    body: document.body,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  }
}

export function createNotesRouter(notes) {
  const router = Router()

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')

    if (!req.session.userId) {
      return res.status(401).json({ message: 'Please log in.' })
    }

    next()
  })

  function validateNote(req, res, next) {
    if (!req.is('application/json')) {
      return res.status(415).json({ message: 'Send the note as JSON.' })
    }

    const { title, body } = req.body ?? {}

    if (typeof title !== 'string' || !title.trim() || title.trim().length > 100) {
      return res.status(400).json({ message: 'Enter a title of 1–100 characters.' })
    }

    if (typeof body !== 'string' || !body.trim() || body.length > 4000) {
      return res.status(400).json({ message: 'Enter a note body of 1–4,000 characters.' })
    }

    req.noteFields = { title: title.trim(), body: body.trim() }
    next()
  }

  router.param('noteId', (req, res, next, noteId) => {
    if (!/^[a-f0-9]{24}$/i.test(noteId)) {
      return res.status(400).json({ message: 'Invalid note ID.' })
    }

    req.noteFilter = {
      _id: new ObjectId(noteId),
      ownerId: req.session.userId,
    }

    next()
  })

  router.get('/', async (req, res) => {
    const documents = await notes
      .find({ ownerId: req.session.userId })
      .sort({ updatedAt: -1, _id: -1 })
      .toArray()

    res.json({ notes: documents.map(toNote) })
  })

  router.post('/', validateNote, async (req, res) => {
    const now = new Date()
    const document = {
      ...req.noteFields,
      ownerId: req.session.userId,
      createdAt: now,
      updatedAt: now,
    }

    const { insertedId } = await notes.insertOne(document)
    res.status(201).json({ note: toNote({ ...document, _id: insertedId }) })
  })

  router.put('/:noteId', validateNote, async (req, res) => {
    const document = await notes.findOneAndUpdate(
      req.noteFilter,
      { $set: { ...req.noteFields, updatedAt: new Date() } },
      { returnDocument: 'after', includeResultMetadata: false },
    )

    if (!document) {
      return res.status(404).json({ message: 'Note not found.' })
    }

    res.json({ note: toNote(document) })
  })

  router.delete('/:noteId', async (req, res) => {
    const result = await notes.deleteOne(req.noteFilter)

    if (result.deletedCount === 0) {
      return res.status(404).json({ message: 'Note not found.' })
    }

    res.sendStatus(204)
  })

  return router
}