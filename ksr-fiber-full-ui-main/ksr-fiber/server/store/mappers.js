export const JSON_COLLECTIONS = Object.freeze([
  'admins',
  'employees',
  'clients',
  'plans',
  'payments',
  'employeeClientAssignments',
  'expenses',
  'complaints',
  'dueAdjustments',
  'clientNotes',
  'employeeSessions',
  'employeeNotifications',
  'auditLogs',
  'reminderSettings',
  'reminderLogs',
  'paymentQr',
  'securityAuditEvents',
  'authMeta',
])

export const SUPABASE_TABLES = Object.freeze([
  'app_users',
  'employees',
  'clients',
  'plans',
  'payments',
  'employee_client_assignments',
  'expenses',
  'complaints',
  'due_adjustments',
  'client_notes',
  'employee_sessions',
  'employee_notifications',
  'audit_logs',
  'reminder_settings',
  'reminder_logs',
  'payment_qr',
])

// JSON collection -> Supabase table mapping (conceptual/operational target).
export const COLLECTION_TABLE_MAP = Object.freeze({
  admins: 'app_users',
  employees: 'employees',
  clients: 'clients',
  plans: 'plans',
  payments: 'payments',
  employeeClientAssignments: 'employee_client_assignments',
  expenses: 'expenses',
  complaints: 'complaints',
  dueAdjustments: 'due_adjustments',
  clientNotes: 'client_notes',
  employeeSessions: 'employee_sessions',
  employeeNotifications: 'employee_notifications',
  auditLogs: 'audit_logs',
  reminderSettings: 'reminder_settings',
  reminderLogs: 'reminder_logs',
  paymentQr: 'payment_qr',
})

const toBool = (v) => Boolean(v)
const toNum = (v, fallback = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}
const toIsoOrNull = (v) => (v ? new Date(v).toISOString() : null)
const toDateOnlyOrNull = (v) => {
  if (!v) return null
  const s = String(v)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
}

export function mapAdminToAppUser(admin) {
  if (!admin) return null
  return {
    id: admin.id,
    username: String(admin.username || '').trim(),
    display_name: admin.name || '',
    role: 'owner',
    status: admin.status || 'Active',
    password_hash: admin.passwordHash || null,
    credentials_version: toNum(admin.credentialsVersion, 0),
    login_blocked_until: toIsoOrNull(admin.loginBlockedUntil),
    blocked_reason: admin.blockedReason || '',
    password_updated_at: toIsoOrNull(admin.passwordUpdatedAt),
  }
}

export function mapEmployeeToAppUser(employee) {
  if (!employee) return null
  return {
    id: employee.id,
    username: String(employee.username || '').trim(),
    display_name: employee.name || '',
    role: 'employee',
    status: employee.status || 'Active',
    password_hash: employee.passwordHash || null,
    credentials_version: toNum(employee.credentialsVersion, 0),
    login_blocked_until: toIsoOrNull(employee.loginBlockedUntil),
    blocked_reason: employee.blockedReason || '',
    password_updated_at: toIsoOrNull(employee.passwordUpdatedAt),
  }
}

export function mapClientToAppUser(client) {
  if (!client) return null
  return {
    id: client.crf,
    username: String(client.crf || '').trim(),
    display_name: client.name || '',
    role: 'client',
    status: client.status || 'Active',
    password_hash: client.passwordHash || null,
    credentials_version: toNum(client.credentialsVersion, 0),
    login_blocked_until: null,
    blocked_reason: '',
    password_updated_at: toIsoOrNull(client.passwordUpdatedAt),
  }
}

export function mapEmployeeToRow(employee) {
  if (!employee) return null
  return {
    id: employee.id,
    user_id: employee.id,
    name: employee.name || '',
    zone: employee.zone || '',
    mobile: employee.mobile || '',
    collection_total: toNum(employee.coll, 0),
    created_at: toIsoOrNull(employee.createdAt),
    last_login_at: toIsoOrNull(employee.lastLoginAt),
    last_logout_at: toIsoOrNull(employee.lastLogoutAt),
    last_seen_at: toIsoOrNull(employee.lastSeenAt),
    last_activity_at: toIsoOrNull(employee.lastActivityAt),
    last_activity_label: employee.lastActivityLabel || null,
    total_login_sessions: toNum(employee.totalLoginSessions, 0),
    last_device: employee.lastDevice || null,
    last_browser: employee.lastBrowser || null,
  }
}

