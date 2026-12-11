import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_DATA_DIR = path.join(__dirname, 'data')

export const EXPENSE_CATEGORIES = [
  'Employee Salary',
  'Cable Maintenance',
  'Equipment',
  'Electricity',
  'Office Expenses',
  'Transportation',
  'Other Expenses',
]

export function getTodayIso() {
  return new Date().toISOString().slice(0, 10)
}

function defaultReminderSettings(now = new Date().toISOString()) {
  return {
    schedules: {
      daysBefore7: true,
      daysBefore3: true,
      daysBefore1: true,
      onDueDate: true,
      afterDueEnabled: true,
      afterDueDays: [3, 7],
    },
    channels: {
      whatsapp: {
        enabled: false,
        provider: 'WhatsApp Cloud API',
        webhookUrl: '',
        accountLabel: '',
        hasCredentials: false,
      },
      sms: {
        enabled: false,
        provider: 'SMS Gateway (HTTP / DLT)',
        webhookUrl: '',
        senderId: '',
        hasCredentials: false,
      },
      email: {
        enabled: false,
        provider: 'Email Gateway (SMTP / HTTP)',
        webhookUrl: '',
        fromEmail: '',
        hasCredentials: false,
      },
    },
    templates: {
      upcoming:
        'Dear {{name}} ({{crf}}), your KSR FIBER {{plan}} bill of ₹{{amount}} is due on {{dueDate}}. Please pay on time to avoid service interruption.',
      dueToday:
        'Reminder: Dear {{name}} ({{crf}}), your KSR FIBER {{plan}} bill of ₹{{amount}} is due today ({{dueDate}}).',
      overdue:
        'Overdue Notice: Dear {{name}} ({{crf}}), your KSR FIBER {{plan}} bill of ₹{{amount}} was due on {{dueDate}}. Please settle your dues at the earliest.',
    },
    updatedAt: now,
    updatedBy: 'ADM-001',
  }
}

