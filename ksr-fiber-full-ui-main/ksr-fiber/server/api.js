import crypto from 'node:crypto'
import { EXPENSE_CATEGORIES, getTodayIso, mutateDb, nextSequenceId, readDb, writeDb } from './runtimeDb.js'

const IDEMPOTENCY_KEY_MAX = 128
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/

function getIdempotencyKey(req, body) {
  const headerKey = String(req.headers?.['idempotency-key'] || '').trim()
  const bodyKey = body && typeof body === 'object' ? String(body.idempotencyKey || '').trim() : ''
  const key = headerKey || bodyKey
  if (!key) return { key: null }
  if (key.length > IDEMPOTENCY_KEY_MAX || !IDEMPOTENCY_KEY_RE.test(key)) {
    return { error: 'Invalid idempotency key format.' }
  }
  return { key }
}

function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}

function hashIdempotencyPayload(payload) {
  return crypto.createHash('sha256').update(stableStringify(payload)).digest('hex')
}

function findIdempotencyRecord(db, { scope, actorId, key }) {
  if (!Array.isArray(db.idempotencyRecords)) db.idempotencyRecords = []
  return db.idempotencyRecords.find((r) => r.scope === scope && r.actorId === actorId && r.key === key) || null
}

function storeIdempotencyRecord(db, record) {
  if (!Array.isArray(db.idempotencyRecords)) db.idempotencyRecords = []
  db.idempotencyRecords.unshift(record)
  return record
}

function buildIdempotencyReplay(record) {
  return {
    replay: true,
    code: Number(record.responseCode || 200),
    body: record.responseBody && typeof record.responseBody === 'object' ? { ...record.responseBody } : record.responseBody,
  }
}

function idempotencyErrorResult(code, error, extra = {}) {
  return { code, error, ...extra }
}

function isVoidedExpense(expense) {
  return expense?.status === 'Voided'
}

function isActiveExpense(expense) {
  return !isVoidedExpense(expense)
}

function normalizeExpenseRecord(expense) {
  const e = expense && typeof expense === 'object' ? expense : {}
  return {
    ...e,
    status: e.status === 'Voided' ? 'Voided' : 'Active',
    history: Array.isArray(e.history) ? e.history : [],
    voidedAt: e.voidedAt || null,
    voidedBy: e.voidedBy || null,
    voidedByName: e.voidedByName || null,
    voidReason: typeof e.voidReason === 'string' ? e.voidReason : '',
  }
}

function getExpenseSnapshot(expense) {
  const e = normalizeExpenseRecord(expense)
  return {
    expenseId: e.expenseId,
    title: e.title || '',
    category: e.category || '',
    amount: Number(e.amount || 0),
    date: e.date || '',
    description: e.description || '',
    paymentMethod: e.paymentMethod || '',
    status: e.status,
    voidedAt: e.voidedAt || null,
    voidedBy: e.voidedBy || null,
    voidedByName: e.voidedByName || null,
    voidReason: e.voidReason || '',
  }
}

function buildExpenseHistoryEntry(live, { action, actorUser, reason = '', before = null, after = null, changedFields = [] }) {
  const nowIso = new Date().toISOString()
  return {
    historyId: nextSequenceId((live.expenses || []).flatMap((e) => (Array.isArray(e?.history) ? e.history : [])), 'historyId', 'EXH-2026'),
    action,
    timestamp: nowIso,
    actorId: actorUser.userId,
    actorRole: actorUser.role,
    actorName: actorUser.name,
    reason: String(reason || '').trim(),
    before,
    after,
    changedFields: Array.isArray(changedFields) ? changedFields : [],
  }
}
import {
  applyPasswordHashToRecord,
  authenticateRequest,
  buildTokenPayload,
  findAccountRecord,
  resolveAccountByUsername,
  signToken,
  stripSensitiveFields,
  toAuthUser,
} from './auth.js'
import {
  createSetupToken,
  hashPassword,
  hashSetupToken,
  hasUsablePasswordHash,
  validatePassword,
  verifyPassword,
  verifyPasswordDummy,
  verifySetupToken,
} from './password.js'
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  recordLoginFailure,
  resolveRateLimitStorePath,
} from './loginRateLimit.js'
import {
  appendAuditLog,
  canAccessClient,
  enrichClientRecord,
  filterClientsForUser,
  filterComplaintsForUser,
  filterPaymentsForUser,
  getAssignedClientIds,
  sanitizeClientFields,
  isClientArchived,
  sanitizeEmployeeFields,
  syncEmployeeAssignments,
} from './accessControl.js'
import {
  getDailyCollectionReport,
  getEmployeePerformanceReport,
  getProfitLossReport,
  getVerifiedPayments,
} from './reports.js'
import { getChannelStatus, runReminderSweep } from './reminderScheduler.js'
import {
  buildEmployeeMonitoringReport,
  createEmployeeNotification,
  isEmployeeLoginBlocked,
  isEmployeeOnline,
  recordBlockedEmployeeLoginAttempt,
  recordEmployeeActivity,
  recordEmployeeLogin,
  recordEmployeeLogout,
  revokeEmployeeSessions,
  sanitizeSession,
} from './employeeMonitoring.js'
import {
  deleteQrImageFile,
  MAX_QR_BYTES,
  parseMultipartBuffer,
  readQrImageFile,
  sanitizePublicPaymentQr,
  saveQrImageFile,
  validateQrUpload,
} from './paymentQr.js'

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(stripSensitiveFields(payload)))
}

const GENERIC_AUTH_ERROR = 'Invalid username or password.'
const SETUP_TOKEN_TTL_MS = 1000 * 60 * 60 // 1 hour

function appendSecurityAudit(db, entry) {
  appendAuditLog(db, {
    action: entry.action,
    actorId: entry.actorId || 'ANONYMOUS',
    actorRole: entry.actorRole || 'anonymous',
    actorName: entry.actorName || 'Anonymous',
    employeeId: entry.employeeId || null,
    clientIds: entry.clientIds || [],
    details: entry.details || '',
    status: entry.status || 'Allowed',
  })
}

async function setRecordPassword(record, password, { username = '', crfId = '' } = {}) {
  const validation = validatePassword(password, { username, crfId })
  if (!validation.ok) return { error: validation.error }
  const passwordHash = await hashPassword(password)
  applyPasswordHashToRecord(record, passwordHash)
  return { ok: true }
}

