import { nextSequenceId } from './runtimeDb.js'
import { appendAuditLog, getAssignedClientIds } from './accessControl.js'
import { getEmployeePerformanceReport, getVerifiedPayments } from './reports.js'

export const ONLINE_WINDOW_MS = 2 * 60 * 1000 // 2 minutes of verified active interaction/heartbeat
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000 // 8-hour shift session expiry

export function parseUserAgent(uaRaw = '') {
  const ua = String(uaRaw || '')
  if (!ua) {
    return { browser: 'Unknown', os: 'Unknown', device: 'Unknown', userAgent: '' }
  }

  let browser = 'Other'
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge'
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera'
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Google Chrome'
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox'
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari'
  else if (/node|undici|curl/i.test(ua)) browser = 'API Client'

  let os = 'Other'
  if (/Windows NT/i.test(ua)) os = 'Windows'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  else if (/Linux/i.test(ua)) os = 'Linux'

  let device = 'Desktop'
  if (/iPad|Tablet/i.test(ua)) device = 'Tablet'
  else if (/Mobile|Android|iPhone|iPod/i.test(ua)) device = 'Mobile'
  else if (/node|undici|curl/i.test(ua)) device = 'CLI / API'

  return { browser, os, device, userAgent: ua.slice(0, 240) }
}

export function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim()
  }
  return req?.socket?.remoteAddress || '127.0.0.1'
}

export function isEmployeeLoginBlocked(emp, nowMs = Date.now()) {
  if (!emp) return { blocked: true, reason: 'Employee record not found.' }
  if (emp.status !== 'Active') {
    return {
      blocked: true,
      reason: `Your employee account is ${emp.status.toLowerCase()}. Contact the KSR FIBER Admin to restore access.`,
    }
  }
  if (emp.loginBlockedUntil) {
    const untilMs = Date.parse(emp.loginBlockedUntil)
    if (!Number.isNaN(untilMs) && untilMs > nowMs) {
      const untilLabel = new Date(untilMs).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
      return {
        blocked: true,
        reason: `Your login is temporarily blocked until ${untilLabel}${emp.blockedReason ? ` (${emp.blockedReason})` : ''}.`,
      }
    }
  }
  return { blocked: false, reason: '' }
}

export function expireStaleSessions(db, nowMs = Date.now()) {
  let changed = false
  for (const s of db.employeeSessions || []) {
    if (s.status === 'Active' && s.expiresAt && Date.parse(s.expiresAt) <= nowMs) {
      s.status = 'Expired'
      s.logoutAt = s.expiresAt
      changed = true
    }
  }
  return changed
}

export function isEmployeeOnline(db, employeeId, { nowMs = Date.now(), onlineWindowMs = ONLINE_WINDOW_MS } = {}) {
  const emp = (db.employees || []).find((e) => e.id === employeeId)
  if (!emp || isEmployeeLoginBlocked(emp, nowMs).blocked) {
    return { online: false, lastSeenAt: emp?.lastSeenAt || null, activeSession: null }
  }

  const activeSessions = (db.employeeSessions || [])
    .filter((s) => s.employeeId === employeeId && s.status === 'Active')
    .filter((s) => !s.expiresAt || Date.parse(s.expiresAt) > nowMs)
    .sort((a, b) => String(b.lastActivityAt || '').localeCompare(String(a.lastActivityAt || '')))

  const latest = activeSessions[0] || null
  if (!latest) {
    return { online: false, lastSeenAt: emp.lastSeenAt || null, activeSession: null }
  }

  const lastActMs = Date.parse(latest.lastActivityAt || latest.loginAt || '')
  const online = !Number.isNaN(lastActMs) && (nowMs - lastActMs <= onlineWindowMs)
  return {
    online,
    lastSeenAt: emp.lastSeenAt || latest.lastActivityAt || latest.loginAt || null,
    activeSession: online ? sanitizeSession(latest) : null,
  }
}

