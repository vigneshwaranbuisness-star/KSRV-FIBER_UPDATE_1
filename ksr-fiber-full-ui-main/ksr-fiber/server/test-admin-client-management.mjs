import test from 'node:test'
import assert from 'node:assert/strict'
import { readDb } from './db.js'
import { TEST_PASSWORDS, callApi, createTempDbPath, seedTestPasswords } from './test-helpers.mjs'

test('Admin Client Management: Edit Due, BOX Number Migration/Update, Private Admin Notes & Security', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)

  // Logins
  const ownerRes = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'ksr.owner', password: TEST_PASSWORDS.owner } })
  assert.equal(ownerRes.status, 200)
  const ownerToken = ownerRes.data.token

  const arunRes = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'emp.arun', password: TEST_PASSWORDS.employee } })
  assert.equal(arunRes.status, 200)
  const arunToken = arunRes.data.token

  const prakashRes = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'emp.prakash', password: TEST_PASSWORDS.altEmployee } })
  assert.equal(prakashRes.status, 200)
  const prakashToken = prakashRes.data.token

  const clientRes = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'CRF-2026-0412', password: TEST_PASSWORDS.client } })
  assert.equal(clientRes.status, 200)
  const clientToken = clientRes.data.token

  // Assign CRF-2026-0389 to Arun as well for cross-check
  await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/assignments/EMP-001',
    token: ownerToken,
    body: { clientIds: ['CRF-2026-0412', 'CRF-2026-0389'] },
  })

  // --- TEST 2 & 3: Existing STB values migrated to boxNumber & Admin can edit BOX Number ---
  const initialClient = await callApi(dbPath, { url: '/api/clients/CRF-2026-0412', token: ownerToken })
  assert.equal(initialClient.status, 200)
  assert.equal(initialClient.data.client.boxNumber, 'STB-7781-A2')
  assert.equal(initialClient.data.client.stb, 'STB-7781-A2')

  const updateBox = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/clients/CRF-2026-0412',
    token: ownerToken,
    body: { boxNumber: 'BOX-9901-Z7', address: '42 Anna Nagar West, Chennai', monthlyAmount: 549 },
  })
  assert.equal(updateBox.status, 200)
  assert.equal(updateBox.data.client.boxNumber, 'BOX-9901-Z7')
  assert.equal(updateBox.data.client.stb, 'BOX-9901-Z7')
  assert.equal(updateBox.data.client.address, '42 Anna Nagar West, Chennai')
  assert.equal(updateBox.data.client.monthlyAmount, 549)

  // Employee cannot modify BOX Number or status via PUT /api/clients/:crf
  const empBoxHack = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/clients/CRF-2026-0412',
    token: arunToken,
    body: { boxNumber: 'HACKED-BOX' },
  })
  assert.equal(empBoxHack.status, 403)

  // --- TEST 1 & 7: Admin can edit due amount (increase & decrease), history maintained, NO fake payments ---
  const paymentsBefore = (await callApi(dbPath, { url: '/api/payments?crf=CRF-2026-0412', token: ownerToken })).data.payments.length

  // Validation: missing reason rejected
  const missingReason = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/clients/CRF-2026-0412/due',
    token: ownerToken,
    body: { newDue: 500, reason: '' },
  })
  assert.equal(missingReason.status, 400)

  // Validation: negative due rejected
  const negativeDue = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/clients/CRF-2026-0412/due',
    token: ownerToken,
    body: { newDue: -10, reason: 'Invalid negative test' },
  })
  assert.equal(negativeDue.status, 400)

  // Increase due from 0 -> 500
  const incDue = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/clients/CRF-2026-0412/due',
    token: ownerToken,
    body: { newDue: 500, reason: 'Added missed previous cycle balance' },
  })
  assert.equal(incDue.status, 200)
  assert.equal(incDue.data.client.due, 500)
  assert.equal(incDue.data.adjustment.previousDue, 0)
  assert.equal(incDue.data.adjustment.newDue, 500)
  assert.equal(incDue.data.adjustment.changedByName, 'Suresh Rajan')

  // Decrease due from 500 -> 350
  const decDue = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/clients/CRF-2026-0412/due',
    token: ownerToken,
    body: { newDue: 350, reason: 'Special discount approved for loyal subscriber' },
  })
  assert.equal(decDue.status, 200)
  assert.equal(decDue.data.client.due, 350)
  assert.equal(decDue.data.dueAdjustments.length, 2)
  assert.equal(decDue.data.dueAdjustments[0].previousDue, 500)
  assert.equal(decDue.data.dueAdjustments[0].newDue, 350)

  // Payment history MUST NOT have fake transactions added
  const paymentsAfter = (await callApi(dbPath, { url: '/api/payments?crf=CRF-2026-0412', token: ownerToken })).data.payments.length
  assert.equal(paymentsAfter, paymentsBefore)

  // Non-admin blocked from editing due amount
  const empDueBlocked = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/clients/CRF-2026-0412/due',
    token: arunToken,
    body: { newDue: 0, reason: 'Unauthorized employee edit' },
  })
  assert.equal(empDueBlocked.status, 403)

  const clientDueBlocked = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/clients/CRF-2026-0412/due',
    token: clientToken,
    body: { newDue: 0, reason: 'Unauthorized client edit' },
  })
  assert.equal(clientDueBlocked.status, 403)

  // --- TEST 2: Updated due amount appears everywhere ---
  const ownerDash = await callApi(dbPath, { url: '/api/admin/dashboard-summary', token: ownerToken })
  // Pending dues across 4 clients: 350 (0412) + 299 (0389) + 650 (0274) + 897 (0198) = 2196
  assert.equal(ownerDash.data.kpis.pendingAmount, 2196)
  assert.equal(ownerDash.data.dailyCollection.summary.totalPendingAmount, 2196)

  const colReport = await callApi(dbPath, { url: '/api/admin/reports/collections', token: ownerToken })
  const pending0412 = colReport.data.pendingClients.find((c) => c.crf === 'CRF-2026-0412')
  assert.equal(pending0412.due, 350)
  assert.equal(pending0412.boxNumber, 'BOX-9901-Z7')

  const arunDash = await callApi(dbPath, { url: '/api/employee/dashboard', token: arunToken })
  // Assigned to Arun: CRF-2026-0412 (350) + CRF-2026-0389 (299) = 649
  assert.equal(arunDash.data.stats.pendingAmount, 649)

  const clientDash = await callApi(dbPath, { url: '/api/client/dashboard', token: clientToken })
  assert.equal(clientDash.data.client.due, 350)
  assert.equal(clientDash.data.client.boxNumber, 'BOX-9901-Z7')

  // --- TEST 4, 5, 6: Admin-only Client Description & Strict Privacy ---
  const saveNote = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/clients/CRF-2026-0412/description',
    token: ownerToken,
    body: { description: 'Customer frequently pays late. Collect payment directly from customer.' },
  })
  assert.equal(saveNote.status, 200)
  assert.equal(saveNote.data.client.description, 'Customer frequently pays late. Collect payment directly from customer.')

  // Admin sees description in Client Details, Clients list, Dashboard Summary, and Internal Notes endpoint
  const adminDetails = await callApi(dbPath, { url: '/api/clients/CRF-2026-0412', token: ownerToken })
  assert.equal(adminDetails.data.client.description, 'Customer frequently pays late. Collect payment directly from customer.')
  assert.equal(adminDetails.data.dueAdjustments.length, 2)

  const adminDashNotes = await callApi(dbPath, { url: '/api/admin/dashboard-summary', token: ownerToken })
  assert.equal(adminDashNotes.data.internalNotes.length, 1)
  assert.equal(adminDashNotes.data.internalNotes[0].crf, 'CRF-2026-0412')

  const notesEndpoint = await callApi(dbPath, { url: '/api/admin/internal-notes', token: ownerToken })
  assert.equal(notesEndpoint.status, 200)
  assert.equal(notesEndpoint.data.notes.length, 1)

  // Employee MUST NEVER see description anywhere or write/delete it
  const empClients = await callApi(dbPath, { url: '/api/clients', token: arunToken })
  for (const c of empClients.data.clients) {
    assert.equal('description' in c, false)
    assert.equal('descriptionUpdatedAt' in c, false)
  }
  const empSingle = await callApi(dbPath, { url: '/api/clients/CRF-2026-0412', token: arunToken })
  assert.equal('description' in empSingle.data.client, false)
  assert.equal('dueAdjustments' in empSingle.data, false)
  assert.equal(JSON.stringify(empSingle.data).includes('Collect payment directly'), false)

  const empDashCheck = await callApi(dbPath, { url: '/api/employee/dashboard', token: arunToken })
  assert.equal(JSON.stringify(empDashCheck.data).includes('Collect payment directly'), false)

  const empNotesBlocked = await callApi(dbPath, { url: '/api/admin/internal-notes', token: arunToken })
  assert.equal(empNotesBlocked.status, 403)
  const empWriteNoteBlocked = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/clients/CRF-2026-0412/description',
    token: arunToken,
    body: { description: 'Employee hijack' },
  })
  assert.equal(empWriteNoteBlocked.status, 403)
  const empPatchDescBlocked = await callApi(dbPath, {
    method: 'PATCH',
    url: '/api/clients/CRF-2026-0412',
    token: arunToken,
    body: { description: 'Employee hijack via PATCH' },
  })
  assert.equal(empPatchDescBlocked.status, 403)

  // Client MUST NEVER see description anywhere or write/delete it
  const clientList = await callApi(dbPath, { url: '/api/clients', token: clientToken })
  assert.equal('description' in clientList.data.clients[0], false)
  const clientSingle = await callApi(dbPath, { url: '/api/clients/CRF-2026-0412', token: clientToken })
  assert.equal('description' in clientSingle.data.client, false)
  assert.equal('dueAdjustments' in clientSingle.data, false)
  const clientDashCheck = await callApi(dbPath, { url: '/api/client/dashboard', token: clientToken })
  assert.equal('description' in clientDashCheck.data.client, false)
  assert.equal(JSON.stringify(clientDashCheck.data).includes('Collect payment directly'), false)

  const clientNotesBlocked = await callApi(dbPath, { url: '/api/admin/internal-notes', token: clientToken })
  assert.equal(clientNotesBlocked.status, 403)
  const clientDelNoteBlocked = await callApi(dbPath, {
    method: 'DELETE',
    url: '/api/admin/clients/CRF-2026-0412/description',
    token: clientToken,
  })
  assert.equal(clientDelNoteBlocked.status, 403)

  // Admin can update and delete description
  const updateNote = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/clients/CRF-2026-0412/description',
    token: ownerToken,
    body: { description: 'Special discount approved.' },
  })
  assert.equal(updateNote.status, 200)
  assert.equal(updateNote.data.client.description, 'Special discount approved.')

  const deleteNote = await callApi(dbPath, {
    method: 'DELETE',
    url: '/api/admin/clients/CRF-2026-0412/description',
    token: ownerToken,
  })
  assert.equal(deleteNote.status, 200)
  assert.equal(deleteNote.data.client.description, '')

  // --- TEST 8: Existing payment and collection features continue working ---
  const payRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/payments',
    token: arunToken,
    body: { crf: 'CRF-2026-0412', amount: 350, method: 'Cash' },
  })
  assert.equal(payRes.status, 201)
  assert.equal(payRes.data.payment.bal, 0)
  assert.equal(payRes.data.payment.boxNumber, 'BOX-9901-Z7')
  assert.ok(payRes.data.payment.receiptNumber)

  const clientAfterPay = await callApi(dbPath, { url: '/api/clients/CRF-2026-0412', token: ownerToken })
  assert.equal(clientAfterPay.data.client.due, 0)

  // Verify audit logs recorded manual due adjustments, BOX updates, note updates, and blocked attempts
  const logs = readDb(dbPath).auditLogs
  assert.ok(logs.some((l) => l.action === 'EDIT_CLIENT_DUE' && l.status === 'Allowed'))
  assert.ok(logs.some((l) => l.action === 'UPDATE_CLIENT_DETAILS' && l.status === 'Allowed'))
  assert.ok(logs.some((l) => l.action === 'UPDATE_CLIENT_DESCRIPTION' && l.status === 'Allowed'))
  assert.ok(logs.some((l) => l.action === 'DELETE_CLIENT_DESCRIPTION' && l.status === 'Allowed'))
  assert.ok(logs.some((l) => l.action === 'UNAUTHORIZED_ADMIN_ACCESS' && l.status === 'Blocked'))
})