function readBody(req) {
  const contentType = String(req.headers?.['content-type'] || '')
  return new Promise((resolve, reject) => {
    const chunks = []
    let totalBytes = 0
    const maxBytes = MAX_QR_BYTES + 1024 * 1024
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytes += buf.length
      if (totalBytes > maxBytes) {
        reject(new Error('Payload too large'))
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      const rawBuf = Buffer.concat(chunks)
      if (contentType.toLowerCase().includes('multipart/form-data')) {
        const parsed = parseMultipartBuffer(rawBuf, contentType)
        if (!parsed) return reject(new Error('Invalid multipart form data'))
        return resolve({ __multipart: parsed })
      }
      const raw = rawBuf.toString('utf8').trim()
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

async function denyAndLog(dbPath, user, action, employeeId, clientIds, details) {
  await mutateDb((db) => {
    appendAuditLog(db, {
      action,
      actorId: user?.userId || 'ANONYMOUS',
      actorRole: user?.role || 'anonymous',
      actorName: user?.name || 'Anonymous',
      employeeId,
      clientIds,
      details,
      status: 'Blocked',
    })
  }, dbPath)
}

async function requireOwner(user, res, dbPath, action, details) {
  if (user.role === 'owner') return true
  await denyAndLog(dbPath, user, action, user.employeeId || null, [], details)
  sendJson(res, 403, { error: 'Admin access required for this operation.' })
  return false
}

function formatReceiptRecord(db, payment) {
  const client = db.clients.find((c) => c.crf === payment.crf)
  return {
    receiptNumber: payment.receiptNumber,
    inv: payment.inv,
    crf: payment.crf,
    customerName: payment.name || client?.name || '',
    boxNumber: payment.boxNumber || payment.stb || client?.boxNumber || client?.stb || '',
    connectionNumber: payment.boxNumber || payment.stb || client?.boxNumber || client?.stb || '',
    plan: payment.plan || client?.plan || '',
    paymentDate: payment.date,
    isoDate: payment.isoDate,
    billingMonth: payment.billingMonth,
    amountPaid: Number(payment.paid || 0),
    method: payment.method,
    transactionId: payment.transactionId || '',
    remainingBalance: Number(payment.bal || 0),
    paymentStatus: payment.status,
    verificationStatus: payment.verificationStatus,
    verifiedBy: payment.verifiedBy || 'KSR FIBER Admin',
    verifiedAt: payment.verifiedAt,
    collectedByEmployeeId: payment.collectedByEmployeeId || null,
  }
}

export async function handleApiRequest(req, res, { dbPath } = {}) {
  const url = new URL(req.url || '/', 'http://localhost')
  const pathname = url.pathname
  const method = (req.method || 'GET').toUpperCase()

  if (!pathname.startsWith('/api')) return false

  let body = {}
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
    try {
      body = await readBody(req)
    } catch {
      sendJson(res, 400, { error: 'Malformed JSON request body.' })
      return true
    }
  }

  // Public auth endpoint
  if (method === 'POST' && pathname === '/api/auth/login') {
    const username = body.username
    const password = body.password
    const rateStorePath = resolveRateLimitStorePath(dbPath)

    if (username === undefined || username === null || String(username).trim() === '') {
      sendJson(res, 400, { error: 'Username is required.' })
      return true
    }
    if (password === undefined || password === null) {
      sendJson(res, 400, { error: 'Password is required.' })
      return true
    }
    if (typeof password !== 'string' || password.length === 0) {
      sendJson(res, 401, { error: GENERIC_AUTH_ERROR })
      return true
    }

    const rate = checkLoginRateLimit(req, username, { storePath: rateStorePath })
    if (rate.blocked) {
      await mutateDb((live) => {
        appendSecurityAudit(live, {
          action: 'ACCOUNT_TEMPORARILY_LOCKED',
          details: `Login temporarily limited for identifier ${String(username).trim().slice(0, 64)}`,
          status: 'Blocked',
        })
      }, dbPath)
      sendJson(res, 401, { error: GENERIC_AUTH_ERROR })
      return true
    }

    const db = await readDb(dbPath)
    const account = resolveAccountByUsername(db, username)

    if (!account || !hasUsablePasswordHash(account.passwordHash)) {
      await verifyPasswordDummy(password)
      const fail = await recordLoginFailure(req, username, { storePath: rateStorePath })
      await mutateDb((live) => {
        appendSecurityAudit(live, {
          action: 'FAILED_LOGIN',
          details: `Failed login for unknown or uninitialized account identifier`,
          status: 'Blocked',
        })
        if (fail.newlyLocked) {
          appendSecurityAudit(live, {
            action: 'ACCOUNT_TEMPORARILY_LOCKED',
            details: 'Temporary login cooldown applied after repeated failures',
            status: 'Blocked',
          })
        }
      }, dbPath)
      sendJson(res, 401, { error: GENERIC_AUTH_ERROR })
      return true
    }

    const passwordOk = await verifyPassword(password, account.passwordHash)
    if (!passwordOk) {
      const fail = await recordLoginFailure(req, username, { storePath: rateStorePath })
      await mutateDb((live) => {
        appendSecurityAudit(live, {
          action: 'FAILED_LOGIN',
          actorId: account.userId,
          actorRole: account.role,
          actorName: account.name,
          employeeId: account.employeeId || null,
          details: `Failed password verification for ${account.role} account`,
          status: 'Blocked',
        })
        if (fail.newlyLocked) {
          appendSecurityAudit(live, {
            action: 'ACCOUNT_TEMPORARILY_LOCKED',
            actorId: account.userId,
            actorRole: account.role,
            actorName: account.name,
            employeeId: account.employeeId || null,
            details: 'Temporary login cooldown applied after repeated failures',
            status: 'Blocked',
          })
        }
      }, dbPath)
      sendJson(res, 401, { error: GENERIC_AUTH_ERROR })
      return true
    }

    if (account.role === 'employee') {
      const loginResult = await mutateDb((live) => {
        const emp = live.employees.find((e) => e.id === account.employeeId)
        const blockState = isEmployeeLoginBlocked(emp)
        if (blockState.blocked) {
          if (emp) recordBlockedEmployeeLoginAttempt(live, emp, req, blockState.reason)
          appendSecurityAudit(live, {
            action: 'SUSPENDED_ACCOUNT_LOGIN_ATTEMPT',
            actorId: account.userId,
            actorRole: 'employee',
            actorName: account.name,
            employeeId: account.employeeId,
            details: blockState.reason,
            status: 'Blocked',
          })
          return { error: blockState.reason, code: 403 }
        }
        const session = recordEmployeeLogin(live, emp, req)
        appendSecurityAudit(live, {
          action: 'SUCCESSFUL_LOGIN',
          actorId: emp.id,
          actorRole: 'employee',
          actorName: emp.name,
          employeeId: emp.id,
          details: `Employee ${emp.username} signed in`,
          status: 'Allowed',
        })
        return {
          session,
          account: {
            ...account,
            credentialsVersion: Number(emp.credentialsVersion || 0),
            passwordInitialized: hasUsablePasswordHash(emp.passwordHash),
          },
          code: 200,
        }
      }, dbPath)

      if (loginResult.error) {
        sendJson(res, loginResult.code, { error: loginResult.error })
        return true
      }

      await clearLoginRateLimit(req, username, { storePath: rateStorePath })
      const token = signToken(buildTokenPayload(loginResult.account, { sid: loginResult.session.sessionId }))
      sendJson(res, 200, {
        token,
        user: toAuthUser(loginResult.account, { sessionId: loginResult.session.sessionId }),
      })
      return true
    }

    if (account.status === 'Suspended') {
      await mutateDb((live) => {
        appendSecurityAudit(live, {
          action: 'SUSPENDED_ACCOUNT_LOGIN_ATTEMPT',
          actorId: account.userId,
          actorRole: account.role,
          actorName: account.name,
          details: `Suspended ${account.role} account attempted login`,
          status: 'Blocked',
        })
      }, dbPath)
      sendJson(res, 403, {
        error: 'Your account is currently suspended. Contact the KSR FIBER Owner to restore access.',
      })
      return true
    }

    await clearLoginRateLimit(req, username, { storePath: rateStorePath })
    await mutateDb((live) => {
      appendSecurityAudit(live, {
        action: 'SUCCESSFUL_LOGIN',
        actorId: account.userId,
        actorRole: account.role,
        actorName: account.name,
        details: `${account.role} account signed in`,
        status: 'Allowed',
      })
    }, dbPath)

    const token = signToken(buildTokenPayload(account))
    sendJson(res, 200, { token, user: toAuthUser(account) })
    return true
  }

  // Public one-time password setup (requires setup token OR admin bootstrap secret)
  if (method === 'POST' && pathname === '/api/auth/set-password') {
    const setupToken = body.setupToken
    const bootstrapSecret = body.bootstrapSecret
    const username = String(body.username || '').trim()
    const newPassword = body.newPassword
    const envBootstrap = process.env.KSR_ADMIN_BOOTSTRAP_SECRET || process.env.KSR_ADMIN_BOOTSTRAP_PASSWORD || ''

    if (!username) {
      sendJson(res, 400, { error: 'Username is required.' })
      return true
    }
    if (typeof newPassword !== 'string') {
      sendJson(res, 400, { error: 'New password is required.' })
      return true
    }

    const previewDb = await readDb(dbPath)
    const resolved = resolveAccountByUsername(previewDb, username)
    if (!resolved) {
      sendJson(res, 400, { error: 'Unable to complete password setup.' })
      return true
    }

    let authorized = false
    let viaBootstrap = false

    if (bootstrapSecret && envBootstrap && bootstrapSecret === envBootstrap && resolved.accountType === 'admin') {
      if (!hasUsablePasswordHash(resolved.record.passwordHash)) {
        authorized = true
        viaBootstrap = true
      }
    }

    if (!authorized && setupToken && resolved.record.passwordSetupTokenHash) {
      const expiresAt = resolved.record.passwordSetupExpiresAt
        ? Date.parse(resolved.record.passwordSetupExpiresAt)
        : 0
      if (expiresAt && expiresAt > Date.now()) {
        const tokenOk = await verifySetupToken(setupToken, resolved.record.passwordSetupTokenHash)
        if (tokenOk) authorized = true
      }
    }

    if (!authorized) {
      sendJson(res, 403, { error: 'Unable to complete password setup.' })
      return true
    }

    const validation = validatePassword(newPassword, {
      username: resolved.username,
      crfId: resolved.clientId || '',
    })
    if (!validation.ok) {
      sendJson(res, 400, { error: validation.error })
      return true
    }

    const passwordHash = await hashPassword(newPassword)
    await mutateDb((live) => {
      const again = resolveAccountByUsername(live, username)
      if (!again) return
      // Re-check bootstrap/setup authorization against live DB before writing
      if (viaBootstrap && hasUsablePasswordHash(again.record.passwordHash)) return
      if (!viaBootstrap) {
        if (!again.record.passwordSetupTokenHash) return
        const expiresAt = again.record.passwordSetupExpiresAt
          ? Date.parse(again.record.passwordSetupExpiresAt)
          : 0
        if (!expiresAt || expiresAt <= Date.now()) return
      }
      applyPasswordHashToRecord(again.record, passwordHash)
      if (viaBootstrap) {
        live.authMeta = {
          ...(live.authMeta || {}),
          bootstrapCompletedAt: new Date().toISOString(),
        }
      }
      appendSecurityAudit(live, {
        action: 'INITIAL_PASSWORD_SETUP',
        actorId: again.userId,
        actorRole: again.role,
        actorName: again.name,
        employeeId: again.employeeId || null,
        clientIds: again.clientId ? [again.clientId] : [],
        details: viaBootstrap
          ? 'Admin password initialized via bootstrap secret'
          : 'Password initialized via one-time setup token',
        status: 'Allowed',
      })
    }, dbPath)

    sendJson(res, 200, { ok: true })
    return true
  }

  // Forgot password — never reveal account existence; instruct contacting Admin
  if (method === 'POST' && pathname === '/api/auth/forgot-password') {
    sendJson(res, 200, {
      ok: true,
      message:
        'If this account exists, contact the KSR FIBER Admin to authorize a secure password reset. Password reset is not available from username or CRF ID alone.',
    })
    return true
  }

  // All remaining /api routes require a valid authenticated session token
  const db = await readDb(dbPath)
  const user = authenticateRequest(req, db)
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required. Please sign in.' })
    return true
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    if (user.role === 'employee') {
      await mutateDb((live) => {
        recordEmployeeLogout(live, user.employeeId, user.sessionId)
        appendSecurityAudit(live, {
          action: 'SESSION_REVOKED',
          actorId: user.userId,
          actorRole: user.role,
          actorName: user.name,
          employeeId: user.employeeId,
          details: 'Employee logged out and session closed',
          status: 'Allowed',
        })
      }, dbPath)
    }
    sendJson(res, 200, { ok: true })
    return true
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const currentPassword = body.currentPassword
    const newPassword = body.newPassword
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      sendJson(res, 400, { error: 'Current password and new password are required.' })
      return true
    }
    if (currentPassword === newPassword) {
      sendJson(res, 400, { error: 'New password must be different from the current password.' })
      return true
    }

    const liveDb = await readDb(dbPath)
    const located = findAccountRecord(liveDb, {
      accountType: user.role === 'owner' ? 'admin' : user.role,
      accountId: user.role === 'client' ? user.clientId : user.userId,
    })
    if (!located || !hasUsablePasswordHash(located.record.passwordHash)) {
      sendJson(res, 400, { error: 'Password change is not available for this account.' })
      return true
    }

    const currentOk = await verifyPassword(currentPassword, located.record.passwordHash)
    if (!currentOk) {
      sendJson(res, 401, { error: 'Current password is incorrect.' })
      return true
    }

    const validation = validatePassword(newPassword, {
      username: located.username,
      crfId: located.crfId,
    })
    if (!validation.ok) {
      sendJson(res, 400, { error: validation.error })
      return true
    }

    const newHash = await hashPassword(newPassword)
    await mutateDb((live) => {
      const again = findAccountRecord(live, {
        accountType: located.accountType,
        accountId: located.accountType === 'client' ? located.record.crf : located.record.id || located.record.username,
      })
      if (!again) return
      applyPasswordHashToRecord(again.record, newHash)
      if (located.accountType === 'employee') {
        const revoked = revokeEmployeeSessions(live, again.record.id, user, 'Password changed')
        appendSecurityAudit(live, {
          action: 'SESSION_REVOKED',
          actorId: user.userId,
          actorRole: user.role,
          actorName: user.name,
          employeeId: again.record.id,
          details: `Revoked ${revoked} employee session(s) after password change`,
          status: 'Allowed',
        })
      }
      appendSecurityAudit(live, {
        action: 'PASSWORD_CHANGED',
        actorId: user.userId,
        actorRole: user.role,
        actorName: user.name,
        employeeId: user.employeeId || null,
        clientIds: user.clientId ? [user.clientId] : [],
        details: 'Password changed successfully; prior credentials version invalidated',
        status: 'Allowed',
      })
    }, dbPath)

    sendJson(res, 200, {
      ok: true,
      reauthenticate: true,
      message: 'Password updated. Please sign in again.',
    })
    return true
  }

  // Admin provisions / resets another account password (never returned in response)
  if (method === 'POST' && pathname === '/api/auth/admin/set-password') {
    if (!(await requireOwner(user, res, dbPath, 'UNAUTHORIZED_PASSWORD_RESET', 'Non-owner attempted admin password set'))) {
      return true
    }
    const accountType = String(body.accountType || '').trim().toLowerCase()
    const accountId = String(body.accountId || body.username || '').trim()
    const newPassword = body.newPassword
    if (!['admin', 'employee', 'client'].includes(accountType) || !accountId) {
      sendJson(res, 400, { error: 'accountType and accountId are required.' })
      return true
    }
    if (typeof newPassword !== 'string') {
      sendJson(res, 400, { error: 'New password is required.' })
      return true
    }

    const locatedPreview = findAccountRecord(await readDb(dbPath), { accountType, accountId })
    if (!locatedPreview) {
      sendJson(res, 404, { error: 'Account not found.' })
      return true
    }
    const validation = validatePassword(newPassword, {
      username: locatedPreview.username,
      crfId: locatedPreview.crfId,
    })
    if (!validation.ok) {
      sendJson(res, 400, { error: validation.error })
      return true
    }
    const newHash = await hashPassword(newPassword)

    await mutateDb((live) => {
      const located = findAccountRecord(live, { accountType, accountId })
      if (!located) return { error: 'Account not found.', code: 404 }
      applyPasswordHashToRecord(located.record, newHash)
      if (accountType === 'employee') {
        revokeEmployeeSessions(live, located.record.id, user, 'Admin password reset')
      }
      appendSecurityAudit(live, {
        action: 'ADMIN_PASSWORD_RESET',
        actorId: user.userId,
        actorRole: user.role,
        actorName: user.name,
        employeeId: accountType === 'employee' ? located.record.id : null,
        clientIds: accountType === 'client' ? [located.record.crf] : [],
        details: `Admin set password for ${accountType} ${accountId}`,
        status: 'Allowed',
      })
      return { ok: true }
    }, dbPath)

    sendJson(res, 200, { ok: true, message: 'Password has been set. The new password is not returned by the API.' })
    return true
  }

  // Admin issues a short-lived one-time setup token (hashed at rest)
  if (method === 'POST' && pathname === '/api/auth/admin/create-setup-token') {
    if (!(await requireOwner(user, res, dbPath, 'UNAUTHORIZED_SETUP_TOKEN', 'Non-owner attempted setup token create'))) {
      return true
    }
    const accountType = String(body.accountType || '').trim().toLowerCase()
    const accountId = String(body.accountId || body.username || '').trim()
    if (!['admin', 'employee', 'client'].includes(accountType) || !accountId) {
      sendJson(res, 400, { error: 'accountType and accountId are required.' })
      return true
    }
    const rawToken = createSetupToken()
    const tokenHash = await hashSetupToken(rawToken)
    const expiresAt = new Date(Date.now() + SETUP_TOKEN_TTL_MS).toISOString()

    const result = await mutateDb((live) => {
      const located = findAccountRecord(live, { accountType, accountId })
      if (!located) return { error: 'Account not found.', code: 404 }
      located.record.passwordSetupTokenHash = tokenHash
      located.record.passwordSetupExpiresAt = expiresAt
      appendSecurityAudit(live, {
        action: 'PASSWORD_SETUP_TOKEN_CREATED',
        actorId: user.userId,
        actorRole: user.role,
        actorName: user.name,
        employeeId: accountType === 'employee' ? located.record.id : null,
        clientIds: accountType === 'client' ? [located.record.crf] : [],
        details: `One-time password setup token created for ${accountType} ${accountId}`,
        status: 'Allowed',
      })
      return { ok: true, code: 200 }
    }, dbPath)

    if (result.error) {
      sendJson(res, result.code || 400, { error: result.error })
      return true
    }
    // Return the raw token once to the authenticated Admin only (never store raw token).
    // This endpoint intentionally returns the one-time token value; do not strip it.
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify({
      ok: true,
      setupToken: rawToken,
      expiresAt,
      message: 'Provide this one-time setup token to the user out of band. It will not be shown again.',
    }))
    return true
  }

  if (method === 'POST' && pathname === '/api/employee/heartbeat') {
    if (user.role !== 'employee') {
      sendJson(res, 403, { error: 'Employee session required.' })
      return true
    }
    const active = body.active !== false
    if (!active) {
      sendJson(res, 200, { ok: true, online: false })
      return true
    }
    await mutateDb((live) => {
      recordEmployeeActivity(
        live,
        user.employeeId,
        user.sessionId,
        String(body.activity || '').trim(),
        { isHeartbeat: true, active: true }
      )
    }, dbPath)
    sendJson(res, 200, { ok: true, online: true })
    return true
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    sendJson(res, 200, { user })
    return true
  }

  if (method === 'GET' && pathname === '/api/plans') {
    sendJson(res, 200, { plans: db.plans })
    return true
  }

  // Published Payment QR Code (authenticated read & original image download for Admin/Client/Employee)
  if (method === 'GET' && pathname === '/api/payment-qr') {
    sendJson(res, 200, { qr: sanitizePublicPaymentQr(db.paymentQr) })
    return true
  }

  if (method === 'GET' && pathname === '/api/payment-qr/image') {
    const qr = db.paymentQr
    if (!qr || !qr.storedFilename) {
      sendJson(res, 404, { error: 'No payment QR code has been published yet.' })
      return true
    }
    const imgBuf = readQrImageFile(qr.storedFilename, dbPath)
    if (!imgBuf) {
      sendJson(res, 404, { error: 'Payment QR code file not found on server.' })
      return true
    }
    const download = url.searchParams.get('download') === '1'
    const filename = qr.downloadFilename || `KSR-FIBER-Payment-QR.${qr.ext || 'png'}`
    res.statusCode = 200
    res.setHeader('Content-Type', qr.mimeType || 'image/png')
    res.setHeader('Content-Length', String(imgBuf.length))
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${filename}"`)
    res.end(imgBuf)
    return true
  }

  // Clients list (backend-enforced filtering)
  if (method === 'GET' && pathname === '/api/clients') {
    const view = String(url.searchParams.get('view') || '').trim().toLowerCase()
    const includeArchived = view === 'all' || view === 'archived' || url.searchParams.get('includeArchived') === '1'
    const archivedOnly = view === 'archived'
    const result = filterClientsForUser(db, user, {
      includeArchived: user.role === 'owner' && includeArchived,
      archivedOnly: user.role === 'owner' && archivedOnly,
    })
    sendJson(res, 200, { clients: result })
    return true
  }

  if (method === 'POST' && pathname === '/api/clients') {
    if (!(await requireOwner(user, res, dbPath, 'UNAUTHORIZED_CLIENT_CREATE', 'Non-owner attempted to create a client'))) {
      return true
    }
    const crf = String(body.crf || '').trim()
    const name = String(body.name || '').trim()
    if (!crf || !name) {
      sendJson(res, 400, { error: 'CRF Number and Full Name are required.' })
      return true
    }
    const boxNumber = String(body.boxNumber ?? body.stb ?? '').trim()
    const dueVal = body.due !== undefined && body.due !== '' ? Number(body.due) : 0
    if (!Number.isFinite(dueVal) || dueVal < 0) {
      sendJson(res, 400, { error: 'Due amount must be a valid non-negative number.' })
      return true
    }
    if (body.monthlyAmount !== undefined && body.monthlyAmount !== '') {
      const mVal = Number(body.monthlyAmount)
      if (!Number.isFinite(mVal) || mVal < 0) {
        sendJson(res, 400, { error: 'Monthly subscription amount must be a valid non-negative number.' })
        return true
      }
    }
    let initialPasswordHash = null
    if (body.initialPassword !== undefined && body.initialPassword !== null && body.initialPassword !== '') {
      const validation = validatePassword(body.initialPassword, { username: crf, crfId: crf })
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error })
        return true
      }
      initialPasswordHash = await hashPassword(body.initialPassword)
    }

    const result = await mutateDb((live) => {
      if (live.clients.some((c) => c.crf === crf)) {
        return { error: `Client ${crf} already exists.`, code: 409 }
      }
      const planName = String(body.plan || live.plans[0]?.name || 'HD Family Pack')
      const matchedPlan = live.plans.find((p) => p.name === planName)
      const monthlyAmount =
        body.monthlyAmount !== undefined && body.monthlyAmount !== ''
          ? Number(body.monthlyAmount)
          : Number(matchedPlan?.price || 0)
      const client = {
        crf,
        name,
        mobile: String(body.mobile || '').trim(),
        email: String(body.email || '').trim(),
        address: String(body.address || '').trim(),
        boxNumber,
        stb: boxNumber,
        plan: planName,
        monthlyAmount,
        status: (['Active','Inactive','Suspended'].includes(String(body.status || 'Active')) ? String(body.status || 'Active') : 'Active'),
        due: dueVal,
        dueDate: String(body.dueDate || '2026-12-10'),
        credentialsVersion: 0,
      }
      if (initialPasswordHash) {
        applyPasswordHashToRecord(client, initialPasswordHash)
      }
      live.clients.push(client)
      if (typeof body.description === 'string' && body.description.trim()) {
        live.clientNotes.push({
          crf,
          description: body.description.trim().slice(0, 2000),
          updatedAt: new Date().toISOString(),
          updatedBy: user.userId,
          updatedByName: user.name,
        })
      }
      if (body.assignedEmployeeId) {
        const currentIds = [...getAssignedClientIds(live, body.assignedEmployeeId), crf]
        syncEmployeeAssignments(live, {
          employeeId: body.assignedEmployeeId,
          clientIds: currentIds,
          adminUser: user,
        })
      }
      appendAuditLog(live, {
        action: 'CREATE_CLIENT',
        actorId: user.userId,
        actorRole: user.role,
        actorName: user.name,
        employeeId: body.assignedEmployeeId || null,
        clientIds: [crf],
        details: `Created client ${name} (${crf}) with BOX Number ${boxNumber || '—'}`,
        status: 'Allowed',
      })
      return { client: enrichClientRecord(live, client, user), code: 201 }
    }, dbPath)

    sendJson(res, result.code, result.error ? { error: result.error } : { client: result.client })
    return true
  }

  // Single client profile (backend-enforced access control)
  const clientMatch = pathname.match(/^\/api\/clients\/([^/]+)$/)
  if (clientMatch) {
    const crf = decodeURIComponent(clientMatch[1])

    if (method === 'GET') {
      if (!canAccessClient(db, user, crf)) {
        await denyAndLog(
          dbPath,
          user,
          'UNAUTHORIZED_CLIENT_READ',
          user.employeeId || null,
          [crf],
          `Blocked attempt to read unassigned client ${crf}`
        )
        sendJson(res, 403, { error: 'Access denied: you do not have permission to view this client.' })
        return true
      }
      const found = db.clients.find((c) => c.crf === crf)
      if (!found) {
        sendJson(res, 404, { error: 'Client not found.' })
        return true
      }
      const payload = { client: enrichClientRecord(db, found, user) }
      if (user.role === 'owner') {
        payload.dueAdjustments = (db.dueAdjustments || []).filter((d) => d.crf === crf)
      }
      sendJson(res, 200, payload)
      return true
    }

    if (method === 'PUT' || method === 'PATCH') {
      if (!canAccessClient(db, user, crf)) {
        await denyAndLog(
          dbPath,
          user,
          'UNAUTHORIZED_CLIENT_WRITE',
          user.employeeId || null,
          [crf],
          `Blocked attempt to modify unassigned client ${crf}`
        )
        sendJson(res, 403, { error: 'Access denied: you do not have permission to modify this client.' })
        return true
      }
      const targetClient = db.clients.find((c) => c.crf === crf)
      if (!targetClient) {
        sendJson(res, 404, { error: 'Client not found.' })
        return true
      }
      if (isClientArchived(targetClient)) {
        sendJson(res, 409, { error: 'Archived client is read-only. Restore the client before making changes.' })
        return true
      }
      if (
        user.role !== 'owner' &&
        (body.due !== undefined ||
          body.description !== undefined ||
          body.status !== undefined ||
          body.boxNumber !== undefined ||
          body.stb !== undefined ||
          body.monthlyAmount !== undefined)
      ) {
        await denyAndLog(
          dbPath,
          user,
          'UNAUTHORIZED_CLIENT_ADMIN_FIELD_WRITE',
          user.employeeId || null,
          [crf],
          `Blocked ${user.role} attempt to modify restricted admin fields on client ${crf}`
        )
        sendJson(res, 403, {
          error: 'Admin access required to modify due amount, BOX Number, status, subscription amount, or internal description.',
        })
        return true
      }
      if (body.monthlyAmount !== undefined && body.monthlyAmount !== '') {
        const mVal = Number(body.monthlyAmount)
        if (!Number.isFinite(mVal) || mVal < 0) {
          sendJson(res, 400, { error: 'Monthly subscription amount must be a valid non-negative number.' })
          return true
        }
      }
      const updated = await mutateDb((live) => {
        const idx = live.clients.findIndex((c) => c.crf === crf)
        if (idx === -1) return null
        const prev = live.clients[idx]
        const nextBoxNumber =
          user.role === 'owner' && (body.boxNumber !== undefined || body.stb !== undefined)
            ? String(body.boxNumber ?? body.stb ?? '').trim()
            : String(prev.boxNumber ?? prev.stb ?? '')
        const nextPlan = body.plan ?? prev.plan
        const matchedPlan = live.plans.find((p) => p.name === nextPlan)
        const nextMonthlyAmount =
          user.role === 'owner' && body.monthlyAmount !== undefined && body.monthlyAmount !== ''
            ? Number(body.monthlyAmount)
            : body.plan && body.plan !== prev.plan && matchedPlan
              ? Number(matchedPlan.price)
              : Number(prev.monthlyAmount ?? matchedPlan?.price ?? 0)

        live.clients[idx] = {
          ...prev,
          name: body.name !== undefined ? String(body.name).trim() || prev.name : prev.name,
          mobile: body.mobile !== undefined ? String(body.mobile).trim() : prev.mobile,
          email: body.email !== undefined ? String(body.email).trim() : prev.email,
          address: body.address !== undefined ? String(body.address).trim() : (prev.address ?? ''),
          boxNumber: nextBoxNumber,
          stb: nextBoxNumber,
          plan: nextPlan,
          monthlyAmount: nextMonthlyAmount,
          dueDate: body.dueDate ?? prev.dueDate,
          status: user.role === 'owner' ? (body.status ?? prev.status) : prev.status,
        }

        if (user.role === 'owner') {
          const prevBox = String(prev.boxNumber ?? prev.stb ?? '')
          const changedFields = []
          if (nextBoxNumber !== prevBox) changedFields.push(`BOX Number: ${prevBox || '—'} → ${nextBoxNumber || '—'}`)
          if (live.clients[idx].status !== prev.status) changedFields.push(`Status: ${prev.status} → ${live.clients[idx].status}`)
          if (live.clients[idx].monthlyAmount !== prev.monthlyAmount) changedFields.push(`Monthly Amount: ₹${prev.monthlyAmount} → ₹${live.clients[idx].monthlyAmount}`)
          if (changedFields.length) {
            appendAuditLog(live, {
              action: 'UPDATE_CLIENT_DETAILS',
              actorId: user.userId,
              actorRole: user.role,
              actorName: user.name,
              employeeId: null,
              clientIds: [crf],
              details: `Updated ${live.clients[idx].name} (${crf}): ${changedFields.join(', ')}`,
              status: 'Allowed',
            })
          }
        }
        return enrichClientRecord(live, live.clients[idx], user)
      }, dbPath)
      if (!updated) {
        sendJson(res, 404, { error: 'Client not found.' })
        return true
      }
      sendJson(res, 200, { client: updated })
      return true
    }

    if (method === 'DELETE') {
      sendJson(res, 405, { error: 'Client hard delete is disabled. Archive the client instead to preserve history.' })
      return true
    }
  }

  // Owner-only: Archive / Restore client (Phase 2C-5A)
  const archiveMatch = pathname.match(/^\/api\/admin\/clients\/(.+)\/(archive|restore)$/)
  if (archiveMatch && (method === 'POST')) {
    if (!(await requireOwner(user, res, dbPath, 'UNAUTHORIZED_CLIENT_ARCHIVE_RESTORE', 'Only owner can archive or restore clients'))) return true
    const crf = decodeURIComponent(archiveMatch[1])
    const action = archiveMatch[2] // archive | restore
    const scope = action === 'archive' ? 'clients.archive' : 'clients.restore'
    const reason = String(body.reason || '').trim()
    if (action === 'archive' && !reason) {
      sendJson(res, 400, { error: 'Archive reason is required.' })
      return true
    }

    const idem = getIdempotencyKey(req, body)
    if (idem.error) {
      sendJson(res, 400, { error: idem.error })
      return true
    }
    const idemPayloadHash = idem.key
      ? hashIdempotencyPayload({ scope, actorId: user.userId, crf, action, reason: action === 'archive' ? reason : '' })
      : null

    const result = await mutateDb((live) => {
      if (idem.key) {
        const existing = findIdempotencyRecord(live, { scope, actorId: user.userId, key: idem.key })
        if (existing) {
          if (existing.requestHash !== idemPayloadHash) {
            return idempotencyErrorResult(409, 'Idempotency key has already been used with a different request payload.')
          }
          if (existing.status === 'completed') return buildIdempotencyReplay(existing)
          return idempotencyErrorResult(409, 'A matching request is already being processed. Please retry.')
        }
      }

      const idx = (live.clients || []).findIndex((c) => c.crf === crf)
      if (idx === -1) return { error: 'Client not found.', code: 404 }
      const client = live.clients[idx]
      const now = new Date().toISOString()

      if (action === 'archive') {
        if (isClientArchived(client)) {
          const response = { code: 200, body: { ok: true, client: enrichClientRecord(live, client, user), alreadyArchived: true } }
          if (idem.key) {
            storeIdempotencyRecord(live, {
              key: idem.key, scope, actorId: user.userId, actorRole: user.role, requestHash: idemPayloadHash,
              status: 'completed', resourceIds: { crf }, responseCode: response.code, responseBody: response.body,
              createdAt: now, updatedAt: now,
            })
          }
          return response
        }
        const prevStatus = ['Active', 'Inactive', 'Suspended'].includes(client.status) ? client.status : 'Active'
        const revokedAssignments = []
        live.employeeClientAssignments = (live.employeeClientAssignments || []).map((a) => {
          if (a.clientId === crf && a.status === 'Active') {
            revokedAssignments.push(a.assignmentId || a.employeeId)
            return { ...a, status: 'Revoked', updatedAt: now, assignedByAdminId: user.userId }
          }
          return a
        })
        live.clients[idx] = {
          ...client,
          status: 'Archived',
          previousStatusBeforeArchive: prevStatus,
          archivedAt: now,
          archivedBy: user.userId,
          archivedByName: user.name,
          archiveReason: reason.slice(0, 500),
          restoredAt: client.restoredAt || null,
          restoredBy: client.restoredBy || null,
          restoredByName: client.restoredByName || null,
        }
        appendAuditLog(live, {
          action: 'ARCHIVE_CLIENT',
          actorId: user.userId,
          actorRole: user.role,
          actorName: user.name,
          employeeId: null,
          clientIds: [crf],
          details: `Archived client ${client.name || crf} (${crf}). Reason: ${reason.slice(0, 300)}. Revoked active assignments: ${revokedAssignments.length}.`,
          status: 'Allowed',
        })
        const response = { code: 200, body: { ok: true, client: enrichClientRecord(live, live.clients[idx], user), revokedAssignments: revokedAssignments.length } }
        if (idem.key) {
          storeIdempotencyRecord(live, {
            key: idem.key, scope, actorId: user.userId, actorRole: user.role, requestHash: idemPayloadHash,
            status: 'completed', resourceIds: { crf }, responseCode: response.code, responseBody: response.body,
            createdAt: now, updatedAt: now,
          })
        }
        return response
      }

      // restore
      if (!isClientArchived(client)) {
        const response = { code: 200, body: { ok: true, client: enrichClientRecord(live, client, user), alreadyActive: true } }
        if (idem.key) {
          storeIdempotencyRecord(live, {
            key: idem.key, scope, actorId: user.userId, actorRole: user.role, requestHash: idemPayloadHash,
            status: 'completed', resourceIds: { crf }, responseCode: response.code, responseBody: response.body,
            createdAt: now, updatedAt: now,
          })
        }
        return response
      }
      const prev = ['Active', 'Inactive', 'Suspended'].includes(client.previousStatusBeforeArchive)
        ? client.previousStatusBeforeArchive
        : 'Active'
      live.clients[idx] = {
        ...client,
        status: prev,
        previousStatusBeforeArchive: null,
        archivedAt: client.archivedAt || null,
        archivedBy: client.archivedBy || null,
        archivedByName: client.archivedByName || null,
        archiveReason: typeof client.archiveReason === 'string' ? client.archiveReason : '',
        restoredAt: now,
        restoredBy: user.userId,
        restoredByName: user.name,
      }
      appendAuditLog(live, {
        action: 'RESTORE_CLIENT',
        actorId: user.userId,
        actorRole: user.role,
        actorName: user.name,
        employeeId: null,
        clientIds: [crf],
        details: `Restored client ${client.name || crf} (${crf}) to status ${prev}. Assignments were not auto-reactivated.`,
        status: 'Allowed',
      })
      const response = { code: 200, body: { ok: true, client: enrichClientRecord(live, live.clients[idx], user), restoredStatus: prev } }
      if (idem.key) {
        storeIdempotencyRecord(live, {
          key: idem.key, scope, actorId: user.userId, actorRole: user.role, requestHash: idemPayloadHash,
          status: 'completed', resourceIds: { crf }, responseCode: response.code, responseBody: response.body,
          createdAt: now, updatedAt: now,
        })
      }
      return response
    }, dbPath)

    if (result.replay) {
      sendJson(res, result.code, result.body)
      return true
    }
    sendJson(res, result.code || 200, result.error ? { error: result.error } : result.body)
    return true
  }


  // Employees list & creation (Owner only)
  if (method === 'GET' && pathname === '/api/employees') {
    if (!(await requireOwner(user, res, dbPath, 'UNAUTHORIZED_EMPLOYEES_READ', 'Non-owner attempted to list all employees'))) {
      return true
    }
    const totalClients = db.clients.length
    const verified = getVerifiedPayments(db)
    const enriched = db.employees.map((e) => {
      const assignedIds = [...getAssignedClientIds(db, e.id)]
      const count = assignedIds.length
      const assignmentStatus =
        count === 0 ? 'Unassigned' : count === totalClients && totalClients > 0 ? 'Full Access' : 'Active'
      const verifiedColl = verified
        .filter((p) => p.collectedByEmployeeId === e.id)
        .reduce((s, p) => s + Number(p.paid || 0), 0)
      const onlineState = isEmployeeOnline(db, e.id)
      const isTemporarilyBlocked = Boolean(e.loginBlockedUntil && Date.parse(e.loginBlockedUntil) > Date.now())
      return {
        ...e,
        coll: verifiedColl,
        clients: count,
        assignedClientCount: count,
        assignedClientIds: assignedIds,
        assignmentStatus,
        online: onlineState.online,
        onlineStatus: onlineState.online ? 'Online' : 'Offline',
        lastSeenAt: onlineState.lastSeenAt,
        isTemporarilyBlocked,
        displayAccountStatus: isTemporarilyBlocked ? 'Blocked' : e.status,
      }
    })
    sendJson(res, 200, { employees: enriched, totalClients })
    return true
  }

  if (method === 'POST' && pathname === '/api/employees') {
    if (!(await requireOwner(user, res, dbPath, 'UNAUTHORIZED_EMPLOYEE_CREATE', 'Non-owner attempted to create an employee'))) {
      return true
    }
    const id = String(body.id || '').trim()
    const name = String(body.name || '').trim()
    const username = String(body.username || '').trim().toLowerCase()
    if (!id || !name || !username) {
      sendJson(res, 400, { error: 'Employee ID, Full Name, and Username are required.' })
      return true
    }
    let initialPasswordHash = null
    if (body.initialPassword !== undefined && body.initialPassword !== null && body.initialPassword !== '') {
      const validation = validatePassword(body.initialPassword, { username })
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error })
        return true
      }
      initialPasswordHash = await hashPassword(body.initialPassword)
    }

    const result = await mutateDb((live) => {
      if (live.employees.some((e) => e.id === id || e.username.toLowerCase() === username)) {
        return { error: 'Employee ID or Username already exists.', code: 409 }
      }
      const emp = {
        id,
        username,
        name,
        zone: String(body.zone || 'Unassigned'),
        mobile: String(body.mobile || ''),
        coll: 0,
        status: String(body.status || 'Active'),
        credentialsVersion: 0,
      }
      if (initialPasswordHash) {
        applyPasswordHashToRecord(emp, initialPasswordHash)
      }
      live.employees.push(emp)
      appendAuditLog(live, {
        action: 'CREATE_EMPLOYEE',
        actorId: user.userId,
        actorRole: user.role,
        actorName: user.name,
        employeeId: emp.id,
        clientIds: [],
        details: `Registered employee ${emp.name} (${emp.id})`,
        status: 'Allowed',
      })
      return { employee: sanitizeEmployeeFields(emp), code: 201 }
    }, dbPath)

    sendJson(res, result.code, result.error ? { error: result.error } : { employee: result.employee })
    return true
  }

  // Payments (scoped on backend)
  if (method === 'GET' && pathname === '/api/payments') {
    const crfFilter = url.searchParams.get('crf')
    if (crfFilter && !canAccessClient(db, user, crfFilter)) {
      await denyAndLog(
        dbPath,
        user,
        'UNAUTHORIZED_PAYMENT_READ',
        user.employeeId || null,
        [crfFilter],
        `Blocked attempt to read payments for unassigned client ${crfFilter}`
      )
      sendJson(res, 403, { error: 'Access denied: cannot view payments for an unassigned client.' })
      return true
    }
    sendJson(res, 200, { payments: filterPaymentsForUser(db, user, crfFilter) })
    return true
  }

  if (method === 'POST' && pathname === '/api/payments') {
    if (user.role === 'client') {
      sendJson(res, 403, { error: 'Clients cannot record verified collection entries directly.' })
      return true
    }
    const crf = String(body.crf || '').trim()
    if (!crf) {
      sendJson(res, 400, { error: 'Client CRF is required.' })
      return true
    }
    if (!canAccessClient(db, user, crf)) {
      await denyAndLog(
        dbPath,
        user,
        'UNAUTHORIZED_PAYMENT_WRITE',
        user.employeeId || null,
        [crf],
        `Blocked attempt to collect payment for unassigned client ${crf}`
      )
      sendJson(res, 403, { error: 'Access denied: you can only record payments for assigned clients.' })
      return true
    }
    const amount = Number(body.amount || 0)
    if (!amount || amount <= 0) {
      sendJson(res, 400, { error: 'Payment amount must be greater than zero.' })
      return true
    }
    const idem = getIdempotencyKey(req, body)
    if (idem.error) {
      sendJson(res, 400, { error: idem.error })
      return true
    }
    const idemScope = 'payments.collect'
    const idemPayloadHash = idem.key
      ? hashIdempotencyPayload({
          scope: idemScope,
          actorId: user.userId,
          crf,
          amount,
          method: body.method || '',
          refNo: String(body.refNo || body.transactionId || '').trim(),
          isoDate: body.isoDate || '',
          month: body.month || '',
          year: body.year || '',
          plan: body.plan || '',
        })
      : null
    const result = await mutateDb((live) => {
      if (idem.key) {
        const existing = findIdempotencyRecord(live, { scope: idemScope, actorId: user.userId, key: idem.key })
        if (existing) {
          if (existing.requestHash !== idemPayloadHash) {
            return idempotencyErrorResult(409, 'Idempotency key has already been used with a different request payload.')
          }
          if (existing.status === 'completed') return buildIdempotencyReplay(existing)
          return idempotencyErrorResult(409, 'A matching request is already being processed. Please retry.')
        }
      }

      const client = live.clients.find((c) => c.crf === crf)
      if (!client) return { error: 'Client not found.', code: 404 }
      if (isClientArchived(client)) return { error: 'Client is archived. Restore the client before collecting payments.', code: 409 }
      const isoDate = String(body.isoDate || getTodayIso())
      const prevDue = Number(client.due || 0)
      const newBal = Math.max(0, prevDue - amount)
      client.due = newBal
      const billingMonth =
        body.month && body.year
          ? `${body.month} ${body.year}`
          : new Date(`${isoDate}T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

      const receiptNumber = nextSequenceId(
        live.payments.filter((p) => p.receiptNumber),
        'receiptNumber',
        'RCP-2026'
      )
      const payment = {
        inv: nextSequenceId(live.payments, 'inv', 'INV-2026'),
        receiptNumber,
        crf: client.crf,
        name: client.name,
        boxNumber: client.boxNumber || client.stb || '',
        stb: client.boxNumber || client.stb || '',
        plan: body.plan || client.plan,
        date: new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
        isoDate,
        billingMonth,
        method: String(body.method || 'Cash'),
        transactionId: String(body.refNo || body.transactionId || '').trim(),
        billedAmount: prevDue > 0 ? prevDue : amount,
        paid: amount,
        bal: newBal,
        status: newBal === 0 ? 'Paid' : 'Partial',
        verificationStatus: 'Verified',
        collectedByEmployeeId: user.employeeId || null,
        verifiedBy: user.name,
        verifiedAt: new Date().toISOString(),
      }
      live.payments.unshift(payment)

      if (user.employeeId) {
        const emp = live.employees.find((e) => e.id === user.employeeId)
        if (emp) emp.coll = Number(emp.coll || 0) + amount
        recordEmployeeActivity(
          live,
          user.employeeId,
          user.sessionId,
          `Recorded payment ${payment.inv} (₹${amount})`
        )
      }

      appendAuditLog(live, {
        action: 'RECORD_VERIFIED_PAYMENT',
        actorId: user.userId,
        actorRole: user.role,
        actorName: user.name,
        employeeId: user.employeeId || null,
        clientIds: [client.crf],
        details: `Recorded ${payment.status} payment ${payment.inv} (${receiptNumber}) ₹${amount} via ${payment.method}`,
        status: 'Allowed',
      })

      const response = { code: 201, body: { payment } }
      if (idem.key) {
        storeIdempotencyRecord(live, {
          key: idem.key,
          scope: idemScope,
          actorId: user.userId,
          actorRole: user.role,
          requestHash: idemPayloadHash,
          status: 'completed',
          resourceIds: { inv: payment.inv, receiptNumber: payment.receiptNumber, crf: payment.crf },
          responseCode: response.code,
          responseBody: response.body,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
      }
      return response
    }, dbPath)
    if (result.replay) {
      sendJson(res, result.code, result.body)
      return true
    }
    sendJson(res, result.code, result.error ? { error: result.error } : result.body)
    return true
  }

  // Client submits payment screenshot/ref for Admin verification (creates Pending record without receipt)
  if (method === 'POST' && pathname === '/api/client/submit-payment') {
    if (user.role !== 'client') {
      sendJson(res, 403, { error: 'Client account required.' })
      return true
    }
    const amount = Number(body.amount || 0)
    if (!amount || amount <= 0) {
      sendJson(res, 400, { error: 'Payment amount must be greater than zero.' })
      return true
    }
    const idem = getIdempotencyKey(req, body)
    if (idem.error) {
      sendJson(res, 400, { error: idem.error })
      return true
    }
    const idemScope = 'payments.client_submit'
    const idemPayloadHash = idem.key
      ? hashIdempotencyPayload({
          scope: idemScope,
          actorId: user.userId,
          clientId: user.clientId,
          amount,
          method: String(body.method || 'UPI'),
          transactionId: String(body.transactionId || '').trim(),
        })
      : null
    const result = await mutateDb((live) => {
      if (idem.key) {
        const existing = findIdempotencyRecord(live, { scope: idemScope, actorId: user.userId, key: idem.key })
        if (existing) {
          if (existing.requestHash !== idemPayloadHash) {
            return idempotencyErrorResult(409, 'Idempotency key has already been used with a different request payload.')
          }
          if (existing.status === 'completed') return buildIdempotencyReplay(existing)
          return idempotencyErrorResult(409, 'A matching request is already being processed. Please retry.')
        }
      }

      const client = live.clients.find((c) => c.crf === user.clientId)
      if (!client) return { error: 'Client not found.', code: 404 }
      if (isClientArchived(client)) return { error: 'Client is archived. Contact admin to restore the account before submitting payment.', code: 409 }
      const isoDate = getTodayIso()
      const payment = {
        inv: nextSequenceId(live.payments, 'inv', 'INV-2026'),
        receiptNumber: null,
        crf: client.crf,
        name: client.name,
        boxNumber: client.boxNumber || client.stb || '',
        stb: client.boxNumber || client.stb || '',
        plan: client.plan,
        date: new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
        isoDate,
        billingMonth: new Date(`${isoDate}T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
        method: String(body.method || 'UPI'),
        transactionId: String(body.transactionId || '').trim(),
        billedAmount: Number(client.due || amount),
        paid: amount,
        bal: Math.max(0, Number(client.due || 0) - amount),
        status: 'Pending',
        verificationStatus: 'Pending',
        collectedByEmployeeId: null,
        verifiedBy: null,
        verifiedAt: null,
      }
      live.payments.unshift(payment)
      const response = { code: 201, body: { payment } }
      if (idem.key) {
        storeIdempotencyRecord(live, {
          key: idem.key,
          scope: idemScope,
          actorId: user.userId,
          actorRole: user.role,
          requestHash: idemPayloadHash,
          status: 'completed',
          resourceIds: { inv: payment.inv, crf: payment.crf },
          responseCode: response.code,
          responseBody: response.body,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
      }
      return response
    }, dbPath)
    if (result.replay) {
      sendJson(res, result.code, result.body)
      return true
    }
    sendJson(res, result.code, result.error ? { error: result.error } : result.body)
    return true
  }

  // Digital Receipts (ONLY Verified payments; backend-scoped)
  if (method === 'GET' && pathname === '/api/receipts') {
    const crfFilter = url.searchParams.get('crf')
    if (crfFilter && !canAccessClient(db, user, crfFilter)) {
      sendJson(res, 403, { error: 'Access denied: cannot view receipts for an unassigned client.' })
      return true
    }
    const scoped = filterPaymentsForUser(db, user, crfFilter).filter(
      (p) => p.verificationStatus === 'Verified' && p.receiptNumber
    )
    sendJson(res, 200, { receipts: scoped.map((p) => formatReceiptRecord(db, p)) })
    return true
  }

  const receiptMatch = pathname.match(/^\/api\/receipts\/([^/]+)$/)
  if (method === 'GET' && receiptMatch) {
    const id = decodeURIComponent(receiptMatch[1])
    const found = db.payments.find((p) => p.receiptNumber === id || p.inv === id)
    if (!found) {
      sendJson(res, 404, { error: 'Receipt not found.' })
      return true
    }
    if (!canAccessClient(db, user, found.crf)) {
      await denyAndLog(
        dbPath,
        user,
        'UNAUTHORIZED_RECEIPT_READ',
        user.employeeId || null,
        [found.crf],
        `Blocked attempt to read receipt ${id} for unassigned client ${found.crf}`
      )
      sendJson(res, 403, { error: 'Access denied: you do not have permission to view this receipt.' })
      return true
    }
    if (found.verificationStatus !== 'Verified' || !found.receiptNumber) {
      sendJson(res, 403, { error: 'Digital receipt is available only after payment verification.' })
      return true
    }
    sendJson(res, 200, { receipt: formatReceiptRecord(db, found) })
    return true
  }

  // Complaints (scoped on backend)
  if (method === 'GET' && pathname === '/api/complaints') {
    sendJson(res, 200, { complaints: filterComplaintsForUser(db, user) })
    return true
  }

  const complaintMatch = pathname.match(/^\/api\/complaints\/([^/]+)$/)
  if (complaintMatch && (method === 'PATCH' || method === 'PUT')) {
    if (user.role === 'client') {
      sendJson(res, 403, { error: 'Permission denied.' })
      return true
    }
    const id = decodeURIComponent(complaintMatch[1])
    const existing = db.complaints.find((c) => c.id === id)
    if (!existing) {
      sendJson(res, 404, { error: 'Complaint not found.' })
      return true
    }
    if (!canAccessClient(db, user, existing.crf)) {
      await denyAndLog(
        dbPath,
        user,
        'UNAUTHORIZED_COMPLAINT_WRITE',
        user.employeeId || null,
        [existing.crf],
        `Blocked attempt to update complaint ${id} for unassigned client ${existing.crf}`
      )
      sendJson(res, 403, { error: 'Access denied: complaint belongs to an unassigned client.' })
      return true
    }
    const updated = await mutateDb((live) => {
      const target = live.complaints.find((c) => c.id === id)
      if (!target) return null
      if (body.status) target.status = body.status
      if (user.role === 'employee' && user.employeeId) {
        recordEmployeeActivity(
          live,
          user.employeeId,
          user.sessionId,
          `Updated complaint ${id} (${target.status})`
        )
      }
      return target
    }, dbPath)
    sendJson(res, 200, { complaint: updated })
    return true
  }

  // Employee Dashboard (backend-scoped KPIs, real performance & assigned clients)
  if (method === 'GET' && pathname === '/api/employee/dashboard') {
    if (user.role !== 'employee' && user.role !== 'owner') {
      sendJson(res, 403, { error: 'Employee console access required.' })
      return true
    }
    const empId = user.role === 'employee' ? user.employeeId : url.searchParams.get('employeeId') || db.employees[0]?.id
    const todayStr = url.searchParams.get('today') || url.searchParams.get('date') || getTodayIso()
    const perf = getEmployeePerformanceReport(db, { employeeId: empId, todayStr }).employees[0]
    const assignedIds = getAssignedClientIds(db, empId)
    const assignedClients = db.clients
      .filter((c) => assignedIds.has(c.crf))
      .map((c) => enrichClientRecord(db, c, user))
    const activeClients = assignedClients.filter((c) => c.status === 'Active').length
    const pendingAmount = assignedClients.reduce((sum, c) => sum + Number(c.due || 0), 0)
    const receivedAmount = perf?.totalCollections || 0

    sendJson(res, 200, {
      employee: db.employees.find((e) => e.id === empId) || null,
      stats: {
        totalAssigned: assignedClients.length,
        activeClients,
        pendingCustomerCount: perf?.pendingCustomerCount || 0,
        pendingAmount,
        receivedAmount,
        todayCollection: perf?.todayCollection || 0,
        monthlyCollection: perf?.monthlyCollection || 0,
        successfulPaymentCount: perf?.successfulPaymentCount || 0,
      },
      clients: assignedClients,
      collectionHistory: perf?.collectionHistory || [],
    })
    return true
  }

  // Client Dashboard summary (scoped strictly to logged-in client)
  if (method === 'GET' && pathname === '/api/client/dashboard') {
    if (user.role !== 'client') {
      sendJson(res, 403, { error: 'Client account required.' })
      return true
    }
    const client = sanitizeClientFields(db.clients.find((c) => c.crf === user.clientId))
    const ownPayments = db.payments.filter((p) => p.crf === user.clientId)
    const ownReceipts = ownPayments
      .filter((p) => p.verificationStatus === 'Verified' && p.receiptNumber)
      .map((p) => formatReceiptRecord(db, p))
    sendJson(res, 200, {
      client,
      payments: ownPayments,
      receipts: ownReceipts,
      paymentQr: sanitizePublicPaymentQr(db.paymentQr),
    })
    return true
  }

  // Admin-only routes
  if (pathname.startsWith('/api/admin/')) {
    if (!(await requireOwner(user, res, dbPath, 'UNAUTHORIZED_ADMIN_ACCESS', `Blocked ${pathname} access by ${user.role}`))) {
      return true
    }

    // Owner Dashboard live summary + Daily Collection snapshot
    if (method === 'GET' && pathname === '/api/admin/dashboard-summary') {
      const todayStr = getTodayIso()
      const daily = getDailyCollectionReport(db, { mode: 'daily', todayStr })
      const pendingQueue = db.payments.filter((p) => p.verificationStatus === 'Pending')
      const activeEmployees = db.employees.filter((e) => e.status === 'Active').length
      const activeClients = db.clients.filter((c) => c.status === 'Active').length
      const inactiveClients = db.clients.filter((c) => c.status === 'Inactive').length
      const suspendedClients = db.clients.filter((c) => c.status === 'Suspended').length
      const archivedClients = db.clients.filter((c) => c.status === 'Archived').length
      const verifiedRevenue = getVerifiedPayments(db).reduce((s, p) => s + Number(p.paid || 0), 0)
      const pendingDues = db.clients.filter((c) => c.status !== 'Archived').reduce((s, c) => s + Number(c.due || 0), 0)
      const pendingClientCount = db.clients.filter((c) => c.status !== 'Archived' && Number(c.due || 0) > 0).length
      const clientByCrf = new Map(db.clients.map((c) => [c.crf, c]))
      const internalNotes = (db.clientNotes || [])
        .filter((n) => String(n.description || '').trim())
        .map((n) => {
          const client = clientByCrf.get(n.crf)
          return {
            crf: n.crf,
            clientName: client?.name || n.crf,
            boxNumber: client?.boxNumber || client?.stb || '',
            due: Number(client?.due || 0),
            status: client?.status || 'Active',
            description: n.description,
            updatedAt: n.updatedAt,
            updatedByName: n.updatedByName || 'Admin',
          }
        })
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      const clientsSummary = db.clients.map((c) => ({
        crf: c.crf,
        name: c.name,
        boxNumber: c.boxNumber || c.stb || '',
        due: Number(c.due || 0),
        status: c.status,
      }))

      const onlineEmployees = db.employees.filter((e) => isEmployeeOnline(db, e.id).online).length
      const unreadEmployeeAlerts = (db.employeeNotifications || []).filter((n) => !n.read).length

      sendJson(res, 200, {
        todayStr,
        kpis: {
          totalEmployees: db.employees.length,
          activeEmployees,
          onlineEmployees,
          unreadEmployeeAlerts,
          totalClients: db.clients.length,
          activeClients,
          inactiveClients,
          suspendedClients,
          archivedClients,
          pendingVerifications: pendingQueue.length,
          pendingAmount: pendingDues,
          pendingClientCount,
          receivedPayments: verifiedRevenue,
        },
        dailyCollection: daily,
        pendingQueue,
        internalNotes,
        clientsSummary,
        paymentQr: sanitizePublicPaymentQr(db.paymentQr),
      })
      return true
    }

    // Payment Verifications
    if (method === 'GET' && pathname === '/api/admin/verifications') {
      const queue = db.payments.filter((p) => p.verificationStatus === 'Pending')
      const history = db.payments.filter((p) => p.verificationStatus === 'Verified' || p.verificationStatus === 'Rejected')
      sendJson(res, 200, { queue, history })
      return true
    }

    const verifyMatch = pathname.match(/^\/api\/admin\/verifications\/([^/]+)\/decide$/)
    if (method === 'POST' && verifyMatch) {
      const inv = decodeURIComponent(verifyMatch[1])
      const decision = body.decision === 'Rejected' ? 'Rejected' : body.decision === 'Approved' ? 'Approved' : null
      if (!decision) {
        sendJson(res, 400, { error: 'decision must be Approved or Rejected.' })
        return true
      }
      const idem = getIdempotencyKey(req, body)
      if (idem.error) {
        sendJson(res, 400, { error: idem.error })
        return true
      }
      const idemScope = 'payments.verify_decide'
      const idemPayloadHash = idem.key
        ? hashIdempotencyPayload({
            scope: idemScope,
            actorId: user.userId,
            inv,
            decision,
            notes: String(body.notes || '').trim(),
          })
        : null

      const result = await mutateDb((live) => {
        if (idem.key) {
          const existing = findIdempotencyRecord(live, { scope: idemScope, actorId: user.userId, key: idem.key })
          if (existing) {
            if (existing.requestHash !== idemPayloadHash) {
              return idempotencyErrorResult(409, 'Idempotency key has already been used with a different request payload.')
            }
            if (existing.status === 'completed') return buildIdempotencyReplay(existing)
            return idempotencyErrorResult(409, 'A matching request is already being processed. Please retry.')
          }
        }

        const payment = live.payments.find((p) => p.inv === inv)
        if (!payment) return { error: 'Payment record not found.', code: 404 }
        if (payment.verificationStatus !== 'Pending') {
          return { error: `Payment ${inv} has already been ${payment.verificationStatus}.`, code: 409 }
        }
        const nowIso = new Date().toISOString()

        const decisionClient = live.clients.find((c) => c.crf === payment.crf)
        if (decisionClient && isClientArchived(decisionClient)) {
          return { error: 'Client is archived. Restore the client before approving or rejecting this pending verification.', code: 409 }
        }

        if (decision === 'Approved') {
          const client = decisionClient
          if (client) {
            const newBal = Math.max(0, Number(client.due || 0) - Number(payment.paid || 0))
            client.due = newBal
            payment.bal = newBal
          }
          payment.verificationStatus = 'Verified'
          payment.status = Number(payment.bal || 0) === 0 ? 'Paid' : 'Partial'
          payment.receiptNumber = nextSequenceId(
            live.payments.filter((p) => p.receiptNumber),
            'receiptNumber',
            'RCP-2026'
          )
          payment.verifiedBy = user.name
          payment.verifiedAt = nowIso
          payment.notes = body.notes || '�?"'

          if (payment.collectedByEmployeeId) {
            const emp = live.employees.find((e) => e.id === payment.collectedByEmployeeId)
            if (emp) emp.coll = Number(emp.coll || 0) + Number(payment.paid || 0)
          }

          appendAuditLog(live, {
            action: 'VERIFY_PAYMENT_APPROVED',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: payment.collectedByEmployeeId || null,
            clientIds: [payment.crf],
            details: `Verified ${payment.inv} (₹${payment.paid}) �?" Issued receipt ${payment.receiptNumber}`,
            status: 'Allowed',
          })
        } else {
          payment.verificationStatus = 'Rejected'
          payment.status = 'Rejected'
          payment.receiptNumber = null
          payment.verifiedBy = user.name
          payment.verifiedAt = nowIso
          payment.notes = body.notes || 'Reference mismatch'

          appendAuditLog(live, {
            action: 'VERIFY_PAYMENT_REJECTED',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: payment.collectedByEmployeeId || null,
            clientIds: [payment.crf],
            details: `Rejected ${payment.inv} (₹${payment.paid}) �?" No receipt issued`,
            status: 'Allowed',
          })
        }

        const response = { code: 200, body: { payment } }
        if (idem.key) {
          storeIdempotencyRecord(live, {
            key: idem.key,
            scope: idemScope,
            actorId: user.userId,
            actorRole: user.role,
            requestHash: idemPayloadHash,
            status: 'completed',
            resourceIds: { inv: payment.inv, receiptNumber: payment.receiptNumber || null, crf: payment.crf, decision },
            responseCode: response.code,
            responseBody: response.body,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
        }
        return response
      }, dbPath)

      if (result.replay) {
        sendJson(res, result.code, result.body)
        return true
      }
      sendJson(res, result.code, result.error ? { error: result.error } : result.body)
      return true
    }

    // Daily / Weekly / Monthly Collection Reports
    if (method === 'GET' && pathname === '/api/admin/reports/collections') {
      const report = getDailyCollectionReport(db, {
        date: url.searchParams.get('date') || undefined,
        from: url.searchParams.get('from') || undefined,
        to: url.searchParams.get('to') || undefined,
        mode: url.searchParams.get('mode') || 'daily',
        employeeId: url.searchParams.get('employeeId') || '',
        method: url.searchParams.get('method') || '',
      })
      sendJson(res, 200, report)
      return true
    }

    // Employee Performance Reports
    if (method === 'GET' && pathname === '/api/admin/reports/employee-performance') {
      const report = getEmployeePerformanceReport(db, {
        from: url.searchParams.get('from') || undefined,
        to: url.searchParams.get('to') || undefined,
        employeeId: url.searchParams.get('employeeId') || '',
        todayStr: url.searchParams.get('today') || url.searchParams.get('date') || undefined,
      })
      sendJson(res, 200, report)
      return true
    }

    // Expenses & Profit/Loss
    if (method === 'GET' && pathname === '/api/admin/expenses') {
      const from = url.searchParams.get('from') || ''
      const to = url.searchParams.get('to') || ''
      const category = url.searchParams.get('category') || ''
      const statusFilter = String(url.searchParams.get('status') || 'active').trim().toLowerCase()
      const normalizedStatus = ['active', 'voided', 'all'].includes(statusFilter) ? statusFilter : 'active'
      const expenses = (db.expenses || []).map(normalizeExpenseRecord).filter((e) => {
        if (normalizedStatus === 'active' && !isActiveExpense(e)) return false
        if (normalizedStatus === 'voided' && !isVoidedExpense(e)) return false
        if (from && e.date < from) return false
        if (to && e.date > to) return false
        if (category && e.category !== category) return false
        return true
      })
      sendJson(res, 200, { expenses, categories: EXPENSE_CATEGORIES, statusFilter: normalizedStatus })
      return true
    }

    if (method === 'POST' && pathname === '/api/admin/expenses') {
      const title = String(body.title || '').trim()
      const category = String(body.category || '').trim()
      const amount = Number(body.amount || 0)
      const date = String(body.date || getTodayIso()).trim()
      const paymentMethod = String(body.paymentMethod || 'Cash').trim()
      const description = String(body.description || '').trim()

      if (!title || !EXPENSE_CATEGORIES.includes(category) || !amount || amount <= 0 || !date) {
        sendJson(res, 400, { error: 'Valid title, category, date, and positive amount are required.' })
        return true
      }

      const result = await mutateDb((live) => {
        const duplicate = (live.expenses || []).map(normalizeExpenseRecord).some(
          (e) =>
            isActiveExpense(e) &&
            String(e.title || '').toLowerCase() === title.toLowerCase() &&
            e.category === category &&
            Number(e.amount) === amount &&
            e.date === date
        )
        if (duplicate) {
          return { error: 'Duplicate expense detected (same title, category, amount, and date).', code: 409 }
        }
        const nowIso = new Date().toISOString()
        const expense = {
          expenseId: nextSequenceId(live.expenses, 'expenseId', 'EXP'),
          title,
          category,
          amount,
          date,
          description,
          paymentMethod,
          status: 'Active',
          voidedAt: null,
          voidedBy: null,
          voidedByName: null,
          voidReason: '',
          addedBy: user.name,
          createdAt: nowIso,
          updatedAt: nowIso,
          history: [],
        }
        const createdEntry = buildExpenseHistoryEntry(live, {
          action: 'CREATED',
          actorUser: user,
          before: null,
          after: getExpenseSnapshot(expense),
          changedFields: ['title', 'category', 'amount', 'date', 'description', 'paymentMethod', 'status'],
        })
        expense.history.push(createdEntry)
        live.expenses.unshift(expense)
        appendAuditLog(live, {
          action: 'CREATE_EXPENSE',
          actorId: user.userId,
          actorRole: user.role,
          actorName: user.name,
          employeeId: null,
          clientIds: [],
          details: `Added expense ${expense.expenseId}: ${title} (${category}) ₹${amount}`,
          status: 'Allowed',
        })
        return { expense, code: 201 }
      }, dbPath)

      sendJson(res, result.code, result.error ? { error: result.error } : { expense: result.expense })
      return true
    }

    const expenseVoidMatch = pathname.match(/^\/api\/admin\/expenses\/([^/]+)\/void$/)
    if (expenseVoidMatch && method === 'POST') {
      const expenseId = decodeURIComponent(expenseVoidMatch[1])
      const reason = String(body.reason || '').trim()
      if (reason.length < 2) {
        sendJson(res, 400, { error: 'Void reason is required.' })
        return true
      }
      const idem = getIdempotencyKey(req, body)
      if (idem.error) { sendJson(res, 400, { error: idem.error }); return true }
      const idemScope = 'expenses.void'
      const idemPayloadHash = idem.key
        ? hashIdempotencyPayload({ scope: idemScope, actorId: user.userId, expenseId, action: 'void', reason })
        : null
      const result = await mutateDb((live) => {
        if (idem.key) {
          const existing = findIdempotencyRecord(live, { scope: idemScope, actorId: user.userId, key: idem.key })
          if (existing) {
            if (existing.requestHash !== idemPayloadHash) {
              return idempotencyErrorResult(409, 'Idempotency key has already been used with a different request payload.')
            }
            if (existing.status === 'completed') return buildIdempotencyReplay(existing)
            return idempotencyErrorResult(409, 'A matching request is already being processed. Please retry.')
          }
        }
        const target = (live.expenses || []).find((e) => e.expenseId === expenseId)
        if (!target) return { error: 'Expense not found.', code: 404 }
        const normalized = normalizeExpenseRecord(target)
        Object.assign(target, normalized)
        if (isVoidedExpense(target)) {
          const response = { code: 200, body: { expense: target, alreadyVoided: true } }
          if (idem.key) {
            storeIdempotencyRecord(live, {
              key: idem.key, scope: idemScope, actorId: user.userId, actorRole: user.role, requestHash: idemPayloadHash,
              status: 'completed', resourceIds: { expenseId: target.expenseId }, responseCode: response.code, responseBody: response.body,
              createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
            })
          }
          return response
        }
        const before = getExpenseSnapshot(target)
        const nowIso = new Date().toISOString()
        target.status = 'Voided'
        target.voidedAt = nowIso
        target.voidedBy = user.userId
        target.voidedByName = user.name
        target.voidReason = reason
        target.updatedAt = nowIso
        const after = getExpenseSnapshot(target)
        const historyEntry = buildExpenseHistoryEntry(live, { action: 'VOIDED', actorUser: user, reason, before, after, changedFields: ['status', 'voidedAt', 'voidedBy', 'voidedByName', 'voidReason'] })
        if (!Array.isArray(target.history)) target.history = []
        target.history.push(historyEntry)
        appendAuditLog(live, {
          action: 'VOID_EXPENSE',
          actorId: user.userId,
          actorRole: user.role,
          actorName: user.name,
          employeeId: null,
          clientIds: [],
          details: `Voided expense ${expenseId}: ${target.title} ₹${target.amount} (${reason})`,
          status: 'Allowed',
        })
        const response = { code: 200, body: { expense: target, voided: true } }
        if (idem.key) {
          storeIdempotencyRecord(live, {
            key: idem.key, scope: idemScope, actorId: user.userId, actorRole: user.role, requestHash: idemPayloadHash,
            status: 'completed', resourceIds: { expenseId: target.expenseId }, responseCode: response.code, responseBody: response.body,
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          })
        }
        return response
      }, dbPath)
      if (result.replay) { sendJson(res, result.code, result.body); return true }
      sendJson(res, result.code, result.error ? { error: result.error } : result.body)
      return true
    }

    const expenseHistoryMatch = pathname.match(/^\/api\/admin\/expenses\/([^/]+)\/history$/)
    if (expenseHistoryMatch && method === 'GET') {
      const expenseId = decodeURIComponent(expenseHistoryMatch[1])
      const expense = (db.expenses || []).map(normalizeExpenseRecord).find((e) => e.expenseId === expenseId)
      if (!expense) { sendJson(res, 404, { error: 'Expense not found.' }); return true }
      sendJson(res, 200, { expenseId, history: Array.isArray(expense.history) ? expense.history : [] })
      return true
    }

    const expenseMatch = pathname.match(/^\/api\/admin\/expenses\/([^/]+)$/)
    if (expenseMatch) {
      const expenseId = decodeURIComponent(expenseMatch[1])

      if (method === 'PUT' || method === 'PATCH') {
        const title = String(body.title || '').trim()
        const category = String(body.category || '').trim()
        const amount = Number(body.amount || 0)
        const date = String(body.date || '').trim()
        const description = String(body.description || '').trim()
        const paymentMethod = String(body.paymentMethod || 'Cash').trim()

        if (!title || !EXPENSE_CATEGORIES.includes(category) || !amount || amount <= 0 || !date) {
          sendJson(res, 400, { error: 'Valid title, category, date, and positive amount are required.' })
          return true
        }

        const result = await mutateDb((live) => {
          const target = (live.expenses || []).find((e) => e.expenseId === expenseId)
          if (!target) return { error: 'Expense not found.', code: 404 }
          const normalized = normalizeExpenseRecord(target)
          Object.assign(target, normalized)
          if (isVoidedExpense(target)) return { error: 'Voided expense cannot be edited.', code: 409 }
          const duplicate = (live.expenses || []).map(normalizeExpenseRecord).some(
            (e) =>
              e.expenseId !== expenseId &&
              isActiveExpense(e) &&
              String(e.title || '').toLowerCase() === title.toLowerCase() &&
              e.category === category &&
              Number(e.amount) === amount &&
              e.date === date
          )
          if (duplicate) {
            return { error: 'Another expense with identical title, category, amount, and date already exists.', code: 409 }
          }
          const before = getExpenseSnapshot(target)
          target.title = title
          target.category = category
          target.amount = amount
          target.date = date
          target.description = description
          target.paymentMethod = paymentMethod
          target.updatedAt = new Date().toISOString()
          const after = getExpenseSnapshot(target)
          const changedFields = ['title','category','amount','date','description','paymentMethod'].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
          if (changedFields.length > 0) {
            if (!Array.isArray(target.history)) target.history = []
            target.history.push(buildExpenseHistoryEntry(live, { action: 'EDITED', actorUser: user, before, after, changedFields }))
          }

          appendAuditLog(live, {
            action: 'UPDATE_EXPENSE',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: null,
            clientIds: [],
            details: `Updated expense ${expenseId}: ${title} ₹${amount}`,
            status: 'Allowed',
          })
          return { expense: target, code: 200 }
        }, dbPath)

        sendJson(res, result.code, result.error ? { error: result.error } : { expense: result.expense })
        return true
      }

      if (method === 'DELETE') {
        sendJson(res, 405, { error: 'Hard delete is disabled for expenses. Use POST /api/admin/expenses/:expenseId/void with a reason.' })
        return true
      }
    }

    if (method === 'GET' && pathname === '/api/admin/profit-loss') {
      const month = url.searchParams.get('month') || getTodayIso().slice(0, 7)
      sendJson(res, 200, getProfitLossReport(db, { month }))
      return true
    }

    // Automatic Due Reminders
    if (method === 'GET' && pathname === '/api/admin/reminders') {
      const channelsStatus = {
        whatsapp: getChannelStatus(db, 'whatsapp'),
        sms: getChannelStatus(db, 'sms'),
        email: getChannelStatus(db, 'email'),
      }
      const pendingClients = db.clients.filter((c) => c.status !== 'Archived' && Number(c.due || 0) > 0).map((c) => sanitizeClientFields(c))
      sendJson(res, 200, {
        settings: db.reminderSettings,
        channelsStatus,
        logs: db.reminderLogs,
        pendingClients,
      })
      return true
    }

    if (method === 'PUT' && pathname === '/api/admin/reminders/settings') {
      const updated = await mutateDb((live) => {
        const cur = live.reminderSettings
        if (body.schedules) {
          cur.schedules = {
            ...cur.schedules,
            ...body.schedules,
          }
        }
        if (body.channels) {
          for (const key of ['whatsapp', 'sms', 'email']) {
            if (body.channels[key]) {
              const incoming = body.channels[key]
              cur.channels[key] = {
                ...cur.channels[key],
                enabled: Boolean(incoming.enabled),
                webhookUrl: incoming.webhookUrl !== undefined ? String(incoming.webhookUrl).trim() : cur.channels[key].webhookUrl,
                accountLabel: incoming.accountLabel !== undefined ? String(incoming.accountLabel).trim() : cur.channels[key].accountLabel,
                senderId: incoming.senderId !== undefined ? String(incoming.senderId).trim() : cur.channels[key].senderId,
                fromEmail: incoming.fromEmail !== undefined ? String(incoming.fromEmail).trim() : cur.channels[key].fromEmail,
                hasCredentials:
                  incoming.hasCredentials !== undefined
                    ? Boolean(incoming.hasCredentials)
                    : cur.channels[key].hasCredentials,
              }
            }
          }
        }
        if (body.templates) {
          cur.templates = { ...cur.templates, ...body.templates }
        }
        cur.updatedAt = new Date().toISOString()
        cur.updatedBy = user.userId
        appendAuditLog(live, {
          action: 'UPDATE_REMINDER_SETTINGS',
          actorId: user.userId,
          actorRole: user.role,
          actorName: user.name,
          employeeId: null,
          clientIds: [],
          details: 'Updated due reminder schedule, templates, or channel configuration',
          status: 'Allowed',
        })
        return cur
      }, dbPath)

      sendJson(res, 200, {
        settings: updated,
        channelsStatus: {
          whatsapp: getChannelStatus(await readDb(dbPath), 'whatsapp'),
          sms: getChannelStatus(await readDb(dbPath), 'sms'),
          email: getChannelStatus(await readDb(dbPath), 'email'),
        },
      })
      return true
    }

    if (method === 'POST' && pathname === '/api/admin/reminders/run') {
      const liveDb = await readDb(dbPath)
      const sweepResult = await runReminderSweep(liveDb, {
        todayStr: body.todayStr || getTodayIso(),
        triggeredBy: 'manual',
        adminUser: user,
      })
      await writeDb(liveDb, dbPath)
      sendJson(res, 200, { ...sweepResult, logs: liveDb.reminderLogs })
      return true
    }

    // Employee-Client Assignment Management
    if (method === 'GET' && pathname === '/api/admin/assignments') {
      const empFilter = url.searchParams.get('employeeId')
      const statusFilter = url.searchParams.get('status')
      const empById = new Map(db.employees.map((e) => [e.id, e]))
      const clientById = new Map(db.clients.map((c) => [c.crf, c]))

      let assignments = db.employeeClientAssignments.map((a) => ({
        ...a,
        employeeName: empById.get(a.employeeId)?.name || a.employeeId,
        employeeZone: empById.get(a.employeeId)?.zone || '—',
        clientName: clientById.get(a.clientId)?.name || a.clientId,
        clientPlan: clientById.get(a.clientId)?.plan || '—',
        clientStatus: clientById.get(a.clientId)?.status || '—',
      }))
      if (empFilter) assignments = assignments.filter((a) => a.employeeId === empFilter)
      if (statusFilter) assignments = assignments.filter((a) => a.status === statusFilter)

      const totalClients = db.clients.length
      const employees = db.employees.map((e) => {
        const assignedIds = [...getAssignedClientIds(db, e.id)]
        const count = assignedIds.length
        const assignmentStatus =
          count === 0 ? 'Unassigned' : count === totalClients && totalClients > 0 ? 'Full Access' : 'Active'
        return {
          ...e,
          assignedClientCount: count,
          assignedClientIds: assignedIds,
          assignmentStatus,
        }
      })

      const clients = db.clients.map((c) => enrichClientRecord(db, c, user))
      sendJson(res, 200, { assignments, employees, clients })
      return true
    }

    const syncMatch = pathname.match(/^\/api\/admin\/assignments\/([^/]+)$/)
    if (method === 'PUT' && syncMatch) {
      const employeeId = decodeURIComponent(syncMatch[1])
      if (!Array.isArray(body.clientIds)) {
        sendJson(res, 400, { error: 'clientIds must be an array.' })
        return true
      }
      const result = await mutateDb(
        (live) =>
          syncEmployeeAssignments(live, {
            employeeId,
            clientIds: body.clientIds,
            adminUser: user,
            selectAll: Boolean(body.selectAll),
          }),
        dbPath
      )
      sendJson(res, result.code || 200, result.error ? { error: result.error } : result)
      return true
    }

    if (method === 'POST' && pathname === '/api/admin/assignments') {
      const employeeId = String(body.employeeId || '').trim()
      const clientIds = Array.isArray(body.clientIds)
        ? body.clientIds
        : body.clientId
          ? [body.clientId]
          : []
      if (!employeeId || !clientIds.length) {
        sendJson(res, 400, { error: 'employeeId and clientId/clientIds are required.' })
        return true
      }
      const result = await mutateDb((live) => {
        const current = getAssignedClientIds(live, employeeId)
        for (const cid of clientIds) current.add(String(cid).trim())
        return syncEmployeeAssignments(live, {
          employeeId,
          clientIds: [...current],
          adminUser: user,
        })
      }, dbPath)
      sendJson(res, result.code || 200, result.error ? { error: result.error } : result)
      return true
    }

    const revokeEmpMatch = pathname.match(/^\/api\/admin\/assignments\/employee\/([^/]+)$/)
    if (method === 'DELETE' && revokeEmpMatch) {
      const employeeId = decodeURIComponent(revokeEmpMatch[1])
      const result = await mutateDb(
        (live) =>
          syncEmployeeAssignments(live, {
            employeeId,
            clientIds: [],
            adminUser: user,
          }),
        dbPath
      )
      sendJson(res, result.code || 200, result.error ? { error: result.error } : result)
      return true
    }

    const revokeSingleMatch = pathname.match(/^\/api\/admin\/assignments\/([^/]+)$/)
    if (method === 'DELETE' && revokeSingleMatch) {
      const assignmentId = decodeURIComponent(revokeSingleMatch[1])
      const result = await mutateDb((live) => {
        const target = live.employeeClientAssignments.find((a) => a.assignmentId === assignmentId)
        if (!target) return { error: 'Assignment not found.', code: 404 }
        if (target.status !== 'Revoked') {
          target.status = 'Revoked'
          target.updatedAt = new Date().toISOString()
          target.assignedByAdminId = user.userId
          const emp = live.employees.find((e) => e.id === target.employeeId)
          appendAuditLog(live, {
            action: 'REVOKE_CLIENT_ACCESS',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: target.employeeId,
            clientIds: [target.clientId],
            details: `Revoked ${target.clientId} from ${emp?.name || target.employeeId} (${assignmentId})`,
            status: 'Allowed',
          })
        }
        return { assignment: target, code: 200 }
      }, dbPath)
      sendJson(res, result.code, result.error ? { error: result.error } : { assignment: result.assignment })
      return true
    }

    if (method === 'GET' && pathname === '/api/admin/audit-logs') {
      sendJson(res, 200, { auditLogs: db.auditLogs })
      return true
    }

    // Admin-only: Edit Client Due Amount (maintains history & never creates fake payments)
    const adminDueMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/due$/)
    if (adminDueMatch && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      const crf = decodeURIComponent(adminDueMatch[1])
      const rawNewDue = body.newDue
      if (rawNewDue === undefined || rawNewDue === null || rawNewDue === '') {
        sendJson(res, 400, { error: 'Corrected due amount is required.' })
        return true
      }
      const newDue = Number(rawNewDue)
      if (!Number.isFinite(newDue) || newDue < 0) {
        sendJson(res, 400, { error: 'Due amount must be a valid non-negative number.' })
        return true
      }
      const reason = String(body.reason || '').trim()
      if (reason.length < 2) {
        sendJson(res, 400, { error: 'Please provide a reason for changing the due amount.' })
        return true
      }
      if (reason.length > 500) {
        sendJson(res, 400, { error: 'Reason must be 500 characters or fewer.' })
        return true
      }

      const result = await mutateDb((live) => {
        const client = live.clients.find((c) => c.crf === crf)
        if (!client) return { error: 'Client not found.', code: 404 }
        if (isClientArchived(client)) return { error: 'Client is archived. Restore the client before adjusting due.', code: 409 }
        const previousDue = Number(client.due || 0)
        if (newDue === previousDue) {
          return { error: 'New due amount must be different from the current due amount.', code: 400 }
        }

        const nowIso = new Date().toISOString()
        client.due = newDue

        const adjustment = {
          adjustmentId: nextSequenceId(live.dueAdjustments, 'adjustmentId', 'DUE'),
          crf: client.crf,
          clientName: client.name,
          previousDue,
          newDue,
          difference: newDue - previousDue,
          reason,
          changedById: user.userId,
          changedByName: user.name,
          changedByRole: user.role,
          changedAt: nowIso,
        }
        live.dueAdjustments.unshift(adjustment)

        appendAuditLog(live, {
          action: 'EDIT_CLIENT_DUE',
          actorId: user.userId,
          actorRole: user.role,
          actorName: user.name,
          employeeId: null,
          clientIds: [client.crf],
          details: `${client.name} (${client.crf}): Manual due adjustment ₹${previousDue} → ₹${newDue} (${reason})`,
          status: 'Allowed',
        })

        return {
          client: enrichClientRecord(live, client, user),
          adjustment,
          dueAdjustments: live.dueAdjustments.filter((d) => d.crf === crf),
          code: 200,
        }
      }, dbPath)

      sendJson(res, result.code, result.error ? { error: result.error } : result)
      return true
    }

    const adminDueHistoryMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/due-history$/)
    if (adminDueHistoryMatch && method === 'GET') {
      const crf = decodeURIComponent(adminDueHistoryMatch[1])
      if (!db.clients.some((c) => c.crf === crf)) {
        sendJson(res, 404, { error: 'Client not found.' })
        return true
      }
      sendJson(res, 200, {
        dueAdjustments: (db.dueAdjustments || []).filter((d) => d.crf === crf),
      })
      return true
    }

    // Admin-only: Internal Notes / Client Description
    if (method === 'GET' && pathname === '/api/admin/internal-notes') {
      const clientByCrf = new Map(db.clients.map((c) => [c.crf, c]))
      const notes = (db.clientNotes || [])
        .filter((n) => String(n.description || '').trim())
        .map((n) => {
          const client = clientByCrf.get(n.crf)
          return {
            crf: n.crf,
            clientName: client?.name || n.crf,
            boxNumber: client?.boxNumber || client?.stb || '',
            due: Number(client?.due || 0),
            status: client?.status || 'Active',
            description: n.description,
            updatedAt: n.updatedAt,
            updatedByName: n.updatedByName || 'Admin',
          }
        })
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      const clients = db.clients.map((c) => enrichClientRecord(db, c, user))
      sendJson(res, 200, { notes, clients })
      return true
    }

    const adminDescMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/description$/)
    if (adminDescMatch) {
      const crf = decodeURIComponent(adminDescMatch[1])

      if (method === 'PUT' || method === 'PATCH') {
        const targetClientForDesc = db.clients.find((c) => c.crf === crf)
        if (!targetClientForDesc) {
          sendJson(res, 404, { error: 'Client not found.' })
          return true
        }
        if (isClientArchived(targetClientForDesc)) {
          sendJson(res, 409, { error: 'Archived client is read-only. Restore the client before updating the description.' })
          return true
        }
        if (typeof body.description !== 'string') {
          sendJson(res, 400, { error: 'Description must be text.' })
          return true
        }
        const trimmed = body.description.trim()
        if (trimmed.length > 2000) {
          sendJson(res, 400, { error: 'Description must be 2000 characters or fewer.' })
          return true
        }

        const result = await mutateDb((live) => {
          const client = live.clients.find((c) => c.crf === crf)
          if (!client) return { error: 'Client not found.', code: 404 }

          const existingIdx = live.clientNotes.findIndex((n) => n.crf === crf)
          if (!trimmed) {
            if (existingIdx !== -1) live.clientNotes.splice(existingIdx, 1)
            appendAuditLog(live, {
              action: 'DELETE_CLIENT_DESCRIPTION',
              actorId: user.userId,
              actorRole: user.role,
              actorName: user.name,
              employeeId: null,
              clientIds: [crf],
              details: `Cleared internal admin description for ${client.name} (${crf})`,
              status: 'Allowed',
            })
            return { client: enrichClientRecord(live, client, user), note: null, code: 200 }
          }

          const note = {
            crf,
            description: trimmed,
            updatedAt: new Date().toISOString(),
            updatedBy: user.userId,
            updatedByName: user.name,
          }
          if (existingIdx !== -1) live.clientNotes[existingIdx] = note
          else live.clientNotes.unshift(note)

          appendAuditLog(live, {
            action: 'UPDATE_CLIENT_DESCRIPTION',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: null,
            clientIds: [crf],
            details: `Updated internal admin description for ${client.name} (${crf})`,
            status: 'Allowed',
          })

          return { client: enrichClientRecord(live, client, user), note, code: 200 }
        }, dbPath)

        sendJson(res, result.code, result.error ? { error: result.error } : result)
        return true
      }

      if (method === 'DELETE') {
        const result = await mutateDb((live) => {
          const client = live.clients.find((c) => c.crf === crf)
          if (!client) return { error: 'Client not found.', code: 404 }
          const idx = live.clientNotes.findIndex((n) => n.crf === crf)
          if (idx !== -1) live.clientNotes.splice(idx, 1)
          appendAuditLog(live, {
            action: 'DELETE_CLIENT_DESCRIPTION',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: null,
            clientIds: [crf],
            details: `Deleted internal admin description for ${client.name} (${crf})`,
            status: 'Allowed',
          })
          return { ok: true, client: enrichClientRecord(live, client, user), code: 200 }
        }, dbPath)

        sendJson(res, result.code, result.error ? { error: result.error } : result)
        return true
      }
    }

    // Admin-only: Employee Activity Monitoring Dashboard
    if (method === 'GET' && pathname === '/api/admin/employee-monitoring') {
      const report = await mutateDb((live) => buildEmployeeMonitoringReport(live), dbPath)
      sendJson(res, 200, report)
      return true
    }

    const empMonMatch = pathname.match(/^\/api\/admin\/employee-monitoring\/([^/]+)$/)
    if (method === 'GET' && empMonMatch) {
      const employeeId = decodeURIComponent(empMonMatch[1])
      const report = await mutateDb((live) => buildEmployeeMonitoringReport(live), dbPath)
      const emp = report.employees.find((e) => e.id === employeeId)
      if (!emp) {
        sendJson(res, 404, { error: 'Employee not found.' })
        return true
      }
      const sessions = (db.employeeSessions || [])
        .filter((s) => s.employeeId === employeeId)
        .map(sanitizeSession)
      const notifications = report.notifications.filter((n) => n.employeeId === employeeId)
      const assignedIds = getAssignedClientIds(db, employeeId)
      const assignedClients = db.clients
        .filter((c) => assignedIds.has(c.crf))
        .map((c) => enrichClientRecord(db, c, user))
      sendJson(res, 200, {
        employee: emp,
        sessions,
        notifications,
        assignedClients,
      })
      return true
    }

    // Admin-only: Employee Account Controls (Activate, Deactivate, Temporarily Block Login, Restore Access)
    const empStatusMatch = pathname.match(/^\/api\/admin\/employees\/([^/]+)\/status$/)
    if ((method === 'POST' || method === 'PUT' || method === 'PATCH') && empStatusMatch) {
      const employeeId = decodeURIComponent(empStatusMatch[1])
      const action = String(body.action || '').trim().toLowerCase()
      const reason = String(body.reason || '').trim()
      if (!['activate', 'deactivate', 'block', 'restore'].includes(action)) {
        sendJson(res, 400, { error: 'action must be activate, deactivate, block, or restore.' })
        return true
      }

      let blockHours = 24
      if (action === 'block') {
        blockHours = body.blockHours !== undefined && body.blockHours !== '' ? Number(body.blockHours) : 24
        if (!Number.isFinite(blockHours) || blockHours <= 0 || blockHours > 720) {
          sendJson(res, 400, { error: 'blockHours must be between 1 and 720 hours.' })
          return true
        }
      }

      const result = await mutateDb((live) => {
        const emp = live.employees.find((e) => e.id === employeeId)
        if (!emp) return { error: 'Employee not found.', code: 404 }

        const now = new Date()
        const nowIso = now.toISOString()
        let revokedSessions = 0

        if (action === 'activate' || action === 'restore') {
          emp.status = 'Active'
          emp.loginBlockedUntil = null
          emp.blockedReason = ''
          appendAuditLog(live, {
            action: action === 'restore' ? 'RESTORE_EMPLOYEE_ACCESS' : 'ACTIVATE_EMPLOYEE',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: emp.id,
            clientIds: [],
            details: `${action === 'restore' ? 'Restored access' : 'Activated'} for ${emp.name} (${emp.id})${reason ? `: ${reason}` : ''}`,
            status: 'Allowed',
          })
        } else if (action === 'deactivate') {
          emp.status = 'Inactive'
          emp.loginBlockedUntil = null
          emp.blockedReason = reason || 'Deactivated by Admin'
          revokedSessions = revokeEmployeeSessions(live, emp.id, user, emp.blockedReason, { now })
          createEmployeeNotification(live, {
            type: 'ACCOUNT_DEACTIVATED',
            severity: 'warning',
            employeeId: emp.id,
            employeeName: emp.name,
            title: `Employee account deactivated — ${emp.name}`,
            message: `Deactivated by ${user.name}. ${revokedSessions} active session(s) revoked immediately.${reason ? ` Reason: ${reason}` : ''}`,
            dedupeKey: `DEACTIVATED::${emp.id}::${nowIso.slice(0, 19)}`,
            now,
          })
          appendAuditLog(live, {
            action: 'DEACTIVATE_EMPLOYEE',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: emp.id,
            clientIds: [],
            details: `Deactivated ${emp.name} (${emp.id}) — revoked ${revokedSessions} active session(s)${reason ? ` (${reason})` : ''}`,
            status: 'Allowed',
          })
        } else if (action === 'block') {
          emp.loginBlockedUntil = new Date(now.getTime() + blockHours * 3600000).toISOString()
          emp.blockedReason = reason || `Temporarily blocked for ${blockHours}h by Admin`
          revokedSessions = revokeEmployeeSessions(live, emp.id, user, emp.blockedReason, { now })
          createEmployeeNotification(live, {
            type: 'ACCOUNT_DEACTIVATED',
            severity: 'warning',
            employeeId: emp.id,
            employeeName: emp.name,
            title: `Login temporarily blocked — ${emp.name}`,
            message: `Blocked for ${blockHours} hour(s) by ${user.name}. ${revokedSessions} active session(s) revoked.${reason ? ` Reason: ${reason}` : ''}`,
            dedupeKey: `BLOCKED::${emp.id}::${nowIso.slice(0, 19)}`,
            now,
          })
          appendAuditLog(live, {
            action: 'BLOCK_EMPLOYEE_LOGIN',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: emp.id,
            clientIds: [],
            details: `Temporarily blocked login for ${emp.name} (${emp.id}) for ${blockHours}h — revoked ${revokedSessions} session(s)`,
            status: 'Allowed',
          })
        }

        const report = buildEmployeeMonitoringReport(live, { now })
        const updatedEmp = report.employees.find((e) => e.id === emp.id)
        return { employee: updatedEmp, revokedSessions, report, code: 200 }
      }, dbPath)

      sendJson(res, result.code, result.error ? { error: result.error } : result)
      return true
    }

    // Admin-only: Employee Monitoring Notifications read controls
    if (method === 'POST' && pathname === '/api/admin/employee-notifications/read-all') {
      const updated = await mutateDb((live) => {
        for (const n of live.employeeNotifications || []) n.read = true
        return live.employeeNotifications || []
      }, dbPath)
      sendJson(res, 200, { ok: true, notifications: updated })
      return true
    }

    const notifReadMatch = pathname.match(/^\/api\/admin\/employee-notifications\/([^/]+)\/read$/)
    if (method === 'POST' && notifReadMatch) {
      const notificationId = decodeURIComponent(notifReadMatch[1])
      const result = await mutateDb((live) => {
        const target = (live.employeeNotifications || []).find((n) => n.notificationId === notificationId)
        if (!target) return { error: 'Notification not found.', code: 404 }
        target.read = true
        return { notification: target, code: 200 }
      }, dbPath)
      sendJson(res, result.code, result.error ? { error: result.error } : result)
      return true
    }

    // Admin-only: Payment QR Code Management (Upload, Replace, Update Instructions, Delete)
    if (pathname === '/api/admin/payment-qr') {
      if (method === 'GET') {
        sendJson(res, 200, { qr: sanitizePublicPaymentQr(db.paymentQr) })
        return true
      }

      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        let fileBuffer = null
        let fileMime = ''
        let originalFilename = ''
        let instructions = ''
        let upiId = ''
        let merchantMobile = ''
        let hasInstructionsField = false
        let hasUpiField = false
        let hasMerchantMobileField = false

        if (body.__multipart) {
          const { fields, files } = body.__multipart
          const uploaded = files.file || files.qr || Object.values(files)[0]
          if (uploaded && uploaded.buffer && uploaded.buffer.length > 0) {
            fileBuffer = uploaded.buffer
            fileMime = uploaded.mimeType || ''
            originalFilename = uploaded.filename || ''
          }
          if (fields.instructions !== undefined) {
            hasInstructionsField = true
            instructions = String(fields.instructions).trim()
          }
          if (fields.upiId !== undefined) {
            hasUpiField = true
            upiId = String(fields.upiId).trim()
          }
          if (fields.merchantMobile !== undefined) {
            hasMerchantMobileField = true
            merchantMobile = String(fields.merchantMobile).trim()
          }
        } else {
          const rawB64 = body.fileBase64 || body.imageBase64 || ''
          if (rawB64) {
            const dataUrlMatch = String(rawB64).match(/^data:([^;]+);base64,(.+)$/i)
            const b64Str = dataUrlMatch ? dataUrlMatch[2] : String(rawB64)
            fileBuffer = Buffer.from(b64Str, 'base64')
            fileMime = String(body.mimeType || (dataUrlMatch ? dataUrlMatch[1] : '')).trim()
            originalFilename = String(body.originalFilename || body.filename || '').trim()
          }
          if (body.instructions !== undefined) {
            hasInstructionsField = true
            instructions = String(body.instructions).trim()
          }
          if (body.upiId !== undefined) {
            hasUpiField = true
            upiId = String(body.upiId).trim()
          }
          if (body.merchantMobile !== undefined) {
            hasMerchantMobileField = true
            merchantMobile = String(body.merchantMobile).trim()
          }
        }

        if (instructions.length > 1000) {
          sendJson(res, 400, { error: 'Payment instructions must be 1000 characters or fewer.' })
          return true
        }

        let validation = null
        if (fileBuffer) {
          validation = validateQrUpload({
            buffer: fileBuffer,
            mimeType: fileMime,
            originalFilename,
          })
          if (validation.error) {
            sendJson(res, 400, { error: validation.error })
            return true
          }
        } else if (!db.paymentQr?.storedFilename) {
          sendJson(res, 400, { error: 'Please select a QR code image (PNG, JPG, JPEG, or WEBP) to upload.' })
          return true
        }

        const result = await mutateDb((live) => {
          const nowIso = new Date().toISOString()
          const prev = live.paymentQr

          if (fileBuffer && validation) {
            const storedFilename = saveQrImageFile(fileBuffer, validation.ext, dbPath)
            if (prev?.storedFilename) {
              deleteQrImageFile(prev.storedFilename, dbPath)
            }
            const nextId = prev?.id || 'QR-0001'
            const nextInstructions = hasInstructionsField ? instructions : (prev?.instructions || '')
            const nextUpi = hasUpiField ? (upiId || 'ksrfiber@upi') : (prev?.upiId || 'ksrfiber@upi')
            const nextMerchantMobile = hasMerchantMobileField ? merchantMobile : (prev?.merchantMobile || '')

            live.paymentQr = {
              id: nextId,
              storedFilename,
              originalFilename: validation.originalFilename,
              downloadFilename: `KSR-FIBER-Payment-QR.${validation.ext}`,
              mimeType: validation.mimeType,
              ext: validation.ext,
              sizeBytes: validation.sizeBytes,
              imageUrl: `/api/payment-qr/image?v=${Date.now()}`,
              instructions: nextInstructions,
              upiId: nextUpi,
              merchantMobile: nextMerchantMobile,
              uploadedBy: user.name,
              uploadedById: user.userId,
              uploadedAt: nowIso,
              updatedAt: nowIso,
            }

            appendAuditLog(live, {
              action: prev?.storedFilename ? 'REPLACE_PAYMENT_QR' : 'UPLOAD_PAYMENT_QR',
              actorId: user.userId,
              actorRole: user.role,
              actorName: user.name,
              employeeId: null,
              clientIds: [],
              details: `${prev?.storedFilename ? 'Replaced' : 'Uploaded'} payment QR (${validation.originalFilename}, ${validation.mimeType})`,
              status: 'Allowed',
            })
          } else {
            live.paymentQr = {
              ...prev,
              instructions: hasInstructionsField ? instructions : (prev.instructions || ''),
              upiId: hasUpiField ? (upiId || 'ksrfiber@upi') : (prev.upiId || 'ksrfiber@upi'),
              merchantMobile: hasMerchantMobileField ? merchantMobile : (prev.merchantMobile || ''),
              updatedAt: nowIso,
            }
            appendAuditLog(live, {
              action: 'UPDATE_PAYMENT_QR_DETAILS',
              actorId: user.userId,
              actorRole: user.role,
              actorName: user.name,
              employeeId: null,
              clientIds: [],
              details: 'Updated payment QR instructions or UPI settings',
              status: 'Allowed',
            })
          }

          return { qr: sanitizePublicPaymentQr(live.paymentQr), code: 200 }
        }, dbPath)

        sendJson(res, result.code, { qr: result.qr })
        return true
      }

      if (method === 'DELETE') {
        const result = await mutateDb((live) => {
          const prev = live.paymentQr
          if (prev?.storedFilename) {
            deleteQrImageFile(prev.storedFilename, dbPath)
          }
          live.paymentQr = null
          appendAuditLog(live, {
            action: 'DELETE_PAYMENT_QR',
            actorId: user.userId,
            actorRole: user.role,
            actorName: user.name,
            employeeId: null,
            clientIds: [],
            details: 'Deleted published payment QR code',
            status: 'Allowed',
          })
          return { ok: true, qr: sanitizePublicPaymentQr(null), code: 200 }
        }, dbPath)

        sendJson(res, result.code, { ok: true, qr: result.qr })
        return true
      }
    }
  }

  sendJson(res, 404, { error: 'API route not found.' })
  return true
}