export function sanitizeSession(s) {
  if (!s) return null
  return {
    sessionId: s.sessionId,
    employeeId: s.employeeId,
    employeeName: s.employeeName,
    username: s.username,
    loginAt: s.loginAt,
    lastActivityAt: s.lastActivityAt,
    lastActivityLabel: s.lastActivityLabel,
    logoutAt: s.logoutAt,
    expiresAt: s.expiresAt,
    status: s.status,
    revokedBy: s.revokedBy || null,
    revokedReason: s.revokedReason || null,
    device: s.device || 'Unknown',
    browser: s.browser || 'Unknown',
    os: s.os || 'Unknown',
    ipAddress: s.ipAddress || '—',
  }
}

export function createEmployeeNotification(db, { type, severity = 'warning', employeeId, employeeName, title, message, dedupeKey, now = new Date() }) {
  if (!Array.isArray(db.employeeNotifications)) db.employeeNotifications = []
  if (dedupeKey && db.employeeNotifications.some((n) => n.dedupeKey === dedupeKey)) {
    return null
  }
  const entry = {
    notificationId: nextSequenceId(db.employeeNotifications, 'notificationId', 'ENOT'),
    type,
    severity,
    employeeId,
    employeeName,
    title,
    message,
    dedupeKey: dedupeKey || null,
    read: false,
    createdAt: now.toISOString(),
  }
  db.employeeNotifications.unshift(entry)
  return entry
}

export function recordEmployeeLogin(db, emp, req, { now = new Date(), sessionTtlMs = SESSION_TTL_MS } = {}) {
  const nowIso = now.toISOString()
  const nowMs = now.getTime()
  expireStaleSessions(db, nowMs)

  const uaInfo = parseUserAgent(req?.headers?.['user-agent'] || '')
  const ipAddress = getClientIp(req)

  // Detect suspicious login conditions
  const recentActiveOtherDevice = (db.employeeSessions || []).some((s) => {
    if (s.employeeId !== emp.id || s.status !== 'Active') return false
    const actMs = Date.parse(s.lastActivityAt || s.loginAt || '')
    if (Number.isNaN(actMs) || nowMs - actMs > 30 * 60 * 1000) return false
    const diffUa = uaInfo.userAgent && s.userAgent && uaInfo.userAgent !== s.userAgent
    const diffIp = ipAddress && s.ipAddress && ipAddress !== s.ipAddress
    return Boolean(diffUa || diffIp)
  })

  const rapidLoginsCount = (db.employeeSessions || []).filter((s) => {
    if (s.employeeId !== emp.id) return false
    const loginMs = Date.parse(s.loginAt || '')
    return !Number.isNaN(loginMs) && nowMs - loginMs <= 5 * 60 * 1000
  }).length

  if (recentActiveOtherDevice || rapidLoginsCount >= 3) {
    const reason = recentActiveOtherDevice
      ? `Concurrent login from new device/browser (${uaInfo.browser} on ${uaInfo.os}, IP ${ipAddress})`
      : `Rapid repeated login attempts (${rapidLoginsCount + 1} logins within 5 minutes)`
    createEmployeeNotification(db, {
      type: 'SUSPICIOUS_LOGIN',
      severity: 'danger',
      employeeId: emp.id,
      employeeName: emp.name,
      title: `Suspicious login detected — ${emp.name}`,
      message: reason,
      dedupeKey: `SUSPICIOUS_LOGIN::${emp.id}::${nowIso.slice(0, 16)}`,
      now,
    })
    appendAuditLog(db, {
      action: 'SUSPICIOUS_LOGIN_DETECTED',
      actorId: emp.id,
      actorRole: 'employee',
      actorName: emp.name,
      employeeId: emp.id,
      clientIds: [],
      details: reason,
      status: 'Allowed',
    })
  }

  const session = {
    sessionId: nextSequenceId(db.employeeSessions, 'sessionId', 'SES'),
    employeeId: emp.id,
    employeeName: emp.name,
    username: emp.username,
    loginAt: nowIso,
    lastActivityAt: nowIso,
    lastHeartbeatAt: nowIso,
    lastActivityLabel: 'Signed in',
    logoutAt: null,
    expiresAt: new Date(nowMs + sessionTtlMs).toISOString(),
    status: 'Active',
    revokedBy: null,
    revokedReason: null,
    device: uaInfo.device,
    browser: uaInfo.browser,
    os: uaInfo.os,
    userAgent: uaInfo.userAgent,
    ipAddress,
  }
  db.employeeSessions.unshift(session)

  emp.lastLoginAt = nowIso
  emp.lastSeenAt = nowIso
  emp.lastActivityAt = nowIso
  emp.lastActivityLabel = 'Signed in'
  emp.totalLoginSessions = Number(emp.totalLoginSessions || 0) + 1
  emp.lastDevice = `${uaInfo.device} (${uaInfo.os})`
  emp.lastBrowser = uaInfo.browser

  appendAuditLog(db, {
    action: 'EMPLOYEE_LOGIN',
    actorId: emp.id,
    actorRole: 'employee',
    actorName: emp.name,
    employeeId: emp.id,
    clientIds: [],
    details: `${emp.name} (${emp.id}) signed in from ${uaInfo.browser} on ${uaInfo.os}`,
    status: 'Allowed',
  })

  return session
}