export function mapEmployeeRowToApp(row, auth = {}) {
  if (!row) return null
  return {
    id: row.id,
    username: auth.username || row.id,
    name: row.name || '',
    zone: row.zone || '',
    mobile: row.mobile || '',
    coll: toNum(row.collection_total, 0),
    status: auth.status || 'Active',
    createdAt: row.created_at || null,
    lastLoginAt: row.last_login_at || null,
    lastLogoutAt: row.last_logout_at || null,
    lastSeenAt: row.last_seen_at || null,
    lastActivityAt: row.last_activity_at || null,
    lastActivityLabel: row.last_activity_label || '—',
    totalLoginSessions: toNum(row.total_login_sessions, 0),
    loginBlockedUntil: auth.login_blocked_until || null,
    blockedReason: auth.blocked_reason || '',
    lastDevice: row.last_device || '',
    lastBrowser: row.last_browser || '',
    passwordHash: auth.password_hash || null,
    credentialsVersion: toNum(auth.credentials_version, 0),
    passwordUpdatedAt: auth.password_updated_at || null,
  }
}

export function mapClientToRow(client) {
  if (!client) return null
  return {
    crf: client.crf,
    user_id: client.crf,
    name: client.name || '',
    mobile: client.mobile || '',
    email: client.email || '',
    address: client.address || '',
    area: client.area || '',
    box_number: client.boxNumber ?? client.stb ?? null,
    plan_name: client.plan || '',
    monthly_amount: toNum(client.monthlyAmount, 0),
    due_amount: toNum(client.due, 0),
    due_date: toDateOnlyOrNull(client.dueDate),
    status: client.status || 'Active',
    connection_date: toDateOnlyOrNull(client.connectionDate),
    admin_description: client.adminDescription || '',
  }
}

export function mapClientRowToApp(row, auth = {}) {
  if (!row) return null
  return {
    crf: row.crf,
    name: row.name || '',
    mobile: row.mobile || '',
    email: row.email || '',
    address: row.address || '',
    area: row.area || '',
    boxNumber: row.box_number || '',
    stb: row.box_number || '',
    plan: row.plan_name || '',
    monthlyAmount: toNum(row.monthly_amount, 0),
    status: row.status || 'Active',
    due: toNum(row.due_amount, 0),
    dueDate: row.due_date || null,
    connectionDate: row.connection_date || null,
    passwordHash: auth.password_hash || null,
    credentialsVersion: toNum(auth.credentials_version, 0),
    passwordUpdatedAt: auth.password_updated_at || null,
  }
}

export function mapPlanToRow(plan) {
  if (!plan) return null
  return {
    name: plan.name,
    price: toNum(plan.price, 0),
    validity: plan.validity || '30 Days',
    description: plan.desc || plan.description || '',
    active: plan.active !== false,
  }
}

export function mapPlanRowToApp(row) {
  if (!row) return null
  return {
    name: row.name,
    price: toNum(row.price, 0),
    validity: row.validity || '30 Days',
    desc: row.description || '',
    active: row.active !== false,
  }
}

export function mapPaymentToRow(payment) {
  if (!payment) return null
  return {
    inv: payment.inv,
    receipt_number: payment.receiptNumber || null,
    client_crf: payment.crf,
    payment_date: toDateOnlyOrNull(payment.isoDate || payment.date),
    billing_month: payment.billingMonth || '',
    method: payment.method || '',
    transaction_id: payment.transactionId || '',
    billed_amount: toNum(payment.billedAmount, 0),
    paid_amount: toNum(payment.paid, 0),
    balance_amount: toNum(payment.bal, 0),
    status: payment.status || 'Pending',
    verification_status: payment.verificationStatus || 'Pending',
    collected_by_employee_id: payment.collectedByEmployeeId || null,
    verified_by: payment.verifiedBy || null,
    verified_at: toIsoOrNull(payment.verifiedAt),
    notes: payment.notes || '',
  }
}

