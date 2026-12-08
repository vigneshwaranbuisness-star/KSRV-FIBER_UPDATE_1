import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasUsablePasswordHash } from './password.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SECRET_FILE = path.join(__dirname, 'data', '.secret')
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7 // 7 days
const MIN_SECRET_LENGTH = 32

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'passwordSalt',
  'passwordResetToken',
  'passwordResetTokenHash',
  'passwordSetupToken',
  'passwordSetupTokenHash',
  'passwordSetupExpiresAt',
  'setupToken',
  'setupTokenHash',
  'currentPassword',
  'newPassword',
  'initialPassword',
  'bootstrapSecret',
  'KSR_AUTH_SECRET',
  'KSR_ADMIN_BOOTSTRAP_PASSWORD',
  'KSR_ADMIN_BOOTSTRAP_SECRET',
])

let cachedSecret = null

function isProduction() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production'
}

function assertSecretStrength(secret, source) {
  if (!secret || typeof secret !== 'string' || secret.trim().length < MIN_SECRET_LENGTH) {
    const msg = `Authentication secret from ${source} is missing or too weak (minimum ${MIN_SECRET_LENGTH} characters).`
    if (isProduction()) {
      throw new Error(`${msg} Set KSR_AUTH_SECRET in the production environment.`)
    }
    throw new Error(msg)
  }
}

/**
 * Resolve the HMAC signing secret.
 * Production requires KSR_AUTH_SECRET and never auto-generates a new secret.
 * Local development may reuse/persist a file-based secret under server/data/.secret.
 */
export function getSecret({ allowGenerate = !isProduction() } = {}) {
  if (cachedSecret) return cachedSecret

  if (process.env.KSR_AUTH_SECRET) {
    const envSecret = process.env.KSR_AUTH_SECRET.trim()
    assertSecretStrength(envSecret, 'KSR_AUTH_SECRET')
    cachedSecret = envSecret
    return cachedSecret
  }

  if (isProduction()) {
    throw new Error('KSR_AUTH_SECRET is required in production and must be at least 32 characters.')
  }

  const dir = path.dirname(SECRET_FILE)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  if (fs.existsSync(SECRET_FILE)) {
    const fileSecret = fs.readFileSync(SECRET_FILE, 'utf8').trim()
    assertSecretStrength(fileSecret, SECRET_FILE)
    cachedSecret = fileSecret
    return cachedSecret
  }

  if (!allowGenerate) {
    throw new Error('Authentication secret is not configured.')
  }

  const generated = crypto.randomBytes(48).toString('hex')
  fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 })
  cachedSecret = generated
  return cachedSecret
}

/** Test helper — clears cached secret between test runs. */
export function resetSecretCache() {
  cachedSecret = null
}

const b64url = (input) => Buffer.from(input).toString('base64url')

export function signToken(payload, { ttlMs = TOKEN_TTL_MS } = {}) {
  const now = Date.now()
  const body = b64url(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + ttlMs,
    })
  )
  const sig = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  let expected
  try {
    expected = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url')
  } catch {
    return null
  }
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    if (!parsed.exp || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null
    if (!parsed.role || !parsed.userId) return null
    return parsed
  } catch {
    return null
  }
}

function publicAccountFields(account) {
  if (!account) return null
  const {
    userId,
    employeeId,
    clientId,
    username,
    name,
    role,
    status,
    sessionId,
    passwordInitialized,
  } = account
  const out = { userId, username, name, role, status }
  if (employeeId) out.employeeId = employeeId
  if (clientId) out.clientId = clientId
  if (sessionId) out.sessionId = sessionId
  if (passwordInitialized !== undefined) out.passwordInitialized = passwordInitialized
  return out
}

/**
 * Exact account lookup only. No username substring / fallback matching.
 */
export function resolveAccountByUsername(db, username) {
  const raw = String(username ?? '')
  const v = raw.trim().toLowerCase()
  if (!v) return null

  const admin = (db.admins || []).find((a) => String(a.username || '').toLowerCase() === v)
  if (admin) {
    return {
      record: admin,
      accountType: 'admin',
      userId: admin.id,
      username: admin.username,
      name: admin.name,
      role: 'owner',
      status: admin.status,
      credentialsVersion: Number(admin.credentialsVersion || 0),
      passwordHash: admin.passwordHash || null,
      passwordInitialized: hasUsablePasswordHash(admin.passwordHash),
      loginBlockedUntil: null,
      blockedReason: '',
    }
  }

  const exactEmp = (db.employees || []).find(
    (e) => String(e.username || '').toLowerCase() === v || String(e.id || '').toLowerCase() === v
  )
  if (exactEmp) {
    return {
      record: exactEmp,
      accountType: 'employee',
      userId: exactEmp.id,
      employeeId: exactEmp.id,
      username: exactEmp.username,
      name: exactEmp.name,
      role: 'employee',
      status: exactEmp.status,
      credentialsVersion: Number(exactEmp.credentialsVersion || 0),
      passwordHash: exactEmp.passwordHash || null,
      passwordInitialized: hasUsablePasswordHash(exactEmp.passwordHash),
      loginBlockedUntil: exactEmp.loginBlockedUntil || null,
      blockedReason: exactEmp.blockedReason || '',
    }
  }

  // Exact CRF match only (case-insensitive). No partial / endsWith / includes matching.
  const exactClient = (db.clients || []).find((c) => String(c.crf || '').toLowerCase() === v)
  if (exactClient) {
    return {
      record: exactClient,
      accountType: 'client',
      userId: exactClient.crf,
      clientId: exactClient.crf,
      username: exactClient.crf,
      name: exactClient.name,
      role: 'client',
      status: exactClient.status,
      credentialsVersion: Number(exactClient.credentialsVersion || 0),
      passwordHash: exactClient.passwordHash || null,
      passwordInitialized: hasUsablePasswordHash(exactClient.passwordHash),
      loginBlockedUntil: null,
      blockedReason: '',
    }
  }

  return null
}