export function recordBlockedEmployeeLoginAttempt(db, emp, req, reason, { now = new Date() } = {}) {
  const uaInfo = parseUserAgent(req?.headers?.['user-agent'] || '')
  const ipAddress = getClientIp(req)
  const nowIso = now.toISOString()

  appendAuditLog(db, {
    action: 'BLOCKED_EMPLOYEE_LOGIN',
    actorId: emp.id,
    actorRole: 'employee',
    actorName: emp.name,
    employeeId: emp.id,
    clientIds: [],
    details: `Blocked login attempt for ${emp.name} (${emp.id}) from ${uaInfo.browser} (${ipAddress}): ${reason}`,
    status: 'Blocked',
  })

  createEmployeeNotification(db, {
    type: 'SUSPICIOUS_LOGIN',
    severity: 'danger',
    employeeId: emp.id,
    employeeName: emp.name,
    title: `Blocked login attempt — ${emp.name}`,
    message: `Attempted login while restricted (${uaInfo.browser} on ${uaInfo.os}, IP ${ipAddress}).`,
    dedupeKey: `SUSPICIOUS_BLOCKED::${emp.id}::${nowIso.slice(0, 16)}`,
    now,
  })
}

export function recordEmployeeActivity(db, employeeId, sessionId, label, { now = new Date(), isHeartbeat = false, active = true } = {}) {
  if (isHeartbeat && !active) return false
  const nowIso = now.toISOString()
  const emp = (db.employees || []).find((e) => e.id === employeeId)
  if (!emp) return false

  const session = sessionId
    ? (db.employeeSessions || []).find((s) => s.sessionId === sessionId && s.employeeId === employeeId && s.status === 'Active')
    : (db.employeeSessions || []).find((s) => s.employeeId === employeeId && s.status === 'Active')

  if (session) {
    session.lastActivityAt = nowIso
    if (isHeartbeat) session.lastHeartbeatAt = nowIso
    if (label && (!isHeartbeat || !session.lastActivityLabel)) {
      session.lastActivityLabel = label
    }
  }

  emp.lastSeenAt = nowIso
  emp.lastActivityAt = nowIso
  if (label && (!isHeartbeat || emp.lastActivityLabel === '—')) {
    emp.lastActivityLabel = label
  }
  return true
}

export function recordEmployeeLogout(db, employeeId, sessionId, { now = new Date() } = {}) {
  const nowIso = now.toISOString()
  const emp = (db.employees || []).find((e) => e.id === employeeId)
  if (!emp) return false

  let closedCount = 0
  for (const s of db.employeeSessions || []) {
    if (s.employeeId !== employeeId || s.status !== 'Active') continue
    if (sessionId && s.sessionId !== sessionId) continue
    s.status = 'LoggedOut'
    s.logoutAt = nowIso
    s.lastActivityLabel = 'Logged out'
    closedCount += 1
  }

  emp.lastLogoutAt = nowIso
  emp.lastSeenAt = nowIso
  emp.lastActivityLabel = 'Logged out'

  appendAuditLog(db, {
    action: 'EMPLOYEE_LOGOUT',
    actorId: emp.id,
    actorRole: 'employee',
    actorName: emp.name,
    employeeId: emp.id,
    clientIds: [],
    details: `${emp.name} (${emp.id}) logged out (${closedCount} session closed)`,
    status: 'Allowed',
  })
  return true
}

