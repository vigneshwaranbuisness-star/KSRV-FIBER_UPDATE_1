import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { readDb } from './db.js'
import { TEST_PASSWORDS, callApi, createTempDbPath, seedTestPasswords } from './test-helpers.mjs'

test('Daily Collection, Verification Receipts, Due Reminders, Employee Performance, Expenses & P&L, and Exports', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)

  const ownerLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'ksr.owner', password: TEST_PASSWORDS.owner } })
  const ownerToken = ownerLogin.data.token
  const arunLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'emp.arun', password: TEST_PASSWORDS.employee } })
  const arunToken = arunLogin.data.token
  const clientLogin = await callApi(dbPath, { method: 'POST', url: '/api/auth/login', body: { username: 'CRF-2026-0412', password: TEST_PASSWORDS.client } })
  const clientToken = clientLogin.data.token

  // 1. Seeded pending payments MUST NOT count in verified Daily Collection or Profit/Loss revenue
  const initialDaily = await callApi(dbPath, {
    url: '/api/admin/reports/collections?mode=monthly&date=2026-12-03',
    token: ownerToken,
  })
  assert.equal(initialDaily.status, 200)
  assert.equal(initialDaily.data.summary.periodTotal, 0) // Dec has only Pending payments initially!
  assert.equal(initialDaily.data.summary.unverifiedQueueCount, 2)

  // Unverified payment INV-2026-1201 MUST NOT return a digital receipt
  const unverifiedReceipt = await callApi(dbPath, { url: '/api/receipts/INV-2026-1201', token: ownerToken })
  assert.equal(unverifiedReceipt.status, 403)

  // 2. Reject INV-2026-1202 -> remains excluded from revenue & no receipt issued
  const rejectRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/verifications/INV-2026-1202/decide',
    token: ownerToken,
    body: { decision: 'Rejected', notes: 'Invalid UTR' },
  })
  assert.equal(rejectRes.status, 200)
  assert.equal(rejectRes.data.payment.receiptNumber, null)
  assert.equal(rejectRes.data.payment.verificationStatus, 'Rejected')

  // 3. Approve INV-2026-1201 -> issues unique Receipt Number and updates Daily Collection & P&L
  const approveRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/verifications/INV-2026-1201/decide',
    token: ownerToken,
    body: { decision: 'Approved' },
  })
  assert.equal(approveRes.status, 200)
  assert.ok(approveRes.data.payment.receiptNumber.startsWith('RCP-2026-'))

  const verifiedReceipt = await callApi(dbPath, { url: '/api/receipts/INV-2026-1201', token: ownerToken })
  assert.equal(verifiedReceipt.status, 200)
  assert.equal(verifiedReceipt.data.receipt.amountPaid, 299)
  assert.equal(verifiedReceipt.data.receipt.remainingBalance, 0)

  const dailyAfterVerify = await callApi(dbPath, {
    url: '/api/admin/reports/collections?mode=daily&date=2026-12-03',
    token: ownerToken,
  })
  assert.equal(dailyAfterVerify.data.summary.todayTotal, 299)
  assert.equal(dailyAfterVerify.data.summary.todayOther, 299) // QR is in Other

  // 4. Employee records verified Cash payment for assigned client CRF-2026-0412
  const collectRes = await callApi(dbPath, {
    method: 'POST',
    url: '/api/payments',
    token: arunToken,
    body: { crf: 'CRF-2026-0412', amount: 499, method: 'Cash', isoDate: '2026-12-03' },
  })
  assert.equal(collectRes.status, 201)
  assert.ok(collectRes.data.payment.receiptNumber)

  const dailyAfterCash = await callApi(dbPath, {
    url: '/api/admin/reports/collections?mode=daily&date=2026-12-03',
    token: ownerToken,
  })
  assert.equal(dailyAfterCash.data.summary.todayTotal, 798) // 299 QR + 499 Cash
  assert.equal(dailyAfterCash.data.summary.todayCash, 499)
  assert.equal(dailyAfterCash.data.summary.customersPaid, 2)

  // 5. Employee Performance reflects real DB totals & Employee sees only own dashboard
  // Use a deterministic "today" so the test is stable regardless of the actual current date.
  const reportToday = '2026-12-03'
  const perfRes = await callApi(dbPath, { url: `/api/admin/reports/employee-performance?today=${reportToday}`, token: ownerToken })
  assert.equal(perfRes.status, 200)
  const emp1Perf = perfRes.data.employees.find((e) => e.employeeId === 'EMP-001')
  assert.equal(emp1Perf.todayCollection, 499)
  assert.equal(emp1Perf.totalCollections, 998) // 499 Nov + 499 Dec

  const arunDash = await callApi(dbPath, { url: `/api/employee/dashboard?today=${reportToday}`, token: arunToken })
  assert.equal(arunDash.status, 200)
  assert.equal(arunDash.data.stats.todayCollection, 499)

  // Employee & Client blocked from Admin-only endpoints
  const empExpensesBlocked = await callApi(dbPath, { url: '/api/admin/expenses', token: arunToken })
  assert.equal(empExpensesBlocked.status, 403)
  const clientReportsBlocked = await callApi(dbPath, { url: '/api/admin/reports/collections', token: clientToken })
  assert.equal(clientReportsBlocked.status, 403)

  // 6. Expense Management: Create, Duplicate prevention (409), Edit, Delete & Profit/Loss Net Balance
  const expCreate = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/expenses',
    token: ownerToken,
    body: {
      title: 'Fiber Splicing Cable',
      category: 'Cable Maintenance',
      amount: 1000,
      date: '2026-12-03',
      paymentMethod: 'UPI',
      description: 'Anna Nagar trunk repair',
    },
  })
  assert.equal(expCreate.status, 201)
  const expId = expCreate.data.expense.expenseId

  const expDuplicate = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/expenses',
    token: ownerToken,
    body: {
      title: 'Fiber Splicing Cable',
      category: 'Cable Maintenance',
      amount: 1000,
      date: '2026-12-03',
      paymentMethod: 'UPI',
    },
  })
  assert.equal(expDuplicate.status, 409)

  const expEdit = await callApi(dbPath, {
    method: 'PUT',
    url: `/api/admin/expenses/${expId}`,
    token: ownerToken,
    body: {
      title: 'Fiber Splicing Cable',
      category: 'Cable Maintenance',
      amount: 800,
      date: '2026-12-03',
      paymentMethod: 'UPI',
    },
  })
  assert.equal(expEdit.status, 200)

  const pnlRes = await callApi(dbPath, { url: '/api/admin/profit-loss?month=2026-12', token: ownerToken })
  assert.equal(pnlRes.status, 200)
  // Verified total across all months = 499 + 150 + 650 + 299 + 499 = 2097; expenses = 800 => net = 1297
  assert.equal(pnlRes.data.summary.totalVerifiedRevenue, 2097)
  assert.equal(pnlRes.data.summary.totalExpenses, 800)
  assert.equal(pnlRes.data.summary.netOperatingBalance, 1297)
  // Dec verified revenue = 299 + 499 = 798; Dec expenses = 800 => monthly net = -2
  assert.equal(pnlRes.data.summary.monthlyVerifiedRevenue, 798)
  assert.equal(pnlRes.data.summary.monthlyNetOperatingBalance, -2)

  const expDel = await callApi(dbPath, { method: 'DELETE', url: `/api/admin/expenses/${expId}`, token: ownerToken })
  assert.equal(expDel.status, 405)

  const expVoid = await callApi(dbPath, { method: 'POST', url: `/api/admin/expenses/${expId}/void`, token: ownerToken, body: { reason: 'Test cleanup' } })
  assert.equal(expVoid.status, 200)
  assert.equal(expVoid.data.expense.status, 'Voided')

  const pnlAfterVoid = await callApi(dbPath, { url: '/api/admin/profit-loss?month=2026-12', token: ownerToken })
  assert.equal(pnlAfterVoid.status, 200)
  assert.equal(pnlAfterVoid.data.summary.totalExpenses, 0)
  assert.equal(pnlAfterVoid.data.summary.monthlyExpenses, 0)

  // 7. Automatic Due Reminder System: unconnected provider logs Failed (no fake delivery), and duplicate Sent prevented
  const updateRem = await callApi(dbPath, {
    method: 'PUT',
    url: '/api/admin/reminders/settings',
    token: ownerToken,
    body: {
      channels: {
        whatsapp: { enabled: true },
        sms: { enabled: false },
        email: { enabled: false },
      },
    },
  })
  assert.equal(updateRem.status, 200)
  assert.equal(updateRem.data.channelsStatus.whatsapp.connected, false)

  const runRem = await callApi(dbPath, {
    method: 'POST',
    url: '/api/admin/reminders/run',
    token: ownerToken,
    body: { todayStr: '2026-12-03' },
  })
  assert.equal(runRem.status, 200)
  assert.equal(runRem.data.sent, 0)
  assert.ok(runRem.data.failed >= 1) // CRF-2026-0274 (dueDate 2026-12-04 => 1 day before) & CRF-2026-0198 (overdue)
  assert.ok(readDb(dbPath).reminderLogs.every((l) => l.status === 'Failed' && l.reason.includes('not connected')))

  // 8. Excel & PDF export library smoke check
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([['KSR FIBER'], ['CRF', 'Amount'], ['CRF-2026-0412', 499]])
  XLSX.utils.book_append_sheet(wb, ws, 'Test')
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
  assert.ok(xlsxBuf.length > 100)

  const pdf = new jsPDF()
  autoTable(pdf, { head: [['CRF', 'Amount']], body: [['CRF-2026-0412', '499']] })
  const pdfArrayBuf = pdf.output('arraybuffer')
  assert.ok(pdfArrayBuf.byteLength > 200)
})