export function toAuthUser(account, extras = {}) {
  return publicAccountFields({
    userId: account.userId,
    employeeId: account.employeeId,
    clientId: account.clientId,
    username: account.username,
    name: account.name,
    role: account.role,
    status: account.status,
    passwordInitialized: account.passwordInitialized,
    sessionId: account.sessionId,
    ...extras,
  })
}

export function buildTokenPayload(account, extras = {}) {
  const payload = {
    userId: account.userId,
    username: account.username,
    name: account.name,
    role: account.role,
    status: account.status,
    cv: Number(account.credentialsVersion || 0),
  }
  if (account.employeeId) payload.employeeId = account.employeeId
  if (account.clientId) payload.clientId = account.clientId
  if (extras.sid) payload.sid = extras.sid
  return payload
}

function credentialsVersionMatches(record, claims) {
  const current = Number(record?.credentialsVersion || 0)
  const claimed = Number(claims?.cv || 0)
  return current === claimed
}

export function authenticateRequest(req, db) {
  const header = req.headers?.authorization || ''
  if (!header.startsWith('Bearer ')) return null
  const token = header.slice(7).trim()
  const claims = verifyToken(token)
  if (!claims) return null

  if (claims.role === 'owner') {
    const admin = (db.admins || []).find((a) => a.id === claims.userId)
    if (!admin || admin.status === 'Suspended') return null
    if (!credentialsVersionMatches(admin, claims)) return null
    return toAuthUser({
      userId: admin.id,
      username: admin.username,
      name: admin.name,
      role: 'owner',
      status: admin.status,
      credentialsVersion: admin.credentialsVersion,
      passwordInitialized: hasUsablePasswordHash(admin.passwordHash),
    })
  }

  if (claims.role === 'employee') {
    const emp = (db.employees || []).find((e) => e.id === claims.employeeId)
    if (!emp || emp.status !== 'Active') return null
    if (emp.loginBlockedUntil && Date.parse(emp.loginBlockedUntil) > Date.now()) return null
    if (!credentialsVersionMatches(emp, claims)) return null
    if (claims.sid) {
      const session = (db.employeeSessions || []).find((s) => s.sessionId === claims.sid && s.employeeId === emp.id)
      if (!session || session.status !== 'Active') return null
      if (session.expiresAt && Date.parse(session.expiresAt) <= Date.now()) return null
    }
    return toAuthUser({
      userId: emp.id,
      employeeId: emp.id,
      username: emp.username,
      name: emp.name,
      role: 'employee',
      status: emp.status,
      credentialsVersion: emp.credentialsVersion,
      passwordInitialized: hasUsablePasswordHash(emp.passwordHash),
      sessionId: claims.sid || null,
    })
  }

  if (claims.role === 'client') {
    const client = (db.clients || []).find((c) => c.crf === claims.clientId)
    if (!client || client.status === 'Suspended') return null
    if (!credentialsVersionMatches(client, claims)) return null
    return toAuthUser({
      userId: client.crf,
      clientId: client.crf,
      username: client.crf,
      name: client.name,
      role: 'client',
      status: client.status,
      credentialsVersion: client.credentialsVersion,
      passwordInitialized: hasUsablePasswordHash(client.passwordHash),
    })
  }

  return null
}

export function stripSensitiveFields(value) {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveFields(item))
  }
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key)) continue
    out[key] = stripSensitiveFields(val)
  }
  return out
}

export function applyPasswordHashToRecord(record, passwordHash) {
  record.passwordHash = passwordHash
  record.credentialsVersion = Number(record.credentialsVersion || 0) + 1
  record.passwordUpdatedAt = new Date().toISOString()
  delete record.password
  delete record.passwordSalt
  delete record.passwordResetToken
  delete record.passwordResetTokenHash
  delete record.passwordSetupToken
  delete record.passwordSetupTokenHash
  delete record.passwordSetupExpiresAt
  return record
}

export function findAccountRecord(db, { accountType, accountId, username } = {}) {
  if (accountType === 'admin' || (!accountType && username)) {
    const key = String(accountId || username || '').toLowerCase()
    const admin = (db.admins || []).find(
      (a) => a.id === accountId || String(a.username || '').toLowerCase() === key
    )
    if (admin) return { record: admin, accountType: 'admin', username: admin.username, crfId: '' }
  }
  if (accountType === 'employee' || !accountType) {
    const key = String(accountId || username || '').toLowerCase()
    const emp = (db.employees || []).find(
      (e) => e.id === accountId || String(e.username || '').toLowerCase() === key
    )
    if (emp) return { record: emp, accountType: 'employee', username: emp.username, crfId: '' }
  }
  if (accountType === 'client' || !accountType) {
    const key = String(accountId || username || '').toLowerCase()
    const client = (db.clients || []).find((c) => String(c.crf || '').toLowerCase() === key)
    if (client) return { record: client, accountType: 'client', username: client.crf, crfId: client.crf }
  }
  return null
}
