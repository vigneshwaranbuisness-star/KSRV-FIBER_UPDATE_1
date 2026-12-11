import { nextSequenceId } from './runtimeDb.js'

export function getActiveAssignmentsForEmployee(db, employeeId) {
  return db.employeeClientAssignments.filter(
    (a) => a.employeeId === employeeId && a.status === 'Active'
  )
}

export function getAssignedClientIds(db, employeeId) {
  return new Set(getActiveAssignmentsForEmployee(db, employeeId).map((a) => a.clientId))
}

export function getAssignedEmployeeNamesForClient(db, clientId) {
  const empById = new Map(db.employees.map((e) => [e.id, e.name]))
  return db.employeeClientAssignments
    .filter((a) => a.clientId === clientId && a.status === 'Active')
    .map((a) => empById.get(a.employeeId))
    .filter(Boolean)
}

export function isClientArchived(client) {
  return client?.status === 'Archived'
}

export function getClientStatusLabel(client) {
  return client?.status || 'Active'
}

const SENSITIVE_AUTH_FIELDS = [
  'password',
  'passwordHash',
  'passwordSalt',
  'passwordResetToken',
  'passwordResetTokenHash',
  'passwordSetupToken',
  'passwordSetupTokenHash',
  'passwordSetupExpiresAt',
  'setupToken',
  'setupTokenHash',
  'initialPassword',
]

export function sanitizeClientFields(client) {
  if (!client) return null
  const clean = { ...client }
  delete clean.description
  delete clean.descriptionUpdatedAt
  delete clean.descriptionUpdatedBy
  delete clean.internalNotes
  delete clean.internalDescription
  for (const key of SENSITIVE_AUTH_FIELDS) delete clean[key]
  const boxNumber = String(clean.boxNumber ?? clean.stb ?? '')
  const passwordInitialized = Boolean(client.passwordHash)
  return {
    ...clean,
    boxNumber,
    stb: boxNumber,
    passwordInitialized,
  }
}

export function sanitizeEmployeeFields(employee) {
  if (!employee) return null
  const clean = { ...employee }
  for (const key of SENSITIVE_AUTH_FIELDS) delete clean[key]
  return {
    ...clean,
    passwordInitialized: Boolean(employee.passwordHash),
  }
}

export function sanitizeAdminFields(admin) {
  if (!admin) return null
  const clean = { ...admin }
  for (const key of SENSITIVE_AUTH_FIELDS) delete clean[key]
  return {
    ...clean,
    passwordInitialized: Boolean(admin.passwordHash),
  }
}

export function enrichClientRecord(db, client, user = null) {
  const assignedEmployees = getAssignedEmployeeNamesForClient(db, client.crf)
  const base = sanitizeClientFields(client)
  const record = {
    ...base,
    assignedEmployees,
    emp: assignedEmployees.length ? assignedEmployees.join(', ') : 'Unassigned',
  }

  // STRICT PRIVACY: Only Admin (owner) may ever receive internal client descriptions
  if (user?.role === 'owner') {
    const note = (db.clientNotes || []).find((n) => n.crf === client.crf)
    record.description = note?.description || ''
    record.descriptionUpdatedAt = note?.updatedAt || null
    record.descriptionUpdatedBy = note?.updatedByName || null
    record.previousStatusBeforeArchive = client.previousStatusBeforeArchive ?? null
    record.archivedAt = client.archivedAt || null
    record.archivedBy = client.archivedBy || null
    record.archivedByName = client.archivedByName || null
    record.archiveReason = client.archiveReason || ''
    record.restoredAt = client.restoredAt || null
    record.restoredBy = client.restoredBy || null
    record.restoredByName = client.restoredByName || null
  }

  return record
}

export function canAccessClient(db, user, clientId, { includeArchived = true } = {}) {
  if (!user || !clientId) return false
  const client = (db.clients || []).find((c) => c.crf === clientId)
  if (!client) return false
  if (isClientArchived(client)) {
    // Archived clients are owner/admin-readable only; never accessible to employee/client.
    if (user.role !== 'owner') return false
    return includeArchived
  }
  if (user.role === 'owner') return true
  if (user.role === 'employee') {
    return getAssignedClientIds(db, user.employeeId).has(clientId)
  }
  if (user.role === 'client') {
    return user.clientId === clientId
  }
  return false
}

export function filterClientsForUser(db, user, { includeArchived = false, archivedOnly = false } = {}) {
  if (!user) return []
  const matchesArchive = (c) => {
    const archived = isClientArchived(c)
    if (archivedOnly) return archived
    if (includeArchived) return true
    return !archived
  }
  if (user.role === 'owner') {
    return db.clients.filter(matchesArchive).map((c) => enrichClientRecord(db, c, user))
  }
  if (user.role === 'employee') {
    const allowed = getAssignedClientIds(db, user.employeeId)
    return db.clients
      .filter((c) => allowed.has(c.crf) && !isClientArchived(c))
      .map((c) => enrichClientRecord(db, c, user))
  }
  if (user.role === 'client') {
    return db.clients
      .filter((c) => c.crf === user.clientId && !isClientArchived(c))
      .map((c) => enrichClientRecord(db, c, user))
  }
  return []
}

