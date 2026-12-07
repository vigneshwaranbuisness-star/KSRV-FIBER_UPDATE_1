import test from 'node:test'
import assert from 'node:assert/strict'
import { readDb } from './db.js'
import { TEST_PASSWORDS, callApi, createTempDbPath, seedTestPasswords } from './test-helpers.mjs'

test('Employee-wise Client Access Management & Backend Security Rules', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)

  // 1. Login checks
  const ownerLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'ksr.owner', password: TEST_PASSWORDS.owner } })
  assert.equal(ownerLogin.status, 200)
  const ownerToken = ownerLogin.data.token

  const arunLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'emp.arun', password: TEST_PASSWORDS.employee } })
  assert.equal(arunLogin.status, 200)
  const arunToken = arunLogin.data.token

  const prakashLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'emp.prakash', password: TEST_PASSWORDS.altEmployee } })
  assert.equal(prakashLogin.status, 200)
  const prakashToken = prakashLogin.data.token

  const clientLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'CRF-2026-0412', password: TEST_PASSWORDS.client } })
  assert.equal(clientLogin.status, 200)
  const clientToken = clientLogin.data.token

  const suspendedClient = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'CRF-2026-0198', password: TEST_PASSWORDS.suspendedClient } })
  assert.equal(suspendedClient.status, 403)

  const suspendedEmp = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'emp.naveen', password: TEST_PASSWORDS.suspendedEmployee } })
  assert.equal(suspendedEmp.status, 403)

  // 2. Unauthenticated request rejected
  const unauth = await callApi(dbPath, { url: '/api/clients' })
  assert.equal(unauth.status, 401)

  // 3. Owner sees all 4 clients; Arun initially sees only CRF-2026-0412
  const ownerClients = await callApi(dbPath, { url: '/api/clients', token: ownerToken })
  assert.equal(ownerClients.status, 200)
  assert.equal(ownerClients.data.clients.length, 4)

  const arunClients = await callApi(dbPath, { url: '/api/clients', token: arunToken })
  assert.equal(arunClients.status, 200)
  assert.deepEqual(arunClients.data.clients.map((c) => c.crf), ['CRF-2026-0412'])

  // 4. Arun cannot bypass restrictions via direct client/payment/complaint/admin API calls
  const bypassClientRead = await callApi(dbPath, { url: '/api/clients/CRF-2026-0389', token: arunToken })
  assert.equal(bypassClientRead.status, 403)

  const bypassPaymentRead = await callApi(dbPath, { url: '/api/payments?crf=CRF-2026-0389', token: arunToken })
  assert.equal(bypassPaymentRead.status, 403)

  const bypassPaymentWrite = await callApi(dbPath, {
    method: 'POST',
    url: '/api/payments',
    token: arunToken,
    body: { crf: 'CRF-2026-0389', amount: 299, method: 'Cash' },
  })
  assert.equal(bypassPaymentWrite.status, 403)

  const bypassComplaintWrite = await callApi(dbPath, {
    method: 'PATCH',
    url: '/api/complaints/CMP-1039',
    token: arunToken,
    body: { status: 'Resolved' },
  })
  assert.equal(bypassComplaintWrite.status, 403)

  const bypassAdminAssign = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/assignments/EMP-001',
    token: arunToken,
    body: { clientIds: ['CRF-2026-0389'] },
  })
  assert.equal(bypassAdminAssign.status, 403)

  // 5. Owner assigns CRF-2026-0389 (shared with EMP-002) and CRF-2026-0274 to EMP-001, testing uniqueness on duplicate IDs
  const assignRes = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/assignments/EMP-001',
    token: ownerToken,
    body: { clientIds: ['CRF-2026-0412', 'CRF-2026-0389', 'CRF-2026-0389', 'CRF-2026-0274'] },
  })
  assert.equal(assignRes.status, 200)
  assert.equal(assignRes.data.assignedClientIds.length, 3)

  // Verify database structure and unique (employeeId, clientId) constraint
  const dbAfterAssign = readDb(dbPath)
  const emp1Records = dbAfterAssign.employeeClientAssignments.filter((a) => a.employeeId === 'EMP-001')
  assert.equal(emp1Records.length, 3)
  for (const rec of emp1Records) {
    assert.ok(rec.assignmentId)
    assert.ok(rec.employeeId)
    assert.ok(rec.clientId)
    assert.equal(rec.assignedByAdminId, 'ADM-001')
    assert.ok(rec.assignedAt)
    assert.ok(rec.updatedAt)
    assert.equal(rec.status, 'Active')
  }

  // Both Arun and Prakash can now access shared client CRF-2026-0389
  const arunShared = await callApi(dbPath, { url: '/api/clients/CRF-2026-0389', token: arunToken })
  assert.equal(arunShared.status, 200)
  const prakashShared = await callApi(dbPath, { url: '/api/clients/CRF-2026-0389', token: prakashToken })
  assert.equal(prakashShared.status, 200)

  // Employee dashboard reflects updated count and due amounts
  const arunDash = await callApi(dbPath, { url: '/api/employee/dashboard', token: arunToken })
  assert.equal(arunDash.status, 200)
  assert.equal(arunDash.data.stats.totalAssigned, 3)
  assert.equal(arunDash.data.stats.pendingAmount, 949) // 0 + 299 + 650

  // 6. Select All Clients permission
  const selectAllRes = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/assignments/EMP-001',
    token: ownerToken,
    body: { clientIds: ['CRF-2026-0412', 'CRF-2026-0389', 'CRF-2026-0274', 'CRF-2026-0198'], selectAll: true },
  })
  assert.equal(selectAllRes.status, 200)
  const employeesCheck = await callApi(dbPath, { url: '/api/employees', token: ownerToken })
  const emp1Summary = employeesCheck.data.employees.find((e) => e.id === 'EMP-001')
  assert.equal(emp1Summary.assignedClientCount, 4)
  assert.equal(emp1Summary.assignmentStatus, 'Full Access')

  // 7. Revoke single assignment and then revoke all access
  const targetAsg = readDb(dbPath).employeeClientAssignments.find(
    (a) => a.employeeId === 'EMP-001' && a.clientId === 'CRF-2026-0198'
  )
  const revokeSingle = await callApi(dbPath, {
    method: 'DELETE',
    url: `/api/admin/assignments/${targetAsg.assignmentId}`,
    token: ownerToken,
  })
  assert.equal(revokeSingle.status, 200)
  assert.equal(revokeSingle.data.assignment.status, 'Revoked')

  const afterSingleRevoke = await callApi(dbPath, { url: '/api/clients/CRF-2026-0198', token: arunToken })
  assert.equal(afterSingleRevoke.status, 403)

  const revokeAll = await callApi(dbPath, {
    method: 'DELETE',
    url: '/api/admin/assignments/employee/EMP-001',
    token: ownerToken,
  })
  assert.equal(revokeAll.status, 200)

  const arunAfterRevokeAll = await callApi(dbPath, { url: '/api/clients', token: arunToken })
  assert.equal(arunAfterRevokeAll.data.clients.length, 0)
  const arunReadAfterRevoke = await callApi(dbPath, { url: '/api/clients/CRF-2026-0412', token: arunToken })
  assert.equal(arunReadAfterRevoke.status, 403)

  // 8. Client role isolation unchanged
  const clientOwnPayments = await callApi(dbPath, { url: '/api/payments', token: clientToken })
  assert.equal(clientOwnPayments.status, 200)
  assert.ok(clientOwnPayments.data.payments.every((p) => p.crf === 'CRF-2026-0412'))
  const clientOtherRead = await callApi(dbPath, { url: '/api/clients/CRF-2026-0389', token: clientToken })
  assert.equal(clientOtherRead.status, 403)

  // 9. Audit logs recorded both Allowed assignment changes and Blocked unauthorized attempts
  const logsRes = await callApi(dbPath, { url: '/api/admin/audit-logs', token: ownerToken })
  assert.equal(logsRes.status, 200)
  const actions = logsRes.data.auditLogs.map((l) => l.action)
  assert.ok(actions.includes('UNAUTHORIZED_CLIENT_READ'))
  assert.ok(actions.includes('UNAUTHORIZED_PAYMENT_WRITE'))
  assert.ok(actions.includes('ASSIGN_ALL_CLIENTS'))
  assert.ok(actions.includes('REVOKE_CLIENT_ACCESS'))
  assert.ok(actions.includes('REVOKE_ALL_CLIENT_ACCESS'))
})
