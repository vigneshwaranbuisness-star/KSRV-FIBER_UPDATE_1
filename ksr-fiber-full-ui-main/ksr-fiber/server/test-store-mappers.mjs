import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COLLECTION_TABLE_MAP,
  SUPABASE_TABLES,
  mapAdminToAppUser,
  mapEmployeeToAppUser,
  mapClientToAppUser,
  mapClientToRow,
  mapClientRowToApp,
  mapPaymentToRow,
  mapPaymentRowToApp,
  mapAssignmentToRow,
  mapAssignmentRowToApp,
  mapAuditLogToRow,
  mapAuditLogRowToApp,
  mapReminderLogToRow,
  mapReminderLogRowToApp,
} from './store/mappers.js'

test('mappers cover all 16 Supabase tables in collection mapping', () => {
  assert.equal(SUPABASE_TABLES.length, 16)
  const mappedTables = new Set(Object.values(COLLECTION_TABLE_MAP))
  for (const table of SUPABASE_TABLES) {
    assert.ok(mappedTables.has(table), `missing mapping for table ${table}`)
  }
})

test('admin/employee/client map to app_users shape', () => {
  const admin = mapAdminToAppUser({ id: 'ADM-001', username: 'ksr.owner', name: 'Owner', status: 'Active', passwordHash: 'scrypt$x', credentialsVersion: 2 })
  assert.equal(admin.role, 'owner')
  assert.equal(admin.username, 'ksr.owner')
  assert.equal(admin.password_hash, 'scrypt$x')

  const emp = mapEmployeeToAppUser({ id: 'EMP-001', username: 'emp.arun', name: 'Arun', status: 'Active', passwordHash: 'h', credentialsVersion: 1 })
  assert.equal(emp.role, 'employee')
  assert.equal(emp.id, 'EMP-001')

  const client = mapClientToAppUser({ crf: 'CRF-2026-0001', name: 'Client', status: 'Active', passwordHash: 'h', credentialsVersion: 0 })
  assert.equal(client.role, 'client')
  assert.equal(client.username, 'CRF-2026-0001')
  assert.equal(client.id, 'CRF-2026-0001')
})

test('client row mapping preserves CRF and core fields', () => {
  const row = mapClientToRow({ crf: 'CRF-2026-0001', name: 'Real Customer', mobile: '99999', boxNumber: 'BOX1', plan: 'Plan A', monthlyAmount: 300, due: 100, dueDate: '2026-12-10', status: 'Active' })
  assert.equal(row.crf, 'CRF-2026-0001')
  assert.equal(row.box_number, 'BOX1')
  assert.equal(row.due_amount, 100)

  const app = mapClientRowToApp(row, { password_hash: 'h', credentials_version: 3 })
  assert.equal(app.crf, 'CRF-2026-0001')
  assert.equal(app.boxNumber, 'BOX1')
  assert.equal(app.stb, 'BOX1')
  assert.equal(app.passwordHash, 'h')
})

test('payment mapping preserves ids and amounts', () => {
  const row = mapPaymentToRow({ inv: 'INV-1', receiptNumber: 'RCP-1', crf: 'CRF-2026-0001', isoDate: '2026-12-03', method: 'Cash', billedAmount: 499, paid: 499, bal: 0, status: 'Paid', verificationStatus: 'Verified' })
  assert.equal(row.inv, 'INV-1')
  assert.equal(row.client_crf, 'CRF-2026-0001')
  assert.equal(row.paid_amount, 499)
  const app = mapPaymentRowToApp({ ...row, payment_date: '2026-12-03' }, { name: 'Real Customer', boxNumber: 'BOX1', plan: 'Plan A' })
  assert.equal(app.inv, 'INV-1')
  assert.equal(app.crf, 'CRF-2026-0001')
  assert.equal(app.name, 'Real Customer')
})

test('assignment and audit/reminder mappings preserve key identifiers', () => {
  const asg = mapAssignmentToRow({ assignmentId: 'ASG-0001', employeeId: 'EMP-001', clientId: 'CRF-2026-0001', assignedByAdminId: 'ADM-001', status: 'Active' })
  assert.deepEqual(mapAssignmentRowToApp(asg).clientId, 'CRF-2026-0001')

  const auditRow = mapAuditLogToRow({ logId: 'AUD-1', action: 'X', actorId: 'ADM-001', actorRole: 'owner', actorName: 'Owner', clientIds: ['CRF-2026-0001'], details: 'd', status: 'Allowed', timestamp: '2026-12-07T00:00:00.000Z' })
  assert.equal(mapAuditLogRowToApp(auditRow).logId, 'AUD-1')
  assert.deepEqual(mapAuditLogRowToApp(auditRow).clientIds, ['CRF-2026-0001'])

  const remRow = mapReminderLogToRow({ logId: 'REM-1', crf: 'CRF-2026-0001', clientName: 'Real', channel: 'sms', status: 'Sent', dedupeKey: 'd1', scheduledFor: '2026-12-10', label: 'Due', reason: 'ok', messagePreview: 'msg' })
  const remApp = mapReminderLogRowToApp(remRow)
  assert.equal(remApp.logId, 'REM-1')
  assert.equal(remApp.dedupeKey, 'd1')
  assert.equal(remApp.crf, 'CRF-2026-0001')
})