function createSeedData() {
  const now = '2026-11-01T09:00:00.000Z'
  return {
    admins: [
      { id: 'ADM-001', username: 'ksr.owner', name: 'Suresh Rajan', role: 'owner', status: 'Active' },
    ],
    employees: [
      { id: 'EMP-001', username: 'emp.arun', name: 'Arun Kumar', zone: 'Anna Nagar', mobile: '98400 10001', coll: 499, status: 'Active', createdAt: now },
      { id: 'EMP-002', username: 'emp.prakash', name: 'Prakash V.', zone: 'Velachery', mobile: '98400 10002', coll: 150, status: 'Active', createdAt: now },
      { id: 'EMP-003', username: 'emp.deepak', name: 'Deepak M.', zone: 'Tambaram', mobile: '98400 10003', coll: 650, status: 'Active', createdAt: now },
      { id: 'EMP-004', username: 'emp.naveen', name: 'Naveen R.', zone: 'Porur', mobile: '98400 10004', coll: 0, status: 'Suspended', createdAt: now },
    ],
    clients: [
      { crf: 'CRF-2026-0412', name: 'Karthik Subramanian', mobile: '98400 11223', email: 'karthik@example.com', address: '14, 2nd Cross Street, Anna Nagar, Chennai', boxNumber: 'STB-7781-A2', stb: 'STB-7781-A2', plan: 'HD Family Pack', monthlyAmount: 499, status: 'Active', due: 0, dueDate: '2026-12-10' },
      { crf: 'CRF-2026-0389', name: 'Meenakshi Sundaram', mobile: '98410 44556', email: 'meenakshi@example.com', address: '8, Velachery Main Road, Chennai', boxNumber: 'STB-7745-C9', stb: 'STB-7745-C9', plan: 'South Silver SD', monthlyAmount: 299, status: 'Active', due: 299, dueDate: '2026-12-06' },
      { crf: 'CRF-2026-0274', name: 'Vigneshwaran K.', mobile: '99620 77889', email: 'vignesh@example.com', address: '22, East Tambaram, Chennai', boxNumber: 'STB-7102-B4', stb: 'STB-7102-B4', plan: 'Sports & Cinema HD', monthlyAmount: 650, status: 'Inactive', due: 650, dueDate: '2026-12-04' },
      { crf: 'CRF-2026-0198', name: 'Lakshmi Narayanan', mobile: '90030 12345', email: 'lakshmi@example.com', address: '5, Porur Trunk Road, Chennai', boxNumber: 'STB-6620-D1', stb: 'STB-6620-D1', plan: 'South Silver SD', monthlyAmount: 299, status: 'Suspended', due: 897, dueDate: '2026-11-26' },
    ],
    plans: [
      { name: 'HD Family Pack', price: 499, validity: '30 Days', desc: 'All HD family and entertainment channels' },
      { name: 'South Silver SD', price: 299, validity: '30 Days', desc: 'Popular South Indian SD channels' },
      { name: 'Sports & Cinema HD', price: 650, validity: '30 Days', desc: 'Sports and movie channels in HD' },
    ],
    payments: [
      {
        inv: 'INV-2026-1108',
        receiptNumber: 'RCP-2026-0001',
        crf: 'CRF-2026-0412',
        name: 'Karthik Subramanian',
        stb: 'STB-7781-A2',
        plan: 'HD Family Pack',
        date: '02 Nov 2026',
        isoDate: '2026-11-02',
        billingMonth: 'November 2026',
        method: 'UPI',
        transactionId: '4312985521',
        billedAmount: 499,
        paid: 499,
        bal: 0,
        status: 'Paid',
        verificationStatus: 'Verified',
        collectedByEmployeeId: 'EMP-001',
        verifiedBy: 'Suresh Rajan',
        verifiedAt: '2026-11-02T11:15:00.000Z',
      },
      {
        inv: 'INV-2026-1107',
        receiptNumber: 'RCP-2026-0002',
        crf: 'CRF-2026-0389',
        name: 'Meenakshi Sundaram',
        stb: 'STB-7745-C9',
        plan: 'South Silver SD',
        date: '01 Nov 2026',
        isoDate: '2026-11-01',
        billingMonth: 'November 2026',
        method: 'Cash',
        transactionId: '',
        billedAmount: 299,
        paid: 150,
        bal: 149,
        status: 'Partial',
        verificationStatus: 'Verified',
        collectedByEmployeeId: 'EMP-002',
        verifiedBy: 'Suresh Rajan',
        verifiedAt: '2026-11-01T16:40:00.000Z',
      },
      {
        inv: 'INV-2026-1106',
        receiptNumber: 'RCP-2026-0003',
        crf: 'CRF-2026-0274',
        name: 'Vigneshwaran K.',
        stb: 'STB-7102-B4',
        plan: 'Sports & Cinema HD',
        date: '30 Oct 2026',
        isoDate: '2026-10-30',
        billingMonth: 'October 2026',
        method: 'QR',
        transactionId: '4312979042',
        billedAmount: 650,
        paid: 650,
        bal: 0,
        status: 'Paid',
        verificationStatus: 'Verified',
        collectedByEmployeeId: 'EMP-003',
        verifiedBy: 'Suresh Rajan',
        verifiedAt: '2026-10-30T14:20:00.000Z',
      },
      {
        inv: 'INV-2026-1201',
        receiptNumber: null,
        crf: 'CRF-2026-0389',
        name: 'Meenakshi Sundaram',
        stb: 'STB-7745-C9',
        plan: 'South Silver SD',
        date: '03 Dec 2026',
        isoDate: '2026-12-03',
        billingMonth: 'December 2026',
        method: 'QR',
        transactionId: '4312981104',
        billedAmount: 299,
        paid: 299,
        bal: 0,
        status: 'Pending',
        verificationStatus: 'Pending',
        collectedByEmployeeId: 'EMP-002',
        verifiedBy: null,
        verifiedAt: null,
      },
      {
        inv: 'INV-2026-1202',
        receiptNumber: null,
        crf: 'CRF-2026-0274',
        name: 'Vigneshwaran K.',
        stb: 'STB-7102-B4',
        plan: 'Sports & Cinema HD',
        date: '03 Dec 2026',
        isoDate: '2026-12-03',
        billingMonth: 'December 2026',
        method: 'UPI',
        transactionId: '4312989910',
        billedAmount: 650,
        paid: 650,
        bal: 0,
        status: 'Pending',
        verificationStatus: 'Pending',
        collectedByEmployeeId: 'EMP-003',
        verifiedBy: null,
        verifiedAt: null,
      },
    ],
    complaints: [
      { id: 'CMP-1041', client: 'Karthik Subramanian', crf: 'CRF-2026-0412', type: 'No Signal', desc: 'Channels not coming since morning', to: 'Arun Kumar', status: 'Open' },
      { id: 'CMP-1039', client: 'Meenakshi Sundaram', crf: 'CRF-2026-0389', type: 'Set-top Box', desc: 'Remote not working', to: 'Prakash V.', status: 'In Progress' },
      { id: 'CMP-1030', client: 'Vigneshwaran K.', crf: 'CRF-2026-0274', type: 'Billing', desc: 'Wrong amount in invoice', to: 'Deepak M.', status: 'Resolved' },
    ],
    employeeClientAssignments: [
      { assignmentId: 'ASG-0001', employeeId: 'EMP-001', clientId: 'CRF-2026-0412', assignedByAdminId: 'ADM-001', assignedAt: now, updatedAt: now, status: 'Active' },
      { assignmentId: 'ASG-0002', employeeId: 'EMP-002', clientId: 'CRF-2026-0389', assignedByAdminId: 'ADM-001', assignedAt: now, updatedAt: now, status: 'Active' },
      { assignmentId: 'ASG-0003', employeeId: 'EMP-003', clientId: 'CRF-2026-0274', assignedByAdminId: 'ADM-001', assignedAt: now, updatedAt: now, status: 'Active' },
      { assignmentId: 'ASG-0004', employeeId: 'EMP-004', clientId: 'CRF-2026-0198', assignedByAdminId: 'ADM-001', assignedAt: now, updatedAt: now, status: 'Active' },
    ],
    expenses: [],
    dueAdjustments: [],
    clientNotes: [],
    employeeSessions: [],
    employeeNotifications: [],
    paymentQr: null,
    reminderSettings: defaultReminderSettings(now),
    reminderLogs: [],
    auditLogs: [
      {
        logId: 'AUD-0001',
        action: 'INITIAL_ASSIGNMENT_SEED',
        actorId: 'ADM-001',
        actorRole: 'owner',
        actorName: 'Suresh Rajan',
        employeeId: 'ALL',
        clientIds: ['CRF-2026-0412', 'CRF-2026-0389', 'CRF-2026-0274', 'CRF-2026-0198'],
        details: 'Initialized employee-wise client access assignments',
        status: 'Allowed',
        timestamp: now,
      },
    ],
  }
}

