import test from 'node:test'
import assert from 'node:assert/strict'
import { mutateDb, nextSequenceId, readDb } from './db.js'
import { TEST_PASSWORDS, callApi, createTempDbPath, seedTestPasswords } from './test-helpers.mjs'

async function login(dbPath, username, password) {
  const res = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username, password } })
  assert.equal(res.status, 200, res.data?.error || 'login failed')
  return res.data.token
}

test('payment idempotency: direct collection replay, conflicts, and legacy compatibility', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)
  const ownerToken = await login(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)

  const baseBody = { crf: 'CRF-2026-0389', amount: 50, method: 'Cash', isoDate: '2026-12-05', refNo: 'CASH-1' }
  const key = 'idem-collect-1'

  const first = await callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body: baseBody, headers: { 'idempotency-key': key } })
  assert.equal(first.status, 201)
  assert.ok(first.data.payment.inv)
  assert.ok(first.data.payment.receiptNumber)

  const repeats = []
  for (let i = 0; i < 4; i++) {
    repeats.push(await callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body: baseBody, headers: { 'idempotency-key': key } }))
  }
  for (const r of repeats) {
    assert.equal(r.status, 201)
    assert.equal(r.data.payment.inv, first.data.payment.inv)
    assert.equal(r.data.payment.receiptNumber, first.data.payment.receiptNumber)
  }

  const db = readDb(dbPath)
  const matching = db.payments.filter((p) => p.inv === first.data.payment.inv)
  assert.equal(matching.length, 1)
  const client = db.clients.find((c) => c.crf === 'CRF-2026-0389')
  assert.equal(Number(client.due), 249) // 299 - 50 once
  const idem = (db.idempotencyRecords || []).filter((r) => r.key === key && r.scope === 'payments.collect')
  assert.equal(idem.length, 1)
  assert.equal(idem[0].status, 'completed')

  // same key different payload => 409, no mutation
  const conflict = await callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body: { ...baseBody, amount: 51 }, headers: { 'idempotency-key': key } })
  assert.equal(conflict.status, 409)
  const dbAfterConflict = readDb(dbPath)
  assert.equal(Number(dbAfterConflict.clients.find((c) => c.crf === 'CRF-2026-0389').due), 249)
  assert.equal(dbAfterConflict.payments.filter((p) => p.crf === 'CRF-2026-0389' && p.paid === 50 && p.isoDate === '2026-12-05').length, 1)

  // legacy request without key remains backward-compatible (creates new payment)
  const legacy = await callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body: { ...baseBody, refNo: 'CASH-2' } })
  assert.equal(legacy.status, 201)
  assert.notEqual(legacy.data.payment.inv, first.data.payment.inv)
  const dbAfterLegacy = readDb(dbPath)
  assert.equal(Number(dbAfterLegacy.clients.find((c) => c.crf === 'CRF-2026-0389').due), 199)
})

test('payment idempotency: client submission replay creates one pending payment only', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)
  const clientToken = await login(dbPath, 'CRF-2026-0412', TEST_PASSWORDS.client)
  const body = { amount: 100, method: 'UPI', transactionId: 'UTR-SAME-1' }
  const key = 'idem-client-submit-1'

  const first = await callApi(dbPath, { method: 'POST', url: '/api/client/submit-payment', token: clientToken, body, headers: { 'idempotency-key': key } })
  assert.equal(first.status, 201)
  const replay = await callApi(dbPath, { method: 'POST', url: '/api/client/submit-payment', token: clientToken, body, headers: { 'idempotency-key': key } })
  assert.equal(replay.status, 201)
  assert.equal(replay.data.payment.inv, first.data.payment.inv)

  const db = readDb(dbPath)
  const matches = db.payments.filter((p) => p.inv === first.data.payment.inv)
  assert.equal(matches.length, 1)
  assert.equal(matches[0].verificationStatus, 'Pending')
  assert.equal(matches[0].receiptNumber, null)
  assert.equal(Number(db.clients.find((c) => c.crf === 'CRF-2026-0412').due), 0) // unchanged by pending submission
})

test('payment idempotency: verify approve/reject replay and conflict rules', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)
  const ownerToken = await login(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)
  const clientToken = await login(dbPath, 'CRF-2026-0412', TEST_PASSWORDS.client)

  // create pending submission
  const sub = await callApi(dbPath, { method: 'POST', url: '/api/client/submit-payment', token: clientToken, body: { amount: 100, method: 'UPI', transactionId: 'UTR-A' }, headers: { 'idempotency-key': 'idem-submit-a' } })
  assert.equal(sub.status, 201)
  const inv = sub.data.payment.inv

  const approveKey = 'idem-approve-a'
  const approve1 = await callApi(dbPath, { method: 'POST', url: `/api/admin/verifications/${encodeURIComponent(inv)}/decide`, token: ownerToken, body: { decision: 'Approved' }, headers: { 'idempotency-key': approveKey } })
  assert.equal(approve1.status, 200)
  assert.equal(approve1.data.payment.verificationStatus, 'Verified')
  assert.ok(approve1.data.payment.receiptNumber)

  const approveReplay = await callApi(dbPath, { method: 'POST', url: `/api/admin/verifications/${encodeURIComponent(inv)}/decide`, token: ownerToken, body: { decision: 'Approved' }, headers: { 'idempotency-key': approveKey } })
  assert.equal(approveReplay.status, 200)
  assert.equal(approveReplay.data.payment.receiptNumber, approve1.data.payment.receiptNumber)

  // same key different decision => 409
  const conflict = await callApi(dbPath, { method: 'POST', url: `/api/admin/verifications/${encodeURIComponent(inv)}/decide`, token: ownerToken, body: { decision: 'Rejected' }, headers: { 'idempotency-key': approveKey } })
  assert.equal(conflict.status, 409)

  // different key after already decided => existing 409 already-processed behavior
  const differentKey = await callApi(dbPath, { method: 'POST', url: `/api/admin/verifications/${encodeURIComponent(inv)}/decide`, token: ownerToken, body: { decision: 'Approved' }, headers: { 'idempotency-key': 'idem-approve-a-diff' } })
  assert.equal(differentKey.status, 409)
  assert.match(String(differentKey.data.error), /already been/i)

  const db = readDb(dbPath)
  const payment = db.payments.find((p) => p.inv === inv)
  assert.equal(payment.verificationStatus, 'Verified')
  assert.equal(payment.receiptNumber, approve1.data.payment.receiptNumber)
  const approvedAudits = (db.auditLogs || []).filter((l) => l.action === 'VERIFY_PAYMENT_APPROVED' && String(l.details || '').includes(inv))
  assert.equal(approvedAudits.length, 1)
})

