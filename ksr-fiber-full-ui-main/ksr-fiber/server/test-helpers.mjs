import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { applyPasswordHashToRecord, resetSecretCache } from './auth.js'
import { ensureDb, mutateDb, readDb } from './db.js'
import { handleApiRequest } from './api.js'
import { hashPassword } from './password.js'

export const TEST_PASSWORDS = Object.freeze({
  owner: 'OwnerPass1!xx',
  employee: 'EmpPass12!xx',
  client: 'ClientPass1!',
  suspendedClient: 'SuspendPass1!',
  suspendedEmployee: 'SuspendEmp1!',
  altEmployee: 'EmpPass99!xx',
})

export function createTempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksr-fiber-test-'))
  return path.join(dir, 'db.json')
}

export async function seedTestPasswords(dbPath, passwords = TEST_PASSWORDS) {
  process.env.KSR_AUTH_SECRET = process.env.KSR_AUTH_SECRET || 'test-auth-secret-please-change-32chars-min'
  process.env.NODE_ENV = process.env.NODE_ENV || 'test'
  resetSecretCache()
  ensureDb(dbPath)

  const ownerHash = await hashPassword(passwords.owner)
  const empHash = await hashPassword(passwords.employee)
  const empAltHash = await hashPassword(passwords.altEmployee || passwords.employee)
  const clientHash = await hashPassword(passwords.client)
  const suspendedClientHash = await hashPassword(passwords.suspendedClient || passwords.client)
  const suspendedEmpHash = await hashPassword(passwords.suspendedEmployee || passwords.employee)

  await mutateDb((db) => {
    for (const admin of db.admins || []) {
      if (admin.username === 'ksr.owner') applyPasswordHashToRecord(admin, ownerHash)
    }
    for (const emp of db.employees || []) {
      if (emp.username === 'emp.arun') applyPasswordHashToRecord(emp, empHash)
      else if (emp.username === 'emp.prakash') applyPasswordHashToRecord(emp, empAltHash)
      else if (emp.username === 'emp.deepak') applyPasswordHashToRecord(emp, empHash)
      else if (emp.username === 'emp.naveen') applyPasswordHashToRecord(emp, suspendedEmpHash)
      else if (!emp.passwordHash) applyPasswordHashToRecord(emp, empHash)
    }
    for (const client of db.clients || []) {
      if (client.crf === 'CRF-2026-0412') applyPasswordHashToRecord(client, clientHash)
      else if (client.crf === 'CRF-2026-0198') applyPasswordHashToRecord(client, suspendedClientHash)
      else if (!client.passwordHash) applyPasswordHashToRecord(client, clientHash)
    }
  }, dbPath)

  return readDb(dbPath)
}

export async function callApi(dbPath, { method = 'GET', url, token, body, headers = {} } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = { ...headers }
  if (token) req.headers.authorization = `Bearer ${token}`
  req.socket = { remoteAddress: headers['x-forwarded-for'] || '127.0.0.1' }

  let statusCode = 200
  const resHeaders = {}
  let rawBody = ''
  const res = {
    set statusCode(code) {
      statusCode = code
    },
    get statusCode() {
      return statusCode
    },
    setHeader(k, v) {
      resHeaders[k.toLowerCase()] = v
    },
    end(chunk) {
      rawBody += chunk ? String(chunk) : ''
    },
  }

  const pending = handleApiRequest(req, res, { dbPath })
  if (body !== undefined) {
    req.emit('data', Buffer.from(JSON.stringify(body)))
  }
  req.emit('end')
  await pending

  return { status: statusCode, data: rawBody ? JSON.parse(rawBody) : null, headers: resHeaders }
}

export async function loginAs(dbPath, username, password) {
  return callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username, password },
  })
}