function parseDisplayDateToIso(dateStr) {
  if (!dateStr) return getTodayIso()
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr
  const parsed = Date.parse(dateStr)
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10)
  return getTodayIso()
}

function ensureAuthFields(record) {
  if (!record || typeof record !== 'object') return record
  if (record.credentialsVersion === undefined || record.credentialsVersion === null) {
    record.credentialsVersion = record.passwordHash ? 1 : 0
  }
  if (record.passwordUpdatedAt === undefined) record.passwordUpdatedAt = record.passwordUpdatedAt || null
  // Never keep legacy plaintext password fields
  if (Object.prototype.hasOwnProperty.call(record, 'password')) delete record.password
  if (Object.prototype.hasOwnProperty.call(record, 'passwordSalt') && !record.passwordHash) {
    delete record.passwordSalt
  }
  return record
}

export function backupDatabaseFile(dbPath) {
  if (!dbPath || !fs.existsSync(dbPath)) return null
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = `${dbPath}.bak-${stamp}`
  fs.copyFileSync(dbPath, backupPath)
  return backupPath
}

export function migrateDb(db) {
  const clientByCrf = new Map((db.clients || []).map((c) => [c.crf, c]))
  const defaultDueDates = {
    'CRF-2026-0412': '2026-12-10',
    'CRF-2026-0389': '2026-12-06',
    'CRF-2026-0274': '2026-12-04',
    'CRF-2026-0198': '2026-11-26',
  }
  const activeEmpByCrf = new Map()
  for (const a of db.employeeClientAssignments || []) {
    if (a.status === 'Active' && !activeEmpByCrf.has(a.clientId)) {
      activeEmpByCrf.set(a.clientId, a.employeeId)
    }
  }

  if (!Array.isArray(db.clientNotes)) db.clientNotes = []
  if (!Array.isArray(db.idempotencyRecords)) db.idempotencyRecords = []
  const noteByCrf = new Map(db.clientNotes.map((n) => [n.crf, n]))
  const planPriceByName = new Map((db.plans || []).map((p) => [p.name, Number(p.price || 0)]))

  db.clients = (db.clients || []).map((c) => {
    const boxNumber = String(c.boxNumber ?? c.stb ?? '').trim()
    const monthlyAmount =
      c.monthlyAmount !== undefined && c.monthlyAmount !== null && c.monthlyAmount !== ''
        ? Number(c.monthlyAmount)
        : planPriceByName.get(c.plan) || 0

    // Migrate any legacy inline description out of the public client record into private clientNotes
    if (typeof c.description === 'string' && c.description.trim() && !noteByCrf.has(c.crf)) {
      const migrated = {
        crf: c.crf,
        description: c.description.trim(),
        updatedAt: new Date().toISOString(),
        updatedBy: 'ADM-001',
        updatedByName: 'Suresh Rajan',
      }
      db.clientNotes.push(migrated)
      noteByCrf.set(c.crf, migrated)
    }

    const clean = { ...c }
    delete clean.description
    delete clean.internalNotes
    delete clean.internalDescription

    const validStatuses = new Set(['Active', 'Inactive', 'Suspended', 'Archived'])
    const status = validStatuses.has(clean.status) ? clean.status : 'Active'
    const prevStatus = ['Active', 'Inactive', 'Suspended'].includes(clean.previousStatusBeforeArchive)
      ? clean.previousStatusBeforeArchive
      : null

    return {
      ...clean,
      status,
      previousStatusBeforeArchive: status === 'Archived' ? prevStatus : null,
      archivedAt: clean.archivedAt || null,
      archivedBy: clean.archivedBy || null,
      archivedByName: clean.archivedByName || null,
      archiveReason: typeof clean.archiveReason === 'string' ? clean.archiveReason : '',
      restoredAt: clean.restoredAt || null,
      restoredBy: clean.restoredBy || null,
      restoredByName: clean.restoredByName || null,
      dueDate: c.dueDate || defaultDueDates[c.crf] || '2026-12-10',
      email: c.email || '',
      address: c.address ?? '',
      boxNumber,
      stb: boxNumber,
      monthlyAmount,
    }
  })

  let rcpCounter = 0
  for (const p of db.payments || []) {
    if (p.receiptNumber) {
      const m = String(p.receiptNumber).match(/(\d+)$/)
      if (m) rcpCounter = Math.max(rcpCounter, Number(m[1]))
    }
  }

  db.payments = (db.payments || []).map((p) => {
    const client = clientByCrf.get(p.crf)
    const isoDate = p.isoDate || parseDisplayDateToIso(p.date)
    const verificationStatus =
      p.verificationStatus || (p.status === 'Pending' ? 'Pending' : p.status === 'Rejected' ? 'Rejected' : 'Verified')
    let receiptNumber = p.receiptNumber ?? null
    if (verificationStatus === 'Verified' && !receiptNumber) {
      rcpCounter += 1
      receiptNumber = `RCP-2026-${String(rcpCounter).padStart(4, '0')}`
    }
    if (verificationStatus !== 'Verified') {
      receiptNumber = null
    }
    const boxNumber = String(p.boxNumber ?? p.stb ?? client?.boxNumber ?? client?.stb ?? '')
    return {
      ...p,
      boxNumber,
      stb: boxNumber,
      plan: p.plan || client?.plan || '',
      isoDate,
      billingMonth: p.billingMonth || new Date(`${isoDate}T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      billedAmount: Number(p.billedAmount ?? (Number(p.paid || 0) + Number(p.bal || 0))),
      transactionId: p.transactionId || '',
      verificationStatus,
      receiptNumber,
      collectedByEmployeeId: p.collectedByEmployeeId || activeEmpByCrf.get(p.crf) || null,
      verifiedBy: verificationStatus === 'Verified' ? (p.verifiedBy || 'Suresh Rajan') : p.verifiedBy || null,
      verifiedAt: verificationStatus === 'Verified' ? (p.verifiedAt || `${isoDate}T10:00:00.000Z`) : p.verifiedAt || null,
    }
  })

  if (!Array.isArray(db.expenses)) db.expenses = []
  db.expenses = (db.expenses || []).map((e) => {
    const expense = e && typeof e === 'object' ? { ...e } : {}
    const status = expense.status === 'Voided' ? 'Voided' : 'Active'
    const history = Array.isArray(expense.history) ? expense.history : []
    return {
      ...expense,
      status,
      history,
      voidedAt: expense.voidedAt || null,
      voidedBy: expense.voidedBy || null,
      voidedByName: expense.voidedByName || null,
      voidReason: typeof expense.voidReason === 'string' ? expense.voidReason : '',
    }
  })
  if (!Array.isArray(db.dueAdjustments)) db.dueAdjustments = []
  if (!Array.isArray(db.clientNotes)) db.clientNotes = []
  if (!Array.isArray(db.employeeSessions)) db.employeeSessions = []
  if (!Array.isArray(db.employeeNotifications)) db.employeeNotifications = []
  if (db.paymentQr === undefined) db.paymentQr = null
  if (!db.reminderSettings) db.reminderSettings = defaultReminderSettings()
  if (!Array.isArray(db.reminderLogs)) db.reminderLogs = []
  if (!Array.isArray(db.auditLogs)) db.auditLogs = []

  db.employees = (db.employees || []).map((e) =>
    ensureAuthFields({
      ...e,
      createdAt: e.createdAt || '2026-11-01T09:00:00.000Z',
      lastLoginAt: e.lastLoginAt || null,
      lastLogoutAt: e.lastLogoutAt || null,
      lastSeenAt: e.lastSeenAt || null,
      lastActivityAt: e.lastActivityAt || null,
      lastActivityLabel: e.lastActivityLabel || '—',
      totalLoginSessions: Number(e.totalLoginSessions || 0),
      loginBlockedUntil: e.loginBlockedUntil || null,
      blockedReason: e.blockedReason || '',
      lastDevice: e.lastDevice || '',
      lastBrowser: e.lastBrowser || '',
    })
  )

  db.admins = (db.admins || []).map((a) => ensureAuthFields({ ...a }))
  db.clients = (db.clients || []).map((c) => ensureAuthFields({ ...c }))

  if (!Array.isArray(db.securityAuditEvents)) db.securityAuditEvents = []
  if (!db.authMeta || typeof db.authMeta !== 'object') {
    db.authMeta = {
      passwordMigrationVersion: 1,
      passwordMigrationAt: null,
      bootstrapCompletedAt: null,
    }
  }

  return db
}

/**
 * One-time backup marker for password-security migration.
 * Does not invent passwords. Safe to call repeatedly.
 */
// Per-db-path async serialization queue. Single-process safety: prevents concurrent
// read-modify-write interleaving inside this Node process. Not a cross-process OS lock.
const dbMutationQueues = new Map()

function getDbQueueKey(dbPath = resolveDbPath()) {
  return path.resolve(dbPath)
}

async function withDbMutationLock(dbPath, fn) {
  const key = getDbQueueKey(dbPath)
  const previous = dbMutationQueues.get(key) || Promise.resolve()
  let release
  const current = new Promise((resolve) => { release = resolve })
  const tail = previous.then(() => current)
  dbMutationQueues.set(key, tail)
  await previous.catch(() => {})
  try {
    return await fn()
  } finally {
    release()
    if (dbMutationQueues.get(key) === tail) dbMutationQueues.delete(key)
  }
}

export function ensurePasswordMigrationBackup(dbPath = resolveDbPath()) {
  // Uses mutateDb so backup marker + metadata write are serialized with other mutations.
  ensureDb(dbPath)
  const markerPath = path.join(path.dirname(dbPath), '.password-migration-backed-up')
  if (fs.existsSync(markerPath)) return null
  const backupPath = backupDatabaseFile(dbPath)
  fs.writeFileSync(
    markerPath,
    JSON.stringify({ backedUpAt: new Date().toISOString(), backupPath }, null, 2),
    'utf8'
  )
  return mutateDb((db) => {
    db.authMeta = {
      ...(db.authMeta || {}),
      passwordMigrationVersion: 1,
      passwordMigrationAt: new Date().toISOString(),
      backupPath,
    }
    return backupPath
  }, dbPath)
}

export function resolveDbPath(customPath) {
  return customPath || process.env.KSR_DB_PATH || path.join(DEFAULT_DATA_DIR, 'db.json')
}

export function resolveUploadsDir(dbPath = resolveDbPath()) {
  const dir = path.join(path.dirname(dbPath), 'uploads')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function ensureDb(dbPath = resolveDbPath()) {
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify(createSeedData(), null, 2), 'utf8')
  }
  // One-time backup before password-security era; never invents passwords.
  const markerPath = path.join(dir, '.password-migration-backed-up')
  if (!fs.existsSync(markerPath) && fs.existsSync(dbPath)) {
    try {
      const backupPath = backupDatabaseFile(dbPath)
      fs.writeFileSync(
        markerPath,
        JSON.stringify({ backedUpAt: new Date().toISOString(), backupPath }, null, 2),
        'utf8'
      )
    } catch {
      // Backup failure must not block reads; operators should monitor disk permissions.
    }
  }
  return dbPath
}

function readDbUnlocked(dbPath = resolveDbPath()) {
  ensureDb(dbPath)
  return migrateDb(JSON.parse(fs.readFileSync(dbPath, 'utf8')))
}

function writeDbUnlocked(data, dbPath = resolveDbPath()) {
  ensureDb(dbPath)
  const tmpPath = `${dbPath}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8')
  try {
    fs.renameSync(tmpPath, dbPath)
  } catch {
    try {
      fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8')
    } finally {
      if (fs.existsSync(tmpPath)) {
        try { fs.unlinkSync(tmpPath) } catch {}
      }
    }
  }
}

export function readDb(dbPath = resolveDbPath()) {
  return readDbUnlocked(dbPath)
}

export async function writeDb(data, dbPath = resolveDbPath()) {
  return withDbMutationLock(dbPath, async () => {
    writeDbUnlocked(data, dbPath)
  })
}

export async function mutateDb(mutator, dbPath = resolveDbPath()) {
  return withDbMutationLock(dbPath, async () => {
    const db = readDbUnlocked(dbPath)
    const result = await mutator(db)
    writeDbUnlocked(db, dbPath)
    return result
  })
}

export function nextSequenceId(items, field, prefix, width = 4) {
  // Must be called inside mutateDb's serialized critical section for uniqueness.
  let max = 0
  for (const item of items || []) {
    const raw = String(item?.[field] || '')
    const match = raw.match(/(\d+)$/)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `${prefix}-${String(max + 1).padStart(width, '0')}`
}