export function mapPaymentRowToApp(row, client = null) {
  if (!row) return null
  const isoDate = row.payment_date || null
  return {
    inv: row.inv,
    receiptNumber: row.receipt_number || null,
    crf: row.client_crf,
    name: client?.name || row.client_name || '',
    boxNumber: client?.boxNumber ?? client?.stb ?? row.box_number ?? '',
    stb: client?.boxNumber ?? client?.stb ?? row.box_number ?? '',
    plan: client?.plan || row.plan_name || '',
    date: isoDate ? new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '',
    isoDate,
    billingMonth: row.billing_month || '',
    method: row.method || '',
    transactionId: row.transaction_id || '',
    billedAmount: toNum(row.billed_amount, 0),
    paid: toNum(row.paid_amount, 0),
    bal: toNum(row.balance_amount, 0),
    status: row.status || 'Pending',
    verificationStatus: row.verification_status || 'Pending',
    collectedByEmployeeId: row.collected_by_employee_id || null,
    verifiedBy: row.verified_by || null,
    verifiedAt: row.verified_at || null,
    notes: row.notes || '',
  }
}

export function mapAssignmentToRow(a) {
  if (!a) return null
  return {
    assignment_id: a.assignmentId,
    employee_id: a.employeeId,
    client_crf: a.clientId,
    assigned_by_admin_id: a.assignedByAdminId || null,
    assigned_at: toIsoOrNull(a.assignedAt),
    updated_at: toIsoOrNull(a.updatedAt),
    status: a.status || 'Active',
  }
}

export function mapAssignmentRowToApp(row) {
  if (!row) return null
  return {
    assignmentId: row.assignment_id,
    employeeId: row.employee_id,
    clientId: row.client_crf,
    assignedByAdminId: row.assigned_by_admin_id || null,
    assignedAt: row.assigned_at || null,
    updatedAt: row.updated_at || null,
    status: row.status || 'Active',
  }
}

export function mapExpenseToRow(e) {
  if (!e) return null
  return {
    id: e.expenseId,
    category: e.category,
    description: e.description || '',
    amount: toNum(e.amount, 0),
    expense_date: toDateOnlyOrNull(e.date),
    created_by: e.addedBy || null,
    title: e.title || '',
    payment_method: e.paymentMethod || '',
    notes: e.notes || '',
    updated_at: toIsoOrNull(e.updatedAt),
    updated_by: e.updatedBy || null,
  }
}

export function mapExpenseRowToApp(row) {
  if (!row) return null
  return {
    expenseId: row.id,
    date: row.expense_date,
    title: row.title || row.description || '',
    category: row.category || '',
    amount: toNum(row.amount, 0),
    paymentMethod: row.payment_method || '',
    description: row.description || '',
    notes: row.notes || '',
    addedBy: row.created_by || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    updatedBy: row.updated_by || null,
  }
}

export function mapComplaintToRow(c) {
  if (!c) return null
  return {
    id: c.id,
    client_crf: c.crf || null,
    complaint_type: c.type || '',
    description: c.desc || '',
    assigned_to_employee_id: c.assignedToEmployeeId || null,
    status: c.status || 'Open',
    created_at: toIsoOrNull(c.createdAt),
    resolved_at: toIsoOrNull(c.resolvedAt),
  }
}

export function mapComplaintRowToApp(row, client = null, employee = null) {
  if (!row) return null
  return {
    id: row.id,
    client: client?.name || '',
    crf: row.client_crf || '',
    type: row.complaint_type || '',
    desc: row.description || '',
    to: employee?.name || row.assigned_to_name || '',
    status: row.status || 'Open',
    createdAt: row.created_at || null,
    resolvedAt: row.resolved_at || null,
    assignedToEmployeeId: row.assigned_to_employee_id || null,
  }
}

export function mapDueAdjustmentToRow(a) {
  if (!a) return null
  return {
    id: a.adjustmentId,
    client_crf: a.crf,
    previous_due: toNum(a.previousDue, 0),
    adjusted_amount: toNum(a.newDue, 0) - toNum(a.previousDue, 0),
    new_due: toNum(a.newDue, 0),
    reason: a.note || a.reason || '',
    adjusted_by: a.adjustedBy || null,
    adjusted_by_name: a.adjustedByName || null,
    note: a.note || '',
    event_at: toIsoOrNull(a.timestamp),
  }
}