export function revokeEmployeeSessions(db, employeeId, adminUser, reason = 'Account deactivated by Admin', { now = new Date() } = {}) {
  const nowIso = now.toISOString()
  let revokedCount = 0
  for (const s of db.employeeSessions || []) {
    if (s.employeeId === employeeId && s.status === 'Active') {
      s.status = 'Revoked'
      s.logoutAt = nowIso
      s.revokedBy = adminUser?.userId || 'ADMIN'
      s.revokedReason = reason
      revokedCount += 1
    }
  }
  const emp = (db.employees || []).find((e) => e.id === employeeId)
  if (emp && revokedCount > 0) {
    emp.lastLogoutAt = nowIso
    emp.lastSeenAt = nowIso
    emp.lastActivityLabel = 'Session revoked by Admin'
  }
  return revokedCount
}

export function evaluateEmployeeAlerts(db, { now = new Date() } = {}) {
  const nowMs = now.getTime()
  const todayIso = now.toISOString().slice(0, 10)
  const DAY_MS = 24 * 60 * 60 * 1000

  for (const emp of db.employees || []) {
    if (emp.status !== 'Active') continue

    const loginRefMs = Date.parse(emp.lastLoginAt || emp.createdAt || '2026-11-01T09:00:00.000Z')
    if (!Number.isNaN(loginRefMs) && nowMs - loginRefMs >= 2 * DAY_MS) {
      const daysSinceLogin = Math.floor((nowMs - loginRefMs) / DAY_MS)
      createEmployeeNotification(db, {
        type: 'NO_LOGIN_2_DAYS',
        severity: 'warning',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `${emp.name} has not logged in for ${daysSinceLogin} days`,
        message: emp.lastLoginAt
          ? `Last login was ${new Date(emp.lastLoginAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.`
          : 'No login recorded in the last 2+ days.',
        dedupeKey: `NO_LOGIN_2_DAYS::${emp.id}::${todayIso}`,
        now,
      })
    }

    const activityRefMs = Date.parse(emp.lastActivityAt || emp.lastSeenAt || emp.lastLoginAt || emp.createdAt || '2026-11-01T09:00:00.000Z')
    if (!Number.isNaN(activityRefMs) && nowMs - activityRefMs >= 7 * DAY_MS) {
      const daysInactive = Math.floor((nowMs - activityRefMs) / DAY_MS)
      createEmployeeNotification(db, {
        type: 'INACTIVE_7_DAYS',
        severity: 'danger',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `${emp.name} inactive for ${daysInactive} days`,
        message: `No recorded system activity or collection activity in the past ${daysInactive} days.`,
        dedupeKey: `INACTIVE_7_DAYS::${emp.id}::${todayIso}`,
        now,
      })
    }
  }
}

