import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mutateDb, nextSequenceId, readDb } from './db.js'
import { recordLoginFailure, resolveRateLimitStorePath } from './loginRateLimit.js'

function createTempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksr-concurrency-'))
  return path.join(dir, 'db.json')
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('parallel mutateDb calls on different collections preserve every update', async () => {
  const dbPath = createTempDbPath()
  await mutateDb((db) => { db.clients = []; db.employees = []; db.auditLogs = [] }, dbPath)

  const ops = []
  for (let i = 0; i < 20; i++) {
    ops.push(mutateDb(async (db) => {
      await sleep(Math.random() * 10)
      db.clients.push({ crf: `CRF-T-${i}` })
      return i
    }, dbPath))
    ops.push(mutateDb(async (db) => {
      await sleep(Math.random() * 10)
      db.employees.push({ id: `EMP-T-${i}` })
      return i
    }, dbPath))
  }
  await Promise.all(ops)

  const db = readDb(dbPath)
  assert.equal(db.clients.length, 20)
  assert.equal(db.employees.length, 20)
  assert.equal(new Set(db.clients.map(c => c.crf)).size, 20)
  assert.equal(new Set(db.employees.map(e => e.id)).size, 20)
})

test('parallel mutateDb calls on same collection preserve every update', async () => {
  const dbPath = createTempDbPath()
  await mutateDb((db) => { db.auditLogs = [] }, dbPath)

  await Promise.all(Array.from({ length: 40 }, (_, i) => mutateDb(async (db) => {
    await sleep(Math.random() * 10)
    db.auditLogs.push({ logId: `AUD-T-${i}`, i })
  }, dbPath)))

  const db = readDb(dbPath)
  assert.equal(db.auditLogs.length, 40)
  assert.equal(new Set(db.auditLogs.map(l => l.logId)).size, 40)
})

test('concurrent ID generation produces unique IDs within serialized mutations', async () => {
  const dbPath = createTempDbPath()
  await mutateDb((db) => { db.payments = []; db.dueAdjustments = [] }, dbPath)

  await Promise.all(Array.from({ length: 30 }, () => mutateDb(async (db) => {
    await sleep(Math.random() * 5)
    const inv = nextSequenceId(db.payments, 'inv', 'INV-2026')
    db.payments.push({ inv, verificationStatus: 'Pending' })
    const adj = nextSequenceId(db.dueAdjustments, 'adjustmentId', 'DUE')
    db.dueAdjustments.push({ adjustmentId: adj })
  }, dbPath)))

  const db = readDb(dbPath)
  assert.equal(db.payments.length, 30)
  assert.equal(db.dueAdjustments.length, 30)
  assert.equal(new Set(db.payments.map(p => p.inv)).size, 30)
  assert.equal(new Set(db.dueAdjustments.map(a => a.adjustmentId)).size, 30)
})

test('concurrent login failures update rate-limit state correctly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksr-rl-'))
  const dbPath = path.join(dir, 'db.json')
  fs.writeFileSync(dbPath, JSON.stringify({ admins: [], employees: [], clients: [] }), 'utf8')
  const storePath = resolveRateLimitStorePath(dbPath)
  const req = { headers: {}, socket: { remoteAddress: '10.0.0.5' } }

  await Promise.all(Array.from({ length: 10 }, () => recordLoginFailure(req, 'admin_user', { storePath, nowMs: 1700000000000 })))

  const store = JSON.parse(fs.readFileSync(storePath, 'utf8'))
  assert.equal(store.accounts['admin_user'].failCount, 10)
  assert.equal(store.ips['10.0.0.5'].failCount, 10)
  assert.ok(store.accounts['admin_user'].lockedUntil)
  assert.ok(store.ips['10.0.0.5'].lockedUntil)
})