export function mapDueAdjustmentRowToApp(row) {
  if (!row) return null
  return {
    adjustmentId: row.id,
    crf: row.client_crf,
    previousDue: toNum(row.previous_due, 0),
    newDue: toNum(row.new_due, 0),
    note: row.note || row.reason || '',
    adjustedBy: row.adjusted_by || null,
    adjustedByName: row.adjusted_by_name || '',
    timestamp: row.event_at || row.created_at || null,
  }
}

export function mapClientNoteToRow(n) {
  if (!n) return null
  return {
    id: n.id || `NOTE-${n.crf}`,
    client_crf: n.crf,
    note: n.description || '',
    created_by: n.updatedBy || null,
    created_at: toIsoOrNull(n.updatedAt),
    updated_at: toIsoOrNull(n.updatedAt),
    updated_by_name: n.updatedByName || null,
  }
}

export function mapClientNoteRowToApp(row) {
  if (!row) return null
  return {
    id: row.id,
    crf: row.client_crf,
    description: row.note || '',
    updatedAt: row.updated_at || row.created_at || null,
    updatedBy: row.created_by || null,
    updatedByName: row.updated_by_name || null,
  }
}

export function mapEmployeeSessionToRow(s) {
  if (!s) return null
  return {
    session_id: s.sessionId,
    employee_id: s.employeeId,
    login_at: toIsoOrNull(s.loginAt),
    last_activity_at: toIsoOrNull(s.lastActivityAt),
    last_heartbeat_at: toIsoOrNull(s.lastHeartbeatAt),
    logout_at: toIsoOrNull(s.logoutAt),
    expires_at: toIsoOrNull(s.expiresAt),
    status: s.status || 'Active',
    revoked_by: s.revokedBy || null,
    revoked_reason: s.revokedReason || null,
    device: s.device || null,
    browser: s.browser || null,
    os: s.os || null,
    user_agent: s.userAgent || null,
    ip_address: s.ipAddress || null,
    employee_name: s.employeeName || null,
    username: s.username || null,
    last_activity_label: s.lastActivityLabel || null,
  }
}

export function mapEmployeeSessionRowToApp(row) {
  if (!row) return null
  return {
    sessionId: row.session_id,
    employeeId: row.employee_id,
    employeeName: row.employee_name || '',
    username: row.username || '',
    loginAt: row.login_at || null,
    lastActivityAt: row.last_activity_at || null,
    lastHeartbeatAt: row.last_heartbeat_at || null,
    lastActivityLabel: row.last_activity_label || '',
    logoutAt: row.logout_at || null,
    expiresAt: row.expires_at || null,
    status: row.status || 'Active',
    revokedBy: row.revoked_by || null,
    revokedReason: row.revoked_reason || null,
    device: row.device || null,
    browser: row.browser || null,
    os: row.os || null,
    userAgent: row.user_agent || null,
    ipAddress: row.ip_address || null,
  }
}

export function mapEmployeeNotificationToRow(n) {
  if (!n) return null
  return {
    notification_id: n.notificationId,
    type: n.type,
    severity: n.severity || 'info',
    employee_id: n.employeeId || null,
    title: n.title || '',
    message: n.message || '',
    dedupe_key: n.dedupeKey || null,
    is_read: toBool(n.read),
    created_at: toIsoOrNull(n.createdAt),
    employee_name: n.employeeName || null,
  }
}

export function mapEmployeeNotificationRowToApp(row) {
  if (!row) return null
  return {
    notificationId: row.notification_id,
    type: row.type,
    severity: row.severity || 'info',
    employeeId: row.employee_id || null,
    employeeName: row.employee_name || '',
    title: row.title || '',
    message: row.message || '',
    dedupeKey: row.dedupe_key || null,
    read: Boolean(row.is_read),
    createdAt: row.created_at || null,
  }
}

