import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { isValidCalendarDate } from './dates.js'

function toTask(document) {
  return {
    id: document._id.toString(),
    title: document.title,
    dueDate: document.dueDate,
    completed: document.completed,
  }
}

function isValidDueDate(value) {
  return value === null || isValidCalendarDate(value)
}

function readTaskChanges(body) {
  const changes = {}

  if (Object.hasOwn(body, 'title')) {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title || title.length > 100) return null
    changes.title = title
  }

  if (Object.hasOwn(body, 'dueDate')) {
    if (!isValidDueDate(body.dueDate)) return null
    changes.dueDate = body.dueDate
  }

  if (Object.hasOwn(body, 'completed')) {
    if (typeof body.completed !== 'boolean') return null
    changes.completed = body.completed
  }

  return changes
}

export function createTasksRouter(tasks) {
  const router = Router()

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')

    if (!req.session.userId) {
      return res.status(401).json({ message: 'Please log in.' })
    }

    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ message: 'Send the task as JSON.' })
    }

    next()
  })

  router.param('taskId', (req, res, next, taskId) => {
    if (!/^[a-f0-9]{24}$/i.test(taskId)) {
      return res.status(400).json({ message: 'Invalid task ID.' })
    }

    req.taskFilter = {
      _id: new ObjectId(taskId),
      ownerId: req.session.userId,
    }

    next()
  })

  router.get('/', async (req, res) => {
    const documents = await tasks
      .find({ ownerId: req.session.userId })
      .sort({ createdAt: -1, _id: -1 })
      .toArray()

    res.json({ tasks: documents.map(toTask) })
  })

  router.post('/', async (req, res) => {
    const fields = readTaskChanges({
      title: req.body?.title,
      dueDate: req.body?.dueDate ?? null,
    })

    if (!fields) {
      return res.status(400).json({
        message: 'Enter a title of 1–100 characters and a valid due date or leave the date blank.',
      })
    }

    const document = {
      ...fields,
      completed: false,
      ownerId: req.session.userId,
      createdAt: new Date(),
    }

    const { insertedId } = await tasks.insertOne(document)
    res.status(201).json({ task: toTask({ ...document, _id: insertedId }) })
  })

  router.patch('/:taskId', async (req, res) => {
    const changes = readTaskChanges(req.body ?? {})

    if (!changes || Object.keys(changes).length === 0) {
      return res.status(400).json({
        message: 'Provide a valid title, due date, or completion status.',
      })
    }

    const document = await tasks.findOneAndUpdate(
      req.taskFilter,
      { $set: changes },
      { returnDocument: 'after', includeResultMetadata: false },
    )

    if (!document) {
      return res.status(404).json({ message: 'Task not found.' })
    }

    res.json({ task: toTask(document) })
  })

  router.delete('/:taskId', async (req, res) => {
    const result = await tasks.deleteOne(req.taskFilter)

    if (result.deletedCount === 0) {
      return res.status(404).json({ message: 'Task not found.' })
    }

    res.sendStatus(204)
  })

  return router
}