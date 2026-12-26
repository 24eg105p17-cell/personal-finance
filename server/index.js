import express from 'express'
import cors from 'cors'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { get, put } from '@vercel/blob'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

dotenv.config()

const app = express()
const port = process.env.PORT || 3002
const jwtSecret = process.env.JWT_SECRET || (process.env.VERCEL ? '' : 'development-only-secret-change-me')
if (!jwtSecret) throw new Error('JWT_SECRET must be configured for Vercel deployments')
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataFile = path.join(__dirname, 'data.json')
const dataBlobName = 'finance-data.json'
const blobVersion = Symbol('blobVersion')
const blankFinance = () => ({ transactions: [], budgets: [], goals: [], investments: [], recurring: [], reminders: [], monthlyBudget: 30000 })

app.use(cors())
app.use(express.json({ limit: '1mb' }))

async function readData() {
  let serialized
  let blob
  if (process.env.VERCEL) {
    blob = await get(dataBlobName, { access: 'private' })
    if (blob) serialized = await new Response(blob.stream).text()
  } else {
    try {
      serialized = await fs.readFile(dataFile, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  const data = serialized ? JSON.parse(serialized) : {}
  data.users ||= []
  data.accounts ||= {}
  data.resetTokens ||= []
  if (blob) Object.defineProperty(data, blobVersion, { value: blob.blob.etag })
  return data
}

async function writeData(data) {
  if (process.env.VERCEL) {
    const options = {
      access: 'private',
      allowOverwrite: true,
      contentType: 'application/json',
    }
    if (data[blobVersion]) options.ifMatch = data[blobVersion]
    await put(dataBlobName, JSON.stringify(data, null, 2), options)
    return
  }
  await fs.writeFile(dataFile, JSON.stringify(data, null, 2))
}

function auth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (!token) return res.status(401).json({ message: 'Authentication required' })
  try {
    req.user = jwt.verify(token, jwtSecret)
  } catch {
    return res.status(401).json({ message: 'Invalid or expired session' })
  }
  next()
}

function accountFor(data, userId) {
  const key = String(userId)
  if (!data.accounts[key]) {
    const finance = blankFinance()
    if (data.users[0] && String(data.users[0].id) === key) {
      finance.transactions = (data.transactions || []).map((transaction) => ({ ...transaction }))
    }
    data.accounts[key] = finance
  }
  return data.accounts[key]
}

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body
  if (!name?.trim() || !email?.trim() || typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ message: 'Name, valid email, and a password of at least 8 characters are required' })
  }
  const data = await readData()
  if (data.users.some((user) => user.email === email.trim().toLowerCase())) {
    return res.status(409).json({ message: 'An account already exists for this email' })
  }
  const user = { id: Date.now(), name: name.trim(), email: email.trim().toLowerCase(), password: await bcrypt.hash(password, 10) }
  data.users.push(user)
  data.accounts[String(user.id)] = blankFinance()
  await writeData(data)
  const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, jwtSecret, { expiresIn: '7d' })
  res.status(201).json({ token, user: { id: user.id, name: user.name, email: user.email } })
})

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body
  const data = await readData()
  const user = data.users.find((item) => item.email === email?.trim().toLowerCase())
  if (!user || !(await bcrypt.compare(password || '', user.password))) {
    return res.status(401).json({ message: 'Invalid email or password' })
  }
  const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, jwtSecret, { expiresIn: '7d' })
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } })
})

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = req.body.email?.trim().toLowerCase()
  const data = await readData()
  const user = data.users.find((item) => item.email === email)
  if (user) {
    const rawToken = crypto.randomBytes(32).toString('hex')
    data.resetTokens = data.resetTokens.filter((entry) => entry.userId !== user.id)
    data.resetTokens.push({ userId: user.id, tokenHash: crypto.createHash('sha256').update(rawToken).digest('hex'), expiresAt: Date.now() + 15 * 60 * 1000 })
    await writeData(data)
    const appOrigin = process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:5173')
    const resetUrl = new URL('/', appOrigin)
    resetUrl.searchParams.set('reset', rawToken)
    console.info(`Password reset link for ${user.email} (expires in 15 minutes): ${resetUrl}`)
  }
  res.json({ message: 'If an account exists for that email, password reset instructions have been created.' })
})

