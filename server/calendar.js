import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { isValidCalendarDate } from './dates.js'

function toEvent(document) {
  return {
    id: document._id.toString(),
    title: document.title,
    date: document.date,
    time: document.time,
  }
}

function readEvent(body) {
  const { title, date, time } = body ?? {}
  const cleanTitle = typeof title === 'string' ? title.trim() : ''

  if (!cleanTitle || cleanTitle.length > 100 ||
      !isValidCalendarDate(date) ||
      typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null
  }

  return { title: cleanTitle, date, time }
}

export function createCalendarRouter(events, tasks) {
  const router = Router()

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')

    if (!req.session.userId) {
      return res.status(401).json({ message: 'Please log in.' })
    }

    if (['POST', 'PUT'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ message: 'Send the event as JSON.' })
    }

    next()
  })

  router.param('eventId', (req, res, next, eventId) => {
    if (!/^[a-f0-9]{24}$/i.test(eventId)) {
      return res.status(400).json({ message: 'Invalid event ID.' })
    }

    req.eventFilter = {
      _id: new ObjectId(eventId),
      ownerId: req.session.userId,
    }

    next()
  })

  router.get('/', async (req, res) => {
    const { month } = req.query

    if (typeof month !== 'string' || !isValidCalendarDate(`${month}-01`)) {
      return res.status(400).json({ message: 'Provide a month in YYYY-MM format.' })
    }

    const ownerId = req.session.userId
    const monthRange = { $gte: `${month}-01`, $lte: `${month}-31` }

    const [eventDocuments, taskDocuments] = await Promise.all([
      events.find({ ownerId, date: monthRange })
        .sort({ date: 1, time: 1 })
        .toArray(),
      tasks.find({ ownerId, dueDate: monthRange })
        .project({ title: 1, dueDate: 1, completed: 1 })
        .sort({ dueDate: 1, title: 1 })
        .toArray(),
    ])

    res.json({
      events: eventDocuments.map(toEvent),
      tasks: taskDocuments.map((task) => ({
        id: task._id.toString(),
        title: task.title,
        dueDate: task.dueDate,
        completed: task.completed,
      })),
    })
  })

  router.post('/events', async (req, res) => {
    const fields = readEvent(req.body)

    if (!fields) {
      return res.status(400).json({
        message: 'Enter a title of 1–100 characters, a date, and a start time.',
      })
    }

    const document = { ...fields, ownerId: req.session.userId }
    const { insertedId } = await events.insertOne(document)

    res.status(201).json({ event: toEvent({ ...document, _id: insertedId }) })
  })

  router.put('/events/:eventId', async (req, res) => {
    const fields = readEvent(req.body)

    if (!fields) {
      return res.status(400).json({
        message: 'Enter a title of 1–100 characters, a date, and a start time.',
      })
    }

    const document = await events.findOneAndUpdate(
      req.eventFilter,
      { $set: fields },
      { returnDocument: 'after', includeResultMetadata: false },
    )

    if (!document) {
      return res.status(404).json({ message: 'Event not found.' })
    }

    res.json({ event: toEvent(document) })
  })

  router.delete('/events/:eventId', async (req, res) => {
    const result = await events.deleteOne(req.eventFilter)

    if (!result.deletedCount) {
      return res.status(404).json({ message: 'Event not found.' })
    }

    res.sendStatus(204)
  })

  return router
}