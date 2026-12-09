import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getClientIp } from './employeeMonitoring.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_STORE_PATH = path.join(__dirname, 'data', 'login-rate-limits.json')

const MAX_FAILURES_BEFORE_LOCK = 5
const BASE_LOCK_MS = 60 * 1000
const MAX_LOCK_MS = 15 * 60 * 1000

// Per-store-path async serialization queue (single-process). Prevents lost updates
// to the JSON rate-limit store under concurrent login attempts.
const rateLimitQueues = new Map()

function getRateLimitQueueKey(storePath) {
  return path.resolve(storePath)
}

async function withRateLimitLock(storePath, fn) {
  const key = getRateLimitQueueKey(storePath)
  const previous = rateLimitQueues.get(key) || Promise.resolve()
  let release
  const current = new Promise((resolve) => { release = resolve })
  const tail = previous.then(() => current)
  rateLimitQueues.set(key, tail)
  await previous.catch(() => {})
  try {
    return await fn()
  } finally {
    release()
    if (rateLimitQueues.get(key) === tail) rateLimitQueues.delete(key)
  }
}

function resolveStorePath(customPath) {
  if (customPath) return customPath
  if (process.env.KSR_LOGIN_RATE_LIMIT_PATH) return process.env.KSR_LOGIN_RATE_LIMIT_PATH
  return DEFAULT_STORE_PATH
}

function emptyStore() {
  return { accounts: {}, ips: {} }
}

function readStore(storePath) {
  try {
    if (!fs.existsSync(storePath)) return emptyStore()
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'))
    return {
      accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {},
      ips: parsed.ips && typeof parsed.ips === 'object' ? parsed.ips : {},
    }
  } catch {
    return emptyStore()
  }
}

function writeStore(store, storePath) {
  const dir = path.dirname(storePath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const tmp = `${storePath}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8')
  try {
    fs.renameSync(tmp, storePath)
  } catch {
    try {
      fs.writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf8')
    } finally {
      if (fs.existsSync(tmp)) {
        try { fs.unlinkSync(tmp) } catch {}
      }
    }
  }
}

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase() || 'unknown'
}

function lockDurationMs(failCount) {
  if (failCount < MAX_FAILURES_BEFORE_LOCK) return 0
  const steps = failCount - MAX_FAILURES_BEFORE_LOCK + 1
  return Math.min(BASE_LOCK_MS * 2 ** Math.max(0, steps - 1), MAX_LOCK_MS)
}

function pruneEntry(entry, nowMs) {
  if (!entry) return null
  if (entry.lockedUntil && Date.parse(entry.lockedUntil) <= nowMs) {
    return {
      ...entry,
      lockedUntil: null,
    }
  }
  return entry
}

function getEntryState(entry, nowMs = Date.now()) {
  const cleaned = pruneEntry(entry, nowMs)
  if (!cleaned) return { blocked: false, failCount: 0, lockedUntil: null }
  const lockedUntilMs = cleaned.lockedUntil ? Date.parse(cleaned.lockedUntil) : NaN
  if (!Number.isNaN(lockedUntilMs) && lockedUntilMs > nowMs) {
    return {
      blocked: true,
      failCount: Number(cleaned.failCount || 0),
      lockedUntil: cleaned.lockedUntil,
    }
  }
  return {
    blocked: false,
    failCount: Number(cleaned.failCount || 0),
    lockedUntil: null,
  }
}

export function checkLoginRateLimit(req, username, { storePath, nowMs = Date.now() } = {}) {
  const resolved = resolveStorePath(storePath)
  const store = readStore(resolved)
  const accountKey = normalizeKey(username)
  const ipKey = normalizeKey(getClientIp(req))
  const accountState = getEntryState(store.accounts[accountKey], nowMs)
  const ipState = getEntryState(store.ips[ipKey], nowMs)
  const blocked = accountState.blocked || ipState.blocked
  return {
    blocked,
    accountKey,
    ipKey,
    accountState,
    ipState,
    storePath: resolved,
  }
}

export async function recordLoginFailure(req, username, { storePath, nowMs = Date.now() } = {}) {
  const resolved = resolveStorePath(storePath)
  return withRateLimitLock(resolved, async () => {
    const store = readStore(resolved)
    const accountKey = normalizeKey(username)
    const ipKey = normalizeKey(getClientIp(req))
    const nowIso = new Date(nowMs).toISOString()

    const bump = (bucket, key) => {
      const prev = pruneEntry(store[bucket][key], nowMs) || { failCount: 0, lockedUntil: null }
      const failCount = Number(prev.failCount || 0) + 1
      const lockMs = lockDurationMs(failCount)
      store[bucket][key] = {
        failCount,
        lastFailedAt: nowIso,
        lockedUntil: lockMs > 0 ? new Date(nowMs + lockMs).toISOString() : null,
      }
      return store[bucket][key]
    }

    const accountEntry = bump('accounts', accountKey)
    const ipEntry = bump('ips', ipKey)
    writeStore(store, resolved)

    const newlyLocked = Boolean(accountEntry.lockedUntil) || Boolean(ipEntry.lockedUntil)
    return {
      newlyLocked,
      accountEntry,
      ipEntry,
      storePath: resolved,
    }
  })
}

export async function clearLoginRateLimit(req, username, { storePath } = {}) {
  const resolved = resolveStorePath(storePath)
  return withRateLimitLock(resolved, async () => {
    const store = readStore(resolved)
    const accountKey = normalizeKey(username)
    const ipKey = normalizeKey(getClientIp(req))
    let changed = false
    if (store.accounts[accountKey]) {
      delete store.accounts[accountKey]
      changed = true
    }
    // Only clear IP bucket when it is not heavily abused across many accounts
    if (store.ips[ipKey] && Number(store.ips[ipKey].failCount || 0) < MAX_FAILURES_BEFORE_LOCK * 2) {
      delete store.ips[ipKey]
      changed = true
    }
    if (changed) writeStore(store, resolved)
  })
}

export function resolveRateLimitStorePath(dbPath) {
  if (!dbPath) return resolveStorePath()
  return path.join(path.dirname(dbPath), 'login-rate-limits.json')
}