export function buildEmployeeMonitoringReport(db, { now = new Date(), onlineWindowMs = ONLINE_WINDOW_MS } = {}) {
  const nowMs = now.getTime()
  const todayStr = now.toISOString().slice(0, 10)
  const DAY_MS = 24 * 60 * 60 * 1000

  expireStaleSessions(db, nowMs)
  evaluateEmployeeAlerts(db, { now })

  const perfReport = getEmployeePerformanceReport(db, { todayStr })
  const perfById = new Map(perfReport.employees.map((p) => [p.employeeId, p]))
  const verifiedPayments = getVerifiedPayments(db)

  const employees = (db.employees || []).map((emp) => {
    const perf = perfById.get(emp.id) || {
      assignedCustomers: 0,
      totalCollections: 0,
      todayCollection: 0,
      monthlyCollection: 0,
      pendingCustomerCount: 0,
      pendingAmount: 0,
      successfulPaymentCount: 0,
      collectionHistory: [],
      activityHistory: [],
    }
    const onlineState = isEmployeeOnline(db, emp.id, { nowMs, onlineWindowMs })
    const blockState = isEmployeeLoginBlocked(emp, nowMs)
    const isTemporarilyBlocked = Boolean(emp.loginBlockedUntil && Date.parse(emp.loginBlockedUntil) > nowMs)

    const empSessions = (db.employeeSessions || [])
      .filter((s) => s.employeeId === emp.id)
      .map(sanitizeSession)

    const empVerifiedToday = verifiedPayments.filter(
      (p) => p.collectedByEmployeeId === emp.id && p.isoDate === todayStr
    )
    const empVerifiedMonth = verifiedPayments.filter(
      (p) => p.collectedByEmployeeId === emp.id && String(p.isoDate || '').startsWith(perfReport.monthPrefix)
    )
    const assignedIds = getAssignedClientIds(db, emp.id)
    const assignedClients = (db.clients || []).filter((c) => assignedIds.has(c.crf))
    const customersHandledSet = new Set([
      ...assignedClients.map((c) => c.crf),
      ...verifiedPayments.filter((p) => p.collectedByEmployeeId === emp.id).map((p) => p.crf),
    ])
    const openComplaintsCount = (db.complaints || []).filter(
      (c) => assignedIds.has(c.crf) && c.status !== 'Resolved'
    ).length

    const loginRefMs = Date.parse(emp.lastLoginAt || emp.createdAt || '2026-11-01T09:00:00.000Z')
    const notLoggedInRecently = !emp.lastLoginAt || (!Number.isNaN(loginRefMs) && nowMs - loginRefMs >= 2 * DAY_MS)

    const displayAccountStatus = isTemporarilyBlocked
      ? 'Blocked'
      : emp.status === 'Active'
        ? 'Active'
        : emp.status

    return {
      id: emp.id,
      username: emp.username,
      name: emp.name,
      zone: emp.zone,
      mobile: emp.mobile,
      status: emp.status,
      displayAccountStatus,
      isAccountActive: emp.status === 'Active' && !isTemporarilyBlocked,
      isTemporarilyBlocked,
      loginBlockedUntil: isTemporarilyBlocked ? emp.loginBlockedUntil : null,
      blockedReason: isTemporarilyBlocked ? emp.blockedReason || '' : '',
      online: onlineState.online,
      onlineStatus: onlineState.online ? 'Online' : 'Offline',
      lastSeenAt: onlineState.lastSeenAt,
      lastLoginAt: emp.lastLoginAt || null,
      lastLogoutAt: emp.lastLogoutAt || null,
      lastActivityAt: emp.lastActivityAt || null,
      lastActivityLabel: emp.lastActivityLabel || '—',
      totalLoginSessions: Number(emp.totalLoginSessions || empSessions.length || 0),
      lastDevice: emp.lastDevice || empSessions[0]?.device || '—',
      lastBrowser: emp.lastBrowser || empSessions[0]?.browser || '—',
      notLoggedInRecently,
      assignedCustomers: perf.assignedCustomers,
      customersHandled: customersHandledSet.size,
      todayCollection: perf.todayCollection,
      todayCustomerCollectionsCount: new Set(empVerifiedToday.map((p) => p.crf)).size,
      monthlyCollection: perf.monthlyCollection,
      monthlyPaymentsCount: empVerifiedMonth.length,
      totalCollections: perf.totalCollections,
      successfulPaymentCount: perf.successfulPaymentCount,
      pendingCustomerCount: perf.pendingCustomerCount,
      pendingAmount: perf.pendingAmount,
      openComplaintsCount,
      recentSessions: empSessions.slice(0, 15),
      collectionHistory: perf.collectionHistory,
      activityHistory: perf.activityHistory,
    }
  })

  const activeCount = employees.filter((e) => e.status === 'Active').length
  const inactiveCount = employees.length - activeCount
  const onlineCount = employees.filter((e) => e.online).length
  const notLoggedInRecentCount = employees.filter((e) => e.notLoggedInRecently).length
  const unreadNotifications = (db.employeeNotifications || []).filter((n) => !n.read).length

  return {
    generatedAt: now.toISOString(),
    summary: {
      totalEmployees: employees.length,
      activeEmployees: activeCount,
      inactiveEmployees: inactiveCount,
      onlineEmployees: onlineCount,
      offlineEmployees: employees.length - onlineCount,
      notLoggedInRecently: notLoggedInRecentCount,
      unreadNotifications,
    },
    employees,
    sessions: (db.employeeSessions || []).slice(0, 50).map(sanitizeSession),
    notifications: (db.employeeNotifications || []).slice(0, 50),
  }
}