app.post('/api/auth/reset-password', async (req, res) => {
  const { token, password } = req.body
  if (typeof token !== 'string' || typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ message: 'A valid reset token and password of at least 8 characters are required' })
  }
  const data = await readData()
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
  const index = data.resetTokens.findIndex((entry) => entry.tokenHash === tokenHash && entry.expiresAt > Date.now())
  if (index < 0) return res.status(400).json({ message: 'Reset link is invalid or expired. Request a new one.' })
  const user = data.users.find((entry) => entry.id === data.resetTokens[index].userId)
  if (!user) return res.status(400).json({ message: 'Reset link is invalid or expired. Request a new one.' })
  user.password = await bcrypt.hash(password, 10)
  data.resetTokens = data.resetTokens.filter((_, tokenIndex) => tokenIndex !== index && _.userId !== user.id)
  await writeData(data)
  res.json({ message: 'Password reset successfully. You can now sign in.' })
})

app.put('/api/auth/profile', auth, async (req, res) => {
  const { name, email } = req.body
  if (!name?.trim() || !email?.trim()) return res.status(400).json({ message: 'Name and email are required' })
  const data = await readData()
  const user = data.users.find((entry) => String(entry.id) === String(req.user.id))
  if (!user) return res.status(404).json({ message: 'Account not found' })
  const normalizedEmail = email.trim().toLowerCase()
  if (data.users.some((entry) => entry.id !== user.id && entry.email === normalizedEmail)) {
    return res.status(409).json({ message: 'That email address is already in use' })
  }
  user.name = name.trim()
  user.email = normalizedEmail
  await writeData(data)
  res.json({ user: { id: user.id, name: user.name, email: user.email } })
})

app.put('/api/auth/password', auth, async (req, res) => {
  const { currentPassword, password } = req.body
  if (typeof password !== 'string' || password.length < 8) return res.status(400).json({ message: 'New password must be at least 8 characters' })
  const data = await readData()
  const user = data.users.find((entry) => String(entry.id) === String(req.user.id))
  if (!user || !(await bcrypt.compare(currentPassword || '', user.password))) {
    return res.status(401).json({ message: 'Current password is incorrect' })
  }
  user.password = await bcrypt.hash(password, 10)
  data.resetTokens = data.resetTokens.filter((entry) => entry.userId !== user.id)
  await writeData(data)
  res.json({ message: 'Password updated' })
})

app.get('/api/finance', auth, async (req, res) => {
  const data = await readData()
  const finance = accountFor(data, req.user.id)
  await writeData(data)
  res.json({ finance })
})

app.put('/api/finance', auth, async (req, res) => {
  const data = await readData()
  const allowed = ['transactions', 'budgets', 'goals', 'investments', 'recurring', 'reminders']
  const submitted = req.body
  if (!submitted || typeof submitted !== 'object' || allowed.some((key) => key in submitted && !Array.isArray(submitted[key]))) {
    return res.status(400).json({ message: 'Finance data must contain valid item lists' })
  }
  const finance = accountFor(data, req.user.id)
  for (const key of allowed) {
    if (Array.isArray(submitted[key])) finance[key] = submitted[key]
  }
  if ('monthlyBudget' in submitted) {
    const budget = Number(submitted.monthlyBudget)
    if (!Number.isFinite(budget) || budget < 0) return res.status(400).json({ message: 'Monthly budget must be a non-negative number' })
    finance.monthlyBudget = budget
  }
  await writeData(data)
  res.json({ finance })
})

app.get('/api/transactions', auth, async (req, res) => {
  const data = await readData()
  res.json({ transactions: accountFor(data, req.user.id).transactions })
})

app.post('/api/transactions', auth, async (req, res) => {
  const { name, category, date, amount, type } = req.body
  if (!name || !category || !date || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !['income', 'expense'].includes(type)) {
    return res.status(400).json({ message: 'Valid transaction fields are required' })
  }
  const data = await readData()
  const transaction = { id: `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, name, category, date, amount: Number(amount), type }
  accountFor(data, req.user.id).transactions.unshift(transaction)
  await writeData(data)
  res.status(201).json({ transaction })
})

app.use((error, _req, res, next) => {
  console.error('API request failed:', error)
  if (res.headersSent) return next(error)
  if (error?.name === 'BlobPreconditionFailedError') {
    return res.status(409).json({ message: 'Finance data changed in another request. Please retry.' })
  }
  res.status(500).json({ message: 'An unexpected server error occurred.' })
})

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Personal finance API listening on http://localhost:${port}`)
  })
}

export { app }
