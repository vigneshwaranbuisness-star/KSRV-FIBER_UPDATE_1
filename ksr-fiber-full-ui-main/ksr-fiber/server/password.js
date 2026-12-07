import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scryptAsync = promisify(crypto.scrypt)

export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 128
export const SCRYPT_PARAMS = Object.freeze({
  N: 16384,
  r: 8,
  p: 1,
  keyLen: 64,
  maxmem: 64 * 1024 * 1024,
})

const SPECIAL_CHAR_RE = /[^A-Za-z0-9]/

/**
 * Validate a password for creation / change / reset.
 * Does NOT trim and does NOT mutate the password.
 */
export function validatePassword(password, { username = '', crfId = '' } = {}) {
  if (password === undefined || password === null) {
    return { ok: false, error: 'Password is required.' }
  }
  if (typeof password !== 'string') {
    return { ok: false, error: 'Password must be a string.' }
  }
  if (password.length === 0) {
    return { ok: false, error: 'Password cannot be empty.' }
  }
  if (/^\s+$/.test(password)) {
    return { ok: false, error: 'Password cannot contain only spaces.' }
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` }
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, error: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.` }
  }
  if (!/[A-Z]/.test(password)) {
    return { ok: false, error: 'Password must include at least one uppercase letter.' }
  }
  if (!/[a-z]/.test(password)) {
    return { ok: false, error: 'Password must include at least one lowercase letter.' }
  }
  if (!/[0-9]/.test(password)) {
    return { ok: false, error: 'Password must include at least one number.' }
  }
  if (!SPECIAL_CHAR_RE.test(password)) {
    return { ok: false, error: 'Password must include at least one special character.' }
  }

  const lowered = password.toLowerCase()
  const userKey = String(username || '').trim().toLowerCase()
  const crfKey = String(crfId || '').trim().toLowerCase()
  if (userKey && lowered === userKey) {
    return { ok: false, error: 'Password cannot be the same as the username.' }
  }
  if (crfKey && lowered === crfKey) {
    return { ok: false, error: 'Password cannot be the same as the CRF ID.' }
  }

  return { ok: true, error: null }
}

function encodeHashRecord({ salt, hash, N, r, p, keyLen }) {
  return [
    'scrypt',
    `N=${N}`,
    `r=${r}`,
    `p=${p}`,
    `keyLen=${keyLen}`,
    `salt=${salt.toString('base64url')}`,
    `hash=${hash.toString('base64url')}`,
  ].join('$')
}

export function parseStoredPasswordHash(stored) {
  if (!stored || typeof stored !== 'string') return null
  const parts = stored.split('$')
  if (parts.length < 7 || parts[0] !== 'scrypt') return null
  const map = Object.create(null)
  for (const part of parts.slice(1)) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    map[part.slice(0, eq)] = part.slice(eq + 1)
  }
  if (!map.salt || !map.hash) return null
  try {
    return {
      algo: 'scrypt',
      N: Number(map.N) || SCRYPT_PARAMS.N,
      r: Number(map.r) || SCRYPT_PARAMS.r,
      p: Number(map.p) || SCRYPT_PARAMS.p,
      keyLen: Number(map.keyLen) || SCRYPT_PARAMS.keyLen,
      salt: Buffer.from(map.salt, 'base64url'),
      hash: Buffer.from(map.hash, 'base64url'),
    }
  } catch {
    return null
  }
}

export function hasUsablePasswordHash(stored) {
  const parsed = parseStoredPasswordHash(stored)
  return Boolean(parsed && parsed.salt.length > 0 && parsed.hash.length > 0)
}

/**
 * Hash a password with a unique random salt using scrypt.
 * Returns an encoded string that includes algorithm + parameters + salt + hash.
 */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0 || password.length > PASSWORD_MAX_LENGTH) {
    throw new Error('Invalid password input for hashing.')
  }
  const salt = crypto.randomBytes(16)
  const { N, r, p, keyLen, maxmem } = SCRYPT_PARAMS
  const derived = await scryptAsync(password, salt, keyLen, { N, r, p, maxmem })
  return encodeHashRecord({ salt, hash: Buffer.from(derived), N, r, p, keyLen })
}

/**
 * Verify a password against a stored encoded hash using timing-safe comparison.
 */
export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string') return false
  if (password.length === 0 || password.length > PASSWORD_MAX_LENGTH) return false
  const parsed = parseStoredPasswordHash(storedHash)
  if (!parsed) return false
  try {
    const derived = await scryptAsync(password, parsed.salt, parsed.keyLen, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: SCRYPT_PARAMS.maxmem,
    })
    const a = Buffer.from(derived)
    const b = parsed.hash
    if (a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

/** Dummy verify work to reduce timing differences when an account is missing. */
export async function verifyPasswordDummy(password) {
  try {
    const salt = Buffer.alloc(16, 1)
    await scryptAsync(typeof password === 'string' ? password.slice(0, PASSWORD_MAX_LENGTH) : 'x', salt, SCRYPT_PARAMS.keyLen, {
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
      maxmem: SCRYPT_PARAMS.maxmem,
    })
  } catch {
    // ignore
  }
  return false
}

export function createSetupToken() {
  return crypto.randomBytes(32).toString('base64url')
}

export async function hashSetupToken(token) {
  const salt = crypto.randomBytes(16)
  const derived = await scryptAsync(String(token), salt, 32, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: SCRYPT_PARAMS.maxmem,
  })
  return `scrypt$N=16384$r=8$p=1$keyLen=32$salt=${salt.toString('base64url')}$hash=${Buffer.from(derived).toString('base64url')}`
}

export async function verifySetupToken(token, storedHash) {
  if (!token || !storedHash) return false
  return verifyPassword(String(token), storedHash)
}
