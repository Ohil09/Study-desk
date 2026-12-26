import express from 'express'
import session from 'express-session'
import MongoStore from 'connect-mongo'
import { MongoClient, ObjectId } from 'mongodb'
import * as argon2 from 'argon2'
import { createNotesRouter } from './notes.js'
import { createTasksRouter } from './tasks.js'
import { createCalendarRouter } from './calendar.js'
import { createFocusSessionsRouter } from './focus-sessions.js'
import { fileURLToPath } from 'node:url'


const { MONGODB_URI, SESSION_SECRET } = process.env

if (!MONGODB_URI || !SESSION_SECRET) {
  throw new Error('Set MONGODB_URI and SESSION_SECRET in server/.env')
}

const mongo = new MongoClient(MONGODB_URI, {
  serverSelectionTimeoutMS: 5000,
})
await mongo.connect()

const db = mongo.db('study_desk')
const users = db.collection('users')
const notes = db.collection('notes')
const tasks = db.collection('tasks')
const events = db.collection('events')
const focusSessions = db.collection('focusSessions')
await users.createIndex({ email: 1 }, { unique: true })
await focusSessions.createIndex({ activeOwnerId: 1 }, { unique: true, sparse: true })
await focusSessions.createIndex({ ownerId: 1, status: 1, endedAt: -1 })
const isProduction = process.env.NODE_ENV === 'production'

const app = express()
const cookieName = 'study_desk_session'
if (isProduction) {
  app.set('trust proxy', 1)
}

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: isProduction,
}

app.use(express.json({ limit: '32kb' }))

app.get('/api/health', (req, res) => {
  res.json({ ok: true })
})

app.use('/api/auth', (req, res, next) => {
  res.set('Cache-Control', 'no-store')

  if (req.method === 'POST' && !req.is('application/json')) {
    return res.status(415).json({ message: 'Send the request as JSON.' })
  }

  next()
})

app.use('/api', session({
  name: cookieName,
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({ client: mongo, dbName: 'study_desk' }),
  cookie: { ...cookieOptions, maxAge: 24 * 60 * 60 * 1000 },
}))

function readCredentials(body) {
  const { email, password } = body ?? {}

  return {
    email: typeof email === 'string' ? email.trim().toLowerCase() : '',
    password: typeof password === 'string' ? password : '',
  }
}

function profile(user) {
  return { id: user._id.toString(), name: user.name, email: user.email }
}

app.post('/api/auth/signup', async (req, res) => {
  const { email, password } = readCredentials(req.body)
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  const validEmail = email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

  if (!name || name.length > 80 || !validEmail ||
      password.length < 7 || password.length > 128) {
    return res.status(400).json({
      message: 'Enter a name up to 80 characters, a valid email, and a password of 7–128 characters.',
    })
  }

  const passwordHash = await argon2.hash(password)

  try {
    await users.insertOne({ name, email, passwordHash })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'That email already has an account.' })
    }
    throw error
  }

  res.status(201).json({ message: 'Account created. You can now log in.' })
})

app.post('/api/auth/login', async (req, res, next) => {
  const { email, password } = readCredentials(req.body)

  if (!email || !password || password.length > 128) {
    return res.status(400).json({ message: 'Enter your email and password.' })
  }

  const user = await users.findOne({ email })
  if (!user || !(await argon2.verify(user.passwordHash, password))) {
    return res.status(401).json({ message: 'Invalid email or password.' })
  }

  req.session.regenerate((error) => {
    if (error) return next(error)

    req.session.userId = user._id.toString()
    req.session.save((error) => {
      if (error) return next(error)
      res.json({ user: profile(user) })
    })
  })
})

app.get('/api/auth/me', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ message: 'Please log in.' })
  }

  const user = await users.findOne(
    { _id: new ObjectId(req.session.userId) },
    { projection: { name: 1, email: 1 } },
  )

  if (!user) {
    return res.status(401).json({ message: 'Please log in again.' })
  }

  res.json({ user: profile(user) })
})

app.post('/api/auth/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error)
    res.clearCookie(cookieName, cookieOptions)
    res.sendStatus(204)
  })
})
//Mount lines
app.use('/api/notes', createNotesRouter(notes))
app.use('/api/tasks', createTasksRouter(tasks))
app.use('/api/calendar', createCalendarRouter(events, tasks))
app.use('/api/focus-sessions', createFocusSessionsRouter(focusSessions, tasks))

if (isProduction) {
  const clientDist = fileURLToPath(new URL('../client/dist/', import.meta.url))
  const clientIndex = fileURLToPath(new URL('../client/dist/index.html', import.meta.url))

  app.use('/api', (req, res) => {
    res.status(404).json({ message: 'API route not found.' })
  })

  app.use(express.static(clientDist))

  app.get('/{*path}', (req, res, next) => {
    res.sendFile(clientIndex, (error) => {
      if (error) next(error)
    })
  })
}

app.use((error, req, res, next) => {
  if (error.status === 400 || error.status === 413) {
    return res.status(error.status).json({
      message: 'The request contains invalid or oversized JSON.',
    })
  }

  console.error(error)
  res.status(500).json({ message: 'Something went wrong on the server.' })
})

const port = Number(process.env.PORT ?? 3000)
const host = isProduction ? '0.0.0.0' : '127.0.0.1'

app.listen(port, host, () => {
  console.log(`Study Desk is listening on port ${port}`)
})