import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { handleApiRequest } from './api.js'
import { mutateDb, readDb } from './db.js'
import { buildEmployeeMonitoringReport, isEmployeeOnline } from './employeeMonitoring.js'
import { TEST_PASSWORDS, createTempDbPath, seedTestPasswords } from './test-helpers.mjs'

async function callApi(dbPath, { method = 'GET', url, token, body, userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0', ip = '10.0.0.5' } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = { 'user-agent': userAgent }
  req.socket = { remoteAddress: ip }
  if (token) req.headers.authorization = `Bearer ${token}`

  let statusCode = 200
  let rawBody = ''
  const res = {
    set statusCode(code) { statusCode = code },
    get statusCode() { return statusCode },
    setHeader() {},
    end(chunk) { rawBody += chunk ? String(chunk) : '' },
  }

  const pending = handleApiRequest(req, res, { dbPath })
  if (body !== undefined) {
    req.emit('data', Buffer.from(JSON.stringify(body)))
  }
  req.emit('end')
  await pending

  return { status: statusCode, data: rawBody ? JSON.parse(rawBody) : null }
}

test('Admin Employee Activity Monitoring, Online/Offline, Sessions, Controls, Alerts & RBAC', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)

  // Logins
  const ownerLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'ksr.owner', password: TEST_PASSWORDS.owner } })
  assert.equal(ownerLogin.status, 200)
  const ownerToken = ownerLogin.data.token

  const clientLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'CRF-2026-0412', password: TEST_PASSWORDS.client } })
  assert.equal(clientLogin.status, 200)
  const clientToken = clientLogin.data.token

  // 1. Employee login creates session with device/browser info and marks Arun Online
  const arunLogin = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'emp.arun', password: TEST_PASSWORDS.employee },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0',
    ip: '192.168.1.10',
  })
  assert.equal(arunLogin.status, 200)
  const arunToken = arunLogin.data.token
  assert.ok(arunLogin.data.user.sessionId)

  // Security: Employees and Clients CANNOT access Admin Employee Monitoring
  const empBlockedMon = await callApi(dbPath, { url: '/api/admin/employee-monitoring', token: arunToken })
  assert.equal(empBlockedMon.status, 403)
  const clientBlockedMon = await callApi(dbPath, { url: '/api/admin/employee-monitoring', token: clientToken })
  assert.equal(clientBlockedMon.status, 403)
  const empBlockedCtrl = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/employees/EMP-002/status',
    token: arunToken,
    body: { action: 'deactivate' },
  })
  assert.equal(empBlockedCtrl.status, 403)

  // Monitoring report shows Arun Online, others Offline, and never exposes tokens
  const mon1 = await callApi(dbPath, { url: '/api/admin/employee-monitoring', token: ownerToken })
  assert.equal(mon1.status, 200)
  assert.equal(mon1.data.summary.totalEmployees, 4)
  assert.equal(mon1.data.summary.activeEmployees, 3)
  assert.equal(mon1.data.summary.inactiveEmployees, 1)
  assert.equal(mon1.data.summary.onlineEmployees, 1)
  assert.equal(JSON.stringify(mon1.data).includes(arunToken), false)

  const arunMon1 = mon1.data.employees.find((e) => e.id === 'EMP-001')
  assert.equal(arunMon1.online, true)
  assert.equal(arunMon1.totalLoginSessions, 1)
  assert.equal(arunMon1.lastBrowser, 'Google Chrome')
  assert.ok(arunMon1.lastDevice.includes('Desktop'))
  assert.equal(arunMon1.assignedCustomers, 1)

  // 2. Idle browser-open heartbeat (active: false) does NOT extend online status
  await mutateDb((live) => {
    const pastIso = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    live.employeeSessions[0].lastActivityAt = pastIso
    live.employees.find((e) => e.id === 'EMP-001').lastSeenAt = pastIso
  }, dbPath)

  const idlePing = await callApi(dbPath, {
    method: 'POST',
    url: '/api/employee/heartbeat',
    token: arunToken,
    body: { active: false },
  })
  assert.equal(idlePing.status, 200)
  assert.equal(idlePing.data.online, false)
  assert.equal(isEmployeeOnline(readDb(dbPath), 'EMP-001').online, false)

  // Active heartbeat (real interaction) marks Arun Online again
  const activePing = await callApi(dbPath, {
    method: 'POST',
    url: '/api/employee/heartbeat',
    token: arunToken,
    body: { active: true, activity: 'Viewing assigned clients' },
  })
  assert.equal(activePing.status, 200)
  assert.equal(activePing.data.online, true)
  assert.equal(isEmployeeOnline(readDb(dbPath), 'EMP-001').online, true)

  // 3. Employee work performance updates when recording verified payment
  const payRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/payments',
    token: arunToken,
    body: { crf: 'CRF-2026-0412', amount: 499, method: 'Cash' },
  })
  assert.equal(payRes.status, 201)

  const monAfterPay = await callApi(dbPath, { url: '/api/admin/employee-monitoring', token: ownerToken })
  const arunPerf = monAfterPay.data.employees.find((e) => e.id === 'EMP-001')
  assert.equal(arunPerf.todayCollection, 499)
  assert.equal(arunPerf.todayCustomerCollectionsCount, 1)
  assert.equal(arunPerf.successfulPaymentCount, 2) // 1 seeded + 1 new
  assert.equal(arunPerf.customersHandled, 1)

  // 4. Suspicious login: concurrent login from different device/IP triggers SUSPICIOUS_LOGIN notification
  const arunSecondDevice = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'emp.arun', password: TEST_PASSWORDS.employee },
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Mobile) Firefox/131.0',
    ip: '172.16.8.44',
  })
  assert.equal(arunSecondDevice.status, 200)
  const arunSecondToken = arunSecondDevice.data.token

  const monSusp = await callApi(dbPath, { url: '/api/admin/employee-monitoring', token: ownerToken })
  assert.ok(monSusp.data.notifications.some((n) => n.type === 'SUSPICIOUS_LOGIN' && n.employeeId === 'EMP-001'))

  // 5. Logout marks employee Offline & records lastLogoutAt
  const logoutRes = await callApi(dbPath, { method: 'POST', url: '/api/auth/logout', token: arunSecondToken })
  assert.equal(logoutRes.status, 200)
  // Using old token for arunSecondToken is now rejected (401) because session is LoggedOut
  const afterLogoutMe = await callApi(dbPath, { url: '/api/auth/me', token: arunSecondToken })
  assert.equal(afterLogoutMe.status, 401)

  // 6. Account Controls: Deactivate Employee immediately revokes active sessions and blocks further login
  const deactRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/employees/EMP-001/status',
    token: ownerToken,
    body: { action: 'deactivate', reason: 'End of contract review' },
  })
  assert.equal(deactRes.status, 200)
  assert.equal(deactRes.data.employee.status, 'Inactive')
  assert.equal(deactRes.data.employee.online, false)
  assert.ok(deactRes.data.revokedSessions >= 1)

  // First session token (`arunToken`) MUST immediately fail authentication
  const revokedTokenCall = await callApi(dbPath, { url: '/api/employee/dashboard', token: arunToken })
  assert.equal(revokedTokenCall.status, 401)

  // Subsequent login MUST be blocked (403) and logged as blocked login
  const blockedLogin = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'emp.arun', password: TEST_PASSWORDS.employee },
  })
  assert.equal(blockedLogin.status, 403)

  // 7. Restore Employee Access & Temporarily Block Login
  const restoreRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/employees/EMP-001/status',
    token: ownerToken,
    body: { action: 'restore', reason: 'Cleared review' },
  })
  assert.equal(restoreRes.status, 200)
  assert.equal(restoreRes.data.employee.status, 'Active')

  const reloginRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'emp.arun', password: TEST_PASSWORDS.employee },
  })
  assert.equal(reloginRes.status, 200)
  const freshArunToken = reloginRes.data.token

  const blockRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/employees/EMP-001/status',
    token: ownerToken,
    body: { action: 'block', blockHours: 24, reason: 'Temporary security hold' },
  })
  assert.equal(blockRes.status, 200)
  assert.equal(blockRes.data.employee.isTemporarilyBlocked, true)
  assert.equal(blockRes.data.employee.displayAccountStatus, 'Blocked')

  // Active token immediately invalidated when temporarily blocked
  const blockedTokenCheck = await callApi(dbPath, { url: '/api/employee/dashboard', token: freshArunToken })
  assert.equal(blockedTokenCheck.status, 401)

  const blockedAttempt = await callApi(dbPath, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'emp.arun', password: TEST_PASSWORDS.employee },
  })
  assert.equal(blockedAttempt.status, 403)

  // 8. Automatic alerts for 2+ days no login & 7+ days inactivity + session expiry offline
  const futureDb = readDb(dbPath)
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
  const emp2 = futureDb.employees.find((e) => e.id === 'EMP-002')
  emp2.lastLoginAt = tenDaysAgo
  emp2.lastActivityAt = tenDaysAgo
  emp2.lastSeenAt = tenDaysAgo
  const reportAlerts = buildEmployeeMonitoringReport(futureDb)
  assert.ok(reportAlerts.notifications.some((n) => n.type === 'NO_LOGIN_2_DAYS' && n.employeeId === 'EMP-002'))
  assert.ok(reportAlerts.notifications.some((n) => n.type === 'INACTIVE_7_DAYS' && n.employeeId === 'EMP-002'))
  assert.ok(reportAlerts.notifications.some((n) => n.type === 'ACCOUNT_DEACTIVATED' && n.employeeId === 'EMP-001'))

  // Notifications mark read
  const notifList = monSusp.data.notifications
  if (notifList.length > 0) {
    const readOne = await callApi(dbPath, {
      method: 'POST',
      url: `/api/admin/employee-notifications/${encodeURIComponent(notifList[0].notificationId)}/read`,
      token: ownerToken,
    })
    assert.equal(readOne.status, 200)
    assert.equal(readOne.data.notification.read, true)
  }

  const readAll = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/employee-notifications/read-all',
    token: ownerToken,
  })
  assert.equal(readAll.status, 200)
  assert.ok(readAll.data.notifications.every((n) => n.read === true))

  // Existing customer count untouched
  assert.equal(readDb(dbPath).clients.length, 4)
})
