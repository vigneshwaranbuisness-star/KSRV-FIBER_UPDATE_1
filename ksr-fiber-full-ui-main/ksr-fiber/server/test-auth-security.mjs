import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { mutateDb, readDb } from './db.js'
import { verifyToken } from './auth.js'
import { hasUsablePasswordHash } from './password.js'
import {
  TEST_PASSWORDS,
  callApi,
  createTempDbPath,
  loginAs,
  seedTestPasswords,
} from './test-helpers.mjs'

function assertNoSecrets(payload) {
  const raw = JSON.stringify(payload)
  assert.equal(raw.includes('passwordHash'), false)
  assert.equal(raw.includes('passwordSalt'), false)
  assert.equal(raw.includes('passwordSetupTokenHash'), false)
  assert.equal(/"password"\s*:/.test(raw), false)
}

test('Authentication security: passwords, exact lookup, suspensions, tokens, rate limits', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)

  // 1. Correct Admin username/password
  const ownerOk = await loginAs(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)
  assert.equal(ownerOk.status, 200)
  assert.equal(ownerOk.data.user.role, 'owner')
  assertNoSecrets(ownerOk.data)

  // 2. Incorrect Admin password
  const ownerBad = await loginAs(dbPath, 'ksr.owner', 'WrongPass1!xx')
  assert.equal(ownerBad.status, 401)
  assert.equal(ownerBad.data.error, 'Invalid username or password.')

  // 3-4. Employee correct / incorrect
  const empOk = await loginAs(dbPath, 'emp.arun', TEST_PASSWORDS.employee)
  assert.equal(empOk.status, 200)
  assert.ok(empOk.data.user.sessionId)
  const empBad = await loginAs(dbPath, 'emp.arun', 'WrongPass1!xx')
  assert.equal(empBad.status, 401)

  // 5-6. Client exact CRF correct / incorrect
  const clientOk = await loginAs(dbPath, 'CRF-2026-0412', TEST_PASSWORDS.client)
  assert.equal(clientOk.status, 200)
  const clientBad = await loginAs(dbPath, 'CRF-2026-0412', 'WrongPass1!xx')
  assert.equal(clientBad.status, 401)

  // 7-8. Missing / empty password
  const missingPw = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'ksr.owner' } })
  assert.equal(missingPw.status, 400)
  const emptyPw = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'ksr.owner', password: '' } })
  assert.equal(emptyPw.status, 401)

  // 9. Unknown username
  const unknown = await loginAs(dbPath, 'nobody.here', 'Whatever1!xx')
  assert.equal(unknown.status, 401)

  // 10. Fallback usernames must never succeed
  for (const spoof of ['randomowner', 'myksraccount', 'newemployee', 'emp12345', 'randomcrf']) {
    const res = await loginAs(dbPath, spoof, TEST_PASSWORDS.owner)
    assert.equal(res.status, 401, spoof)
  }

  // 11. Partial CRF ID matching rejected
  const partialCrf = await loginAs(dbPath, 'CRF-0412', TEST_PASSWORDS.client)
  assert.equal(partialCrf.status, 401)
  const partialCrf2 = await loginAs(dbPath, '0412', TEST_PASSWORDS.client)
  assert.equal(partialCrf2.status, 401)

  // 12-14. Suspended accounts
  const susAdminDb = createTempDbPath()
  await seedTestPasswords(susAdminDb)
  await mutateDb((db) => {
    db.admins[0].status = 'Suspended'
  }, susAdminDb)
  const susAdmin = await loginAs(susAdminDb, 'ksr.owner', TEST_PASSWORDS.owner)
  assert.equal(susAdmin.status, 403)

  // clear rate-limit store accumulated by intentional failures above
  const rl = path.join(path.dirname(dbPath), 'login-rate-limits.json')
  if (fs.existsSync(rl)) fs.unlinkSync(rl)

  const susEmp = await loginAs(dbPath, 'emp.naveen', TEST_PASSWORDS.suspendedEmployee)
  assert.equal(susEmp.status, 403)

  const susClient = await loginAs(dbPath, 'CRF-2026-0198', TEST_PASSWORDS.suspendedClient)
  assert.equal(susClient.status, 403)

  // 15-16. Employee login blocking + session/logout
  await mutateDb((db) => {
    const emp = db.employees.find((e) => e.username === 'emp.arun')
    emp.loginBlockedUntil = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    emp.blockedReason = 'Test block'
  }, dbPath)
  const blocked = await loginAs(dbPath, 'emp.arun', TEST_PASSWORDS.employee)
  assert.equal(blocked.status, 403)
  await mutateDb((db) => {
    const emp = db.employees.find((e) => e.username === 'emp.arun')
    emp.loginBlockedUntil = null
    emp.blockedReason = ''
  }, dbPath)
  const unblocked = await loginAs(dbPath, 'emp.arun', TEST_PASSWORDS.employee)
  assert.equal(unblocked.status, 200)
  const logout = await callApi(dbPath, { method: 'POST', url: '/api/auth/logout', token: unblocked.data.token })
  assert.equal(logout.status, 200)
  const meAfterLogout = await callApi(dbPath, { url: '/api/auth/me', token: unblocked.data.token })
  assert.equal(meAfterLogout.status, 401)

  // 17. Expired / invalid tokens
  const badToken = await callApi(dbPath, { url: '/api/auth/me', token: 'not.a.token' })
  assert.equal(badToken.status, 401)
  const claims = verifyToken(ownerOk.data.token)
  assert.ok(claims)
  assert.equal(claims.role, 'owner')

  // 18-19. Password change
  const changeBad = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/change-password',
    token: ownerOk.data.token,
    body: { currentPassword: 'WrongPass1!xx', newPassword: 'OwnerPass2!xx' },
  })
  assert.equal(changeBad.status, 401)

  const changeOk = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/change-password',
    token: ownerOk.data.token,
    body: { currentPassword: TEST_PASSWORDS.owner, newPassword: 'OwnerPass2!xx' },
  })
  assert.equal(changeOk.status, 200)
  assert.equal(changeOk.data.reauthenticate, true)

  // Old token invalidated by credentialsVersion
  const oldMe = await callApi(dbPath, { url: '/api/auth/me', token: ownerOk.data.token })
  assert.equal(oldMe.status, 401)

  const reloginOld = await loginAs(dbPath, 'ksr.owner', TEST_PASSWORDS.owner)
  assert.equal(reloginOld.status, 401)
  const reloginNew = await loginAs(dbPath, 'ksr.owner', 'OwnerPass2!xx')
  assert.equal(reloginNew.status, 200)

  // 20. Password hash never returned
  const clients = await callApi(dbPath, { url: '/api/clients', token: reloginNew.data.token })
  assert.equal(clients.status, 200)
  assertNoSecrets(clients.data)
  const employees = await callApi(dbPath, { url: '/api/employees', token: reloginNew.data.token })
  assert.equal(employees.status, 200)
  assertNoSecrets(employees.data)
  const me = await callApi(dbPath, { url: '/api/auth/me', token: reloginNew.data.token })
  assertNoSecrets(me.data)

  // 21. Setup token expiry + single-use
  const tokenCreate = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/admin/create-setup-token',
    token: reloginNew.data.token,
    body: { accountType: 'employee', accountId: 'EMP-002' },
  })
  assert.equal(tokenCreate.status, 200)
  assert.ok(tokenCreate.data.setupToken)

  await mutateDb((db) => {
    const emp = db.employees.find((e) => e.id === 'EMP-002')
    emp.passwordSetupExpiresAt = new Date(Date.now() - 1000).toISOString()
  }, dbPath)
  const expiredSetup = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/set-password',
    body: {
      username: 'emp.prakash',
      setupToken: tokenCreate.data.setupToken,
      newPassword: 'FreshPass1!x',
    },
  })
  assert.equal(expiredSetup.status, 403)

  const tokenCreate2 = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/admin/create-setup-token',
    token: reloginNew.data.token,
    body: { accountType: 'employee', accountId: 'EMP-002' },
  })
  assert.equal(tokenCreate2.status, 200)
  const setupOk = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/set-password',
    body: {
      username: 'emp.prakash',
      setupToken: tokenCreate2.data.setupToken,
      newPassword: 'FreshPass1!x',
    },
  })
  assert.equal(setupOk.status, 200)
  const reuse = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/set-password',
    body: {
      username: 'emp.prakash',
      setupToken: tokenCreate2.data.setupToken,
      newPassword: 'FreshPass2!x',
    },
  })
  assert.equal(reuse.status, 403)

  // 22. Login rate limiting
  const rateDb = createTempDbPath()
  await seedTestPasswords(rateDb)
  for (let i = 0; i < 5; i += 1) {
    const fail = await callApi(rateDb, {
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'ksr.owner', password: 'WrongPass1!xx' },
      headers: { 'x-forwarded-for': '203.0.113.50' },
    })
    assert.equal(fail.status, 401)
  }
  const locked = await callApi(rateDb, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'ksr.owner', password: TEST_PASSWORDS.owner },
    headers: { 'x-forwarded-for': '203.0.113.50' },
  })
  assert.equal(locked.status, 401)
  assert.equal(locked.data.error, 'Invalid username or password.')
  assert.ok(fs.existsSync(path.join(path.dirname(rateDb), 'login-rate-limits.json')))

  // 23-24. Role access still works for owner
  const dashClients = await callApi(dbPath, { url: '/api/clients', token: reloginNew.data.token })
  assert.equal(dashClients.status, 200)
  assert.ok(dashClients.data.clients.length >= 4)

  // Uninitialized password denies login
  const bareDb = createTempDbPath()
  // ensure seed without passwords
  readDb(bareDb)
  const noPw = await loginAs(bareDb, 'ksr.owner', TEST_PASSWORDS.owner)
  assert.equal(noPw.status, 401)
  const live = readDb(bareDb)
  assert.equal(hasUsablePasswordHash(live.admins[0].passwordHash), false)

  // Forgot password never pretends reset happened from username alone
  const forgot = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/forgot-password',
    body: { username: 'ksr.owner' },
  })
  assert.equal(forgot.status, 200)
  assert.match(forgot.data.message, /contact the KSR FIBER Admin/i)
})
