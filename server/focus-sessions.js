import { Router } from 'express'
import { ObjectId } from 'mongodb'

const SESSION_LENGTH_SECONDS = 25 * 60
const HISTORY_LIMIT = 50

function getElapsedSeconds(document, now) {
  const runningSeconds = document.status === 'running' && document.resumedAt
    ? Math.max(0, (now.getTime() - document.resumedAt.getTime()) / 1000)
    : 0

  return Math.min(
    document.durationSeconds,
    Math.max(0, document.elapsedSeconds + runningSeconds),
  )
}

function toSession(document, now) {
  return {
    id: document._id.toString(),
    status: document.status,
    taskId: document.taskId?.toString() ?? null,
    taskTitle: document.taskTitle,
    durationSeconds: document.durationSeconds,
    elapsedSeconds: getElapsedSeconds(document, now),
    startedAt: document.startedAt.toISOString(),
    endedAt: document.endedAt?.toISOString() ?? null,
  }
}

function isConflict(error) {
  return error.code === 11000
}

export function createFocusSessionsRouter(sessions, tasks) {
  const router = Router()

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')

    if (!req.session.userId) {
      return res.status(401).json({ message: 'Please log in.' })
    }

    if (req.method === 'POST' && !req.is('application/json')) {
      return res.status(415).json({ message: 'Send the request as JSON.' })
    }

    next()
  })

  router.param('sessionId', (req, res, next, sessionId) => {
    if (!/^[a-f0-9]{24}$/i.test(sessionId)) {
      return res.status(400).json({ message: 'Invalid focus session ID.' })
    }

    req.focusSessionId = new ObjectId(sessionId)
    next()
  })

  router.get('/', async (req, res) => {
    const ownerId = req.session.userId
    const now = new Date()
    const [active, history] = await Promise.all([
      sessions.findOne({ ownerId, activeOwnerId: ownerId }),
      sessions
        .find({ ownerId, status: 'completed' })
        .sort({ endedAt: -1, _id: -1 })
        .limit(HISTORY_LIMIT)
        .toArray(),
    ])

    res.json({
      activeSession: active ? toSession(active, now) : null,
      sessions: history.map((document) => toSession(document, now)),
    })
  })

  router.post('/', async (req, res) => {
    const ownerId = req.session.userId
    const taskId = req.body?.taskId
    let task = null

    if (taskId !== undefined && taskId !== null) {
      if (typeof taskId !== 'string' || !/^[a-f0-9]{24}$/i.test(taskId)) {
        return res.status(400).json({ message: 'Choose a valid task or no task.' })
      }

      task = await tasks.findOne({
        _id: new ObjectId(taskId),
        ownerId,
        completed: false,
      })

      if (!task) {
        return res.status(400).json({ message: 'That task is no longer available.' })
      }
    }

    const now = new Date()
    const document = {
      ownerId,
      activeOwnerId: ownerId,
      status: 'running',
      taskId: task?._id ?? null,
      taskTitle: task?.title ?? null,
      durationSeconds: SESSION_LENGTH_SECONDS,
      elapsedSeconds: 0,
      startedAt: now,
      resumedAt: now,
      endedAt: null,
    }

    try {
      const { insertedId } = await sessions.insertOne(document)
      return res.status(201).json({
        session: toSession({ ...document, _id: insertedId }, now),
      })
    } catch (error) {
      if (isConflict(error)) {
        return res.status(409).json({ message: 'You already have an active focus session.' })
      }
      throw error
    }
  })

  router.post('/:sessionId/pause', async (req, res) => {
    const ownerId = req.session.userId
    const activeFilter = {
      _id: req.focusSessionId,
      ownerId,
      activeOwnerId: ownerId,
      status: 'running',
    }
    const current = await sessions.findOne(activeFilter)

    if (!current) {
      return res.status(409).json({ message: 'This focus session is no longer running.' })
    }

    const now = new Date()
    const session = await sessions.findOneAndUpdate(
      { ...activeFilter, resumedAt: current.resumedAt },
      {
        $set: {
          status: 'paused',
          elapsedSeconds: getElapsedSeconds(current, now),
          resumedAt: null,
        },
      },
      { returnDocument: 'after', includeResultMetadata: false },
    )

    if (!session) {
      return res.status(409).json({ message: 'This focus session changed in another tab.' })
    }

    res.json({ session: toSession(session, now) })
  })

  router.post('/:sessionId/resume', async (req, res) => {
    const ownerId = req.session.userId
    const now = new Date()
    const session = await sessions.findOneAndUpdate(
      {
        _id: req.focusSessionId,
        ownerId,
        activeOwnerId: ownerId,
        status: 'paused',
      },
      { $set: { status: 'running', resumedAt: now } },
      { returnDocument: 'after', includeResultMetadata: false },
    )

    if (!session) {
      return res.status(409).json({ message: 'This focus session is no longer paused.' })
    }

    res.json({ session: toSession(session, now) })
  })

  router.post('/:sessionId/finish', async (req, res) => {
    const ownerId = req.session.userId
    const activeFilter = {
      _id: req.focusSessionId,
      ownerId,
      activeOwnerId: ownerId,
      status: { $in: ['running', 'paused'] },
    }
    const current = await sessions.findOne(activeFilter)

    if (!current) {
      return res.status(409).json({ message: 'This focus session is no longer active.' })
    }

    const now = new Date()
    const session = await sessions.findOneAndUpdate(
      {
        ...activeFilter,
        status: current.status,
        resumedAt: current.resumedAt,
      },
      {
        $set: {
          status: 'completed',
          elapsedSeconds: getElapsedSeconds(current, now),
          endedAt: now,
        },
        $unset: { activeOwnerId: '' },
      },
      { returnDocument: 'after', includeResultMetadata: false },
    )

    if (!session) {
      return res.status(409).json({ message: 'This focus session changed in another tab.' })
    }

    res.json({ session: toSession(session, now) })
  })

  router.post('/:sessionId/cancel', async (req, res) => {
    const result = await sessions.deleteOne({
      _id: req.focusSessionId,
      ownerId: req.session.userId,
      activeOwnerId: req.session.userId,
      status: { $in: ['running', 'paused'] },
    })

    if (result.deletedCount === 0) {
      return res.status(409).json({ message: 'This focus session is no longer active.' })
    }

    res.sendStatus(204)
  })

  return router
}