export function mapAuditLogToRow(log) {
  if (!log) return null
  return {
    log_id: log.logId,
    action: log.action,
    actor_id: log.actorId || null,
    actor_role: log.actorRole || null,
    actor_name: log.actorName || null,
    employee_id: log.employeeId || null,
    client_crfs: Array.isArray(log.clientIds) ? log.clientIds : [],
    details: log.details || '',
    status: log.status || 'Allowed',
    created_at: toIsoOrNull(log.timestamp),
  }
}

export function mapAuditLogRowToApp(row) {
  if (!row) return null
  return {
    logId: row.log_id,
    action: row.action,
    actorId: row.actor_id || null,
    actorRole: row.actor_role || null,
    actorName: row.actor_name || null,
    employeeId: row.employee_id || null,
    clientIds: Array.isArray(row.client_crfs) ? row.client_crfs : [],
    details: row.details || '',
    status: row.status || 'Allowed',
    timestamp: row.created_at || null,
  }
}

export function mapReminderSettingsToRow(settings) {
  return {
    id: 1,
    settings: settings || {},
    updated_by: settings?.updatedBy || null,
    updated_at: toIsoOrNull(settings?.updatedAt),
  }
}

export function mapReminderSettingsRowToApp(row) {
  return row?.settings || null
}

export function mapReminderLogToRow(log) {
  if (!log) return null
  return {
    id: log.logId,
    client_crf: log.crf || null,
    reminder_type: log.stage || log.label || '',
    channel: log.channel || '',
    message: log.messagePreview || '',
    status: log.status || '',
    sent_at: toIsoOrNull(log.sentAt),
    metadata: {
      dedupeKey: log.dedupeKey || null,
      scheduledFor: log.scheduledFor || null,
      clientName: log.clientName || null,
      reason: log.reason || '',
      label: log.label || '',
      stage: log.stage || '',
    },
    dedupe_key: log.dedupeKey || null,
    scheduled_for: toDateOnlyOrNull(log.scheduledFor),
    client_name: log.clientName || null,
    reason: log.reason || '',
    label: log.label || '',
    stage: log.stage || '',
  }
}

export function mapReminderLogRowToApp(row) {
  if (!row) return null
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {}
  return {
    logId: row.id,
    dedupeKey: row.dedupe_key || meta.dedupeKey || null,
    crf: row.client_crf || null,
    clientName: row.client_name || meta.clientName || '',
    channel: row.channel || '',
    stage: row.stage || meta.stage || row.reminder_type || '',
    label: row.label || meta.label || '',
    scheduledFor: row.scheduled_for || meta.scheduledFor || null,
    status: row.status || '',
    reason: row.reason || meta.reason || '',
    messagePreview: row.message || '',
    sentAt: row.sent_at || null,
  }
}

export function mapPaymentQrToRow(qr) {
  return {
    id: 1,
    image_data: null,
    account_label: qr?.upiId || qr?.accountLabel || '',
    updated_by: qr?.updatedBy || null,
    updated_at: toIsoOrNull(qr?.updatedAt),
    image_url: qr?.imageUrl || null,
    download_filename: qr?.downloadFilename || null,
    mime_type: qr?.mimeType || null,
    ext: qr?.ext || null,
    size_bytes: toNum(qr?.sizeBytes, 0),
    original_filename: qr?.originalFilename || null,
    instructions: qr?.instructions || '',
    upi_id: qr?.upiId || null,
    merchant_mobile: qr?.merchantMobile || '',
    stored_filename: qr?.storedFilename || null,
    uploaded_at: toIsoOrNull(qr?.uploadedAt),
  }
}

export function mapPaymentQrRowToApp(row) {
  if (!row) return null
  return {
    id: row.id === 1 ? 'QR-001' : String(row.id),
    imageUrl: row.image_url || '',
    downloadFilename: row.download_filename || '',
    mimeType: row.mime_type || '',
    ext: row.ext || '',
    sizeBytes: toNum(row.size_bytes, 0),
    originalFilename: row.original_filename || '',
    instructions: row.instructions || '',
    upiId: row.upi_id || row.account_label || '',
    merchantMobile: row.merchant_mobile || '',
    storedFilename: row.stored_filename || null,
    uploadedAt: row.uploaded_at || null,
    updatedAt: row.updated_at || null,
    updatedBy: row.updated_by || null,
  }
}