export function filterPaymentsForUser(db, user, crfFilter = null) {
  if (!user) return []
  let list = db.payments
  if (crfFilter) list = list.filter((p) => p.crf === crfFilter)
  if (user.role === 'owner') return list
  if (user.role === 'employee') {
    const allowed = getAssignedClientIds(db, user.employeeId)
    return list.filter((p) => allowed.has(p.crf))
  }
  if (user.role === 'client') {
    return list.filter((p) => p.crf === user.clientId)
  }
  return []
}

export function filterComplaintsForUser(db, user) {
  if (!user) return []
  if (user.role === 'owner') return db.complaints
  if (user.role === 'employee') {
    const allowed = getAssignedClientIds(db, user.employeeId)
    return db.complaints.filter((c) => allowed.has(c.crf))
  }
  if (user.role === 'client') {
    return db.complaints.filter((c) => c.crf === user.clientId)
  }
  return []
}

export function appendAuditLog(db, entry) {
  const record = {
    logId: nextSequenceId(db.auditLogs, 'logId', 'AUD'),
    action: entry.action,
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    actorName: entry.actorName,
    employeeId: entry.employeeId || null,
    clientIds: Array.isArray(entry.clientIds) ? entry.clientIds : [],
    details: entry.details || '',
    status: entry.status || 'Allowed',
    timestamp: new Date().toISOString(),
  }
  db.auditLogs.unshift(record)
  return record
}

/**
 * Enforces unique (employeeId, clientId) records in employeeClientAssignments.
 * Synchronizes an employee's full list of assigned clients and records audit trails.
 */
export function syncEmployeeAssignments(db, { employeeId, clientIds, adminUser, selectAll = false }) {
  const emp = db.employees.find((e) => e.id === employeeId)
  if (!emp) return { error: 'Employee not found', code: 404 }

  const validClientIds = new Set(db.clients.map((c) => c.crf))
  const archivedClientIds = new Set((db.clients || []).filter((c) => c?.status === 'Archived').map((c) => c.crf))
  const uniqueRequested = [...new Set((clientIds || []).map((id) => String(id).trim()).filter(Boolean))]
  for (const cid of uniqueRequested) {
    if (!validClientIds.has(cid)) {
      return { error: `Unknown client ID: ${cid}`, code: 400 }
    }
    if (archivedClientIds.has(cid)) {
      return { error: `Client ${cid} is archived. Restore the client before assigning.`, code: 409 }
    }
  }

  const targetSet = new Set(uniqueRequested)
  const now = new Date().toISOString()
  const added = []
  const reactivated = []
  const revoked = []

  // Deduplicate defensively and update existing assignment records for this employee
  const seenPairs = new Set()
  const nextAssignments = []
  for (const record of db.employeeClientAssignments) {
    const pairKey = `${record.employeeId}::${record.clientId}`
    if (seenPairs.has(pairKey)) continue
    seenPairs.add(pairKey)

    if (record.employeeId !== employeeId) {
      nextAssignments.push(record)
      continue
    }

    if (targetSet.has(record.clientId)) {
      if (record.status !== 'Active') {
        reactivated.push(record.clientId)
      }
      nextAssignments.push({
        ...record,
        assignedByAdminId: adminUser.userId,
        updatedAt: now,
        status: 'Active',
      })
      targetSet.delete(record.clientId)
    } else {
      if (record.status === 'Active') {
        revoked.push(record.clientId)
      }
      nextAssignments.push({
        ...record,
        assignedByAdminId: adminUser.userId,
        updatedAt: now,
        status: 'Revoked',
      })
    }
  }

  for (const clientId of targetSet) {
    const assignmentId = nextSequenceId(nextAssignments, 'assignmentId', 'ASG')
    nextAssignments.push({
      assignmentId,
      employeeId,
      clientId,
      assignedByAdminId: adminUser.userId,
      assignedAt: now,
      updatedAt: now,
      status: 'Active',
    })
    added.push(clientId)
  }

  db.employeeClientAssignments = nextAssignments

  const action =
    uniqueRequested.length === 0
      ? 'REVOKE_ALL_CLIENT_ACCESS'
      : selectAll
        ? 'ASSIGN_ALL_CLIENTS'
        : 'UPDATE_CLIENT_ASSIGNMENTS'

  const detailsParts = []
  if (added.length) detailsParts.push(`Assigned ${added.length}`)
  if (reactivated.length) detailsParts.push(`Reactivated ${reactivated.length}`)
  if (revoked.length) detailsParts.push(`Revoked ${revoked.length}`)
  if (!detailsParts.length) detailsParts.push('Saved with no net membership change')

  appendAuditLog(db, {
    action,
    actorId: adminUser.userId,
    actorRole: adminUser.role,
    actorName: adminUser.name,
    employeeId,
    clientIds: uniqueRequested,
    details: `${emp.name} (${employeeId}): ${detailsParts.join(', ')} — Active count: ${uniqueRequested.length}`,
    status: 'Allowed',
  })

  return {
    employeeId,
    assignedClientIds: uniqueRequested,
    added,
    reactivated,
    revoked,
  }
}