test('payment idempotency: reject replay stores one rejection only', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)
  const ownerToken = await login(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)

  // use existing seeded pending payment
  const inv = 'INV-2026-1201'
  const key = 'idem-reject-1201'
  const r1 = await callApi(dbPath, { method: 'POST', url: `/api/admin/verifications/${inv}/decide`, token: ownerToken, body: { decision: 'Rejected', notes: 'Nope' }, headers: { 'idempotency-key': key } })
  assert.equal(r1.status, 200)
  assert.equal(r1.data.payment.verificationStatus, 'Rejected')
  assert.equal(r1.data.payment.receiptNumber, null)

  const r2 = await callApi(dbPath, { method: 'POST', url: `/api/admin/verifications/${inv}/decide`, token: ownerToken, body: { decision: 'Rejected', notes: 'Nope' }, headers: { 'idempotency-key': key } })
  assert.equal(r2.status, 200)
  assert.equal(r2.data.payment.verificationStatus, 'Rejected')

  const db = readDb(dbPath)
  const rejects = (db.auditLogs || []).filter((l) => l.action === 'VERIFY_PAYMENT_REJECTED' && String(l.details || '').includes(inv))
  assert.equal(rejects.length, 1)
})

test('payment idempotency: concurrent same-key collects do not duplicate financial effects', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)
  const ownerToken = await login(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)

  const body = { crf: 'CRF-2026-0389', amount: 25, method: 'Cash', isoDate: '2026-12-05', refNo: 'RACE' }
  const key = 'idem-collect-race'
  const results = await Promise.all(Array.from({ length: 5 }, () => callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body, headers: { 'idempotency-key': key } })))
  assert.ok(results.every((r) => r.status === 201))
  const invs = new Set(results.map((r) => r.data.payment.inv))
  const rcps = new Set(results.map((r) => r.data.payment.receiptNumber))
  assert.equal(invs.size, 1)
  assert.equal(rcps.size, 1)

  const db = readDb(dbPath)
  assert.equal(db.payments.filter((p) => p.inv === [...invs][0]).length, 1)
  assert.equal(Number(db.clients.find((c) => c.crf === 'CRF-2026-0389').due), 274)
})

test('payment idempotency: different keys approving same invoice allow only one transition', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)
  const ownerToken = await login(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)

  // INV-2026-1202 is seeded pending
  const [a, b] = await Promise.all([
    callApi(dbPath, { method: 'POST', url: '/api/admin/verifications/INV-2026-1202/decide', token: ownerToken, body: { decision: 'Approved' }, headers: { 'idempotency-key': 'idem-1202-a' } }),
    callApi(dbPath, { method: 'POST', url: '/api/admin/verifications/INV-2026-1202/decide', token: ownerToken, body: { decision: 'Approved' }, headers: { 'idempotency-key': 'idem-1202-b' } }),
  ])
  const statuses = [a.status, b.status].sort()
  assert.deepEqual(statuses, [200, 409])
  const db = readDb(dbPath)
  const payment = db.payments.find((p) => p.inv === 'INV-2026-1202')
  assert.equal(payment.verificationStatus, 'Verified')
  const receipts = db.payments.filter((p) => p.receiptNumber === payment.receiptNumber)
  assert.equal(receipts.length, 1)
})

test('payment idempotency: unique invoice and receipt IDs across concurrent collections/approvals', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)
  const ownerToken = await login(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)

  // concurrent collections (different keys/payloads)
  const collects = await Promise.all([
    callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body: { crf: 'CRF-2026-0389', amount: 10, method: 'Cash', isoDate: '2026-12-05', refNo: 'U1' }, headers: { 'idempotency-key': 'idem-uniq-1' } }),
    callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body: { crf: 'CRF-2026-0389', amount: 11, method: 'Cash', isoDate: '2026-12-05', refNo: 'U2' }, headers: { 'idempotency-key': 'idem-uniq-2' } }),
    callApi(dbPath, { method: 'POST', url: '/api/payments', token: ownerToken, body: { crf: 'CRF-2026-0389', amount: 12, method: 'Cash', isoDate: '2026-12-05', refNo: 'U3' }, headers: { 'idempotency-key': 'idem-uniq-3' } }),
  ])
  assert.ok(collects.every((r) => r.status === 201))
  const invs = collects.map((r) => r.data.payment.inv)
  const rcps = collects.map((r) => r.data.payment.receiptNumber)
  assert.equal(new Set(invs).size, 3)
  assert.equal(new Set(rcps).size, 3)
})
