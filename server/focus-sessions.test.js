import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import express from 'express'
import { ObjectId } from 'mongodb'
import { createFocusSessionsRouter } from './focus-sessions.js'

function clone(value) {
  if (value instanceof Date) return new Date(value)
  if (value instanceof ObjectId) return new ObjectId(value)
  if (Array.isArray(value)) return value.map(clone)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]))
  }
  return value
}

function matches(document, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    const actual = document[key]

    if (expected && typeof expected === 'object' && '$in' in expected) {
      return expected.$in.includes(actual)
    }
    if (actual instanceof ObjectId && expected instanceof ObjectId) {
      return actual.equals(expected)
    }
    if (actual instanceof Date && expected instanceof Date) {
      return actual.getTime() === expected.getTime()
    }
    return actual === expected
  })
}

class MemoryCollection {
  documents = []

  async findOne(filter) {
    const document = this.documents.find((item) => matches(item, filter))
    return document ? clone(document) : null
  }

  find(filter) {
    let results = this.documents.filter((item) => matches(item, filter)).map(clone)
    let limit = results.length

    return {
      sort(sortFields) {
        results.sort((left, right) => {
          for (const [field, direction] of Object.entries(sortFields)) {
            const difference = left[field] - right[field]
            if (difference) return difference * direction
          }
          return 0
        })
        return this
      },
      limit(value) {
        limit = value
        return this
      },
      async toArray() {
        return results.slice(0, limit)
      },
    }
  }

  async insertOne(document) {
    if (this.documents.some((item) => item.activeOwnerId === document.activeOwnerId)) {
      const error = new Error('Duplicate active owner.')
      error.code = 11000
      throw error
    }

    const inserted = { ...clone(document), _id: new ObjectId() }
    this.documents.push(inserted)
    return { insertedId: inserted._id }
  }

  async findOneAndUpdate(filter, update) {
    const document = this.documents.find((item) => matches(item, filter))
    if (!document) return null
    Object.assign(document, clone(update.$set))
    for (const key of Object.keys(update.$unset ?? {})) delete document[key]
    return clone(document)
  }

  async deleteOne(filter) {
    const index = this.documents.findIndex((item) => matches(item, filter))
    if (index < 0) return { deletedCount: 0 }
    this.documents.splice(index, 1)
    return { deletedCount: 1 }
  }
}

const sessions = new MemoryCollection()
const tasks = new MemoryCollection()
let server
let baseUrl

before(async () => {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.session = { userId: req.get('x-owner') || 'alice' }
    next()
  })
  app.use('/api/focus-sessions', createFocusSessionsRouter(sessions, tasks))
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}/api/focus-sessions`
})

beforeEach(() => {
  sessions.documents = []
  tasks.documents = []
})

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
})

async function request(path, { method = 'GET', body, owner = 'alice' } = {}) {
  const headers = { 'x-owner': owner }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  return {
    status: response.status,
    body: response.status === 204 ? null : await response.json(),
  }
}

test('focus sessions pause, resume, finish, and appear in history', async () => {
  const taskId = new ObjectId()
  tasks.documents.push({
    _id: taskId,
    ownerId: 'alice',
    title: 'Revise React',
    completed: false,
  })

  const started = await request('/', {
    method: 'POST',
    body: { taskId: taskId.toString() },
  })
  assert.equal(started.status, 201)
  assert.equal(started.body.session.taskTitle, 'Revise React')
  assert.equal(started.body.session.durationSeconds, 25 * 60)

  const sessionId = started.body.session.id
  assert.equal((await request(`/${sessionId}/pause`, { method: 'POST', body: {} })).status, 200)
  assert.equal((await request(`/${sessionId}/resume`, { method: 'POST', body: {} })).status, 200)
  assert.equal((await request(`/${sessionId}/finish`, { method: 'POST', body: {} })).status, 200)

  const history = await request('/')
  assert.equal(history.body.activeSession, null)
  assert.equal(history.body.sessions.length, 1)
  assert.equal(history.body.sessions[0].status, 'completed')
  assert.equal(history.body.sessions[0].taskTitle, 'Revise React')
})

test('active sessions are private and cannot be duplicated for an account', async () => {
  const started = await request('/', { method: 'POST', body: {} })
  assert.equal(started.status, 201)
  const sessionId = started.body.session.id

  assert.equal((await request('/', { method: 'POST', body: {} })).status, 409)
  assert.equal((await request('/', { owner: 'bob' })).body.activeSession, null)
  assert.equal(
    (await request(`/${sessionId}/pause`, { method: 'POST', body: {}, owner: 'bob' })).status,
    409,
  )
  assert.equal((await request(`/${sessionId}/cancel`, { method: 'POST', body: {} })).status, 204)
  assert.equal((await request('/')).body.sessions.length, 0)
})

test('only an owned, unfinished task can be linked', async () => {
  const taskId = new ObjectId()
  tasks.documents.push({
    _id: taskId,
    ownerId: 'bob',
    title: 'Private task',
    completed: false,
  })

  const response = await request('/', {
    method: 'POST',
    body: { taskId: taskId.toString() },
  })

  assert.equal(response.status, 400)
  assert.equal(sessions.documents.length, 0)
})
