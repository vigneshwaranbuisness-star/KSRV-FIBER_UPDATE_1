import { getTodayIso } from './runtimeDb.js'
import { getAssignedClientIds, sanitizeClientFields } from './accessControl.js'

function shiftDays(isoDate, deltaDays) {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + deltaDays)
  return d.toISOString().slice(0, 10)
}

export function getVerifiedPayments(db) {
  return (db.payments || []).filter((p) => p.verificationStatus === 'Verified')
}

export function getDailyCollectionReport(db, { date, from, to, mode = 'daily', employeeId = '', method = '', todayStr = getTodayIso() } = {}) {
  const anchorDate = date || todayStr
  let rangeStart = from || anchorDate
  let rangeEnd = to || anchorDate

  if (!from && !to) {
    if (mode === 'weekly') {
      rangeStart = shiftDays(anchorDate, -6)
      rangeEnd = anchorDate
    } else if (mode === 'monthly') {
      rangeStart = `${anchorDate.slice(0, 7)}-01`
      rangeEnd = `${anchorDate.slice(0, 7)}-31`
    } else {
      rangeStart = anchorDate
      rangeEnd = anchorDate
    }
  }

  const verifiedAll = getVerifiedPayments(db)
  const empById = new Map(db.employees.map((e) => [e.id, e]))

  const matchesFilters = (p) => {
    const iso = p.isoDate || ''
    if (iso < rangeStart || iso > rangeEnd) return false
    if (employeeId && p.collectedByEmployeeId !== employeeId) return false
    if (method) {
      if (method === 'Other') {
        if (p.method === 'Cash' || p.method === 'UPI') return false
      } else if (p.method !== method) {
        return false
      }
    }
    return true
  }

  const filteredVerified = verifiedAll.filter(matchesFilters).map((p) => ({
    ...p,
    employeeName: empById.get(p.collectedByEmployeeId)?.name || 'Admin / Direct',
  }))

  // Today's verified totals (strictly todayStr or selected anchorDate)
  const todayVerified = verifiedAll.filter((p) => {
    if ((p.isoDate || '') !== anchorDate) return false
    if (employeeId && p.collectedByEmployeeId !== employeeId) return false
    return true
  })

  const sumByMethod = (rows) => {
    let total = 0
    let cash = 0
    let upi = 0
    let other = 0
    for (const r of rows) {
      const amt = Number(r.paid || 0)
      total += amt
      if (r.method === 'Cash') cash += amt
      else if (r.method === 'UPI') upi += amt
      else other += amt
    }
    return { total, cash, upi, other }
  }

  const todayTotals = sumByMethod(todayVerified)
  const periodTotals = sumByMethod(filteredVerified)
  const paidCustomerCrfs = new Set(filteredVerified.map((p) => p.crf))

  // Pending customers (clients with due > 0) & unverified pending submissions (exclude archived)
  const pendingClients = db.clients
    .filter((c) => {
      if (c?.status === 'Archived') return false
      if (Number(c.due || 0) <= 0) return false
      if (employeeId && !getAssignedClientIds(db, employeeId).has(c.crf)) return false
      return true
    })
    .map((c) => sanitizeClientFields(c))
  const totalPendingAmount = pendingClients.reduce((s, c) => s + Number(c.due || 0), 0)
  const unverifiedQueueCount = (db.payments || []).filter((p) => p.verificationStatus === 'Pending').length

  const employeeWise = db.employees.map((e) => {
    const empPayments = filteredVerified.filter((p) => p.collectedByEmployeeId === e.id)
    const totals = sumByMethod(empPayments)
    return {
      employeeId: e.id,
      employeeName: e.name,
      zone: e.zone,
      paymentCount: empPayments.length,
      customersPaid: new Set(empPayments.map((p) => p.crf)).size,
      ...totals,
    }
  })

  // Trend chart series across dates in range (or last 7 days when daily mode)
  const trendMap = new Map()
  if (mode === 'daily' && !from && !to) {
    for (let i = 6; i >= 0; i -= 1) {
      const d = shiftDays(anchorDate, -i)
      trendMap.set(d, { label: d.slice(5), isoDate: d, total: 0 })
    }
    for (const p of verifiedAll) {
      if (employeeId && p.collectedByEmployeeId !== employeeId) continue
      if (trendMap.has(p.isoDate)) {
        trendMap.get(p.isoDate).total += Number(p.paid || 0)
      }
    }
  } else {
    for (const p of filteredVerified) {
      const key = p.isoDate || 'Unknown'
      if (!trendMap.has(key)) trendMap.set(key, { label: key.slice(5), isoDate: key, total: 0 })
      trendMap.get(key).total += Number(p.paid || 0)
    }
  }
  const trend = [...trendMap.values()].sort((a, b) => a.isoDate.localeCompare(b.isoDate))

  return {
    mode,
    anchorDate,
    rangeStart,
    rangeEnd,
    summary: {
      todayTotal: todayTotals.total,
      todayCash: todayTotals.cash,
      todayUpi: todayTotals.upi,
      todayOther: todayTotals.other,
      periodTotal: periodTotals.total,
      periodCash: periodTotals.cash,
      periodUpi: periodTotals.upi,
      periodOther: periodTotals.other,
      customersPaid: paidCustomerCrfs.size,
      totalTransactions: filteredVerified.length,
      totalPendingPayments: pendingClients.length,
      totalPendingAmount,
      unverifiedQueueCount,
    },
    employeeWise,
    trend,
    transactions: filteredVerified,
    pendingClients,
  }
}

export function getEmployeePerformanceReport(db, { from, to, employeeId = '', todayStr = getTodayIso() } = {}) {
  const monthPrefix = (to || todayStr).slice(0, 7)
  const verified = getVerifiedPayments(db)

  const targetEmployees = employeeId
    ? db.employees.filter((e) => e.id === employeeId)
    : db.employees

  const rows = targetEmployees.map((emp) => {
    const assignedIds = getAssignedClientIds(db, emp.id)
    const assignedClients = db.clients.filter((c) => assignedIds.has(c.crf) && c?.status !== 'Archived')
    const empVerifiedAll = verified.filter((p) => p.collectedByEmployeeId === emp.id)
    const empVerifiedRange = empVerifiedAll.filter((p) => {
      if (from && p.isoDate < from) return false
      if (to && p.isoDate > to) return false
      return true
    })

    const totalCollections = empVerifiedRange.reduce((s, p) => s + Number(p.paid || 0), 0)
    const todayCollection = empVerifiedAll
      .filter((p) => p.isoDate === todayStr)
      .reduce((s, p) => s + Number(p.paid || 0), 0)
    const monthlyCollection = empVerifiedAll
      .filter((p) => String(p.isoDate || '').startsWith(monthPrefix))
      .reduce((s, p) => s + Number(p.paid || 0), 0)
    const pendingCustomerCount = assignedClients.filter((c) => Number(c.due || 0) > 0).length
    const pendingAmount = assignedClients.reduce((s, c) => s + Number(c.due || 0), 0)

    const activityHistory = (db.auditLogs || [])
      .filter((a) => a.employeeId === emp.id || a.actorId === emp.id)
      .slice(0, 15)

    return {
      employeeId: emp.id,
      employeeName: emp.name,
      zone: emp.zone,
      status: emp.status,
      assignedCustomers: assignedClients.length,
      totalCollections,
      todayCollection,
      monthlyCollection,
      pendingCustomerCount,
      pendingAmount,
      successfulPaymentCount: empVerifiedRange.length,
      collectionHistory: empVerifiedRange,
      activityHistory,
    }
  })

  return {
    todayStr,
    monthPrefix,
    from: from || '',
    to: to || '',
    employees: rows,
  }
}

function isActiveExpenseRecord(expense) {
  return expense?.status !== 'Voided'
}

export function getProfitLossReport(db, { month = getTodayIso().slice(0, 7) } = {}) {
  const verified = getVerifiedPayments(db)
  const activeExpenses = (db.expenses || []).filter(isActiveExpenseRecord)

  const totalVerifiedRevenue = verified.reduce((s, p) => s + Number(p.paid || 0), 0)
  const totalBilledRevenue = (db.payments || [])
    .filter((p) => p.verificationStatus !== 'Rejected')
    .reduce((s, p) => s + Number(p.billedAmount ?? (Number(p.paid || 0) + Number(p.bal || 0))), 0)
  const totalExpenses = activeExpenses.reduce((s, e) => s + Number(e.amount || 0), 0)
  const netOperatingBalance = totalVerifiedRevenue - totalExpenses

  const monthlyVerified = verified.filter((p) => String(p.isoDate || '').startsWith(month))
  const monthlyVerifiedRevenue = monthlyVerified.reduce((s, p) => s + Number(p.paid || 0), 0)
  const monthlyBilledRevenue = (db.payments || [])
    .filter((p) => p.verificationStatus !== 'Rejected' && String(p.isoDate || '').startsWith(month))
    .reduce((s, p) => s + Number(p.billedAmount ?? (Number(p.paid || 0) + Number(p.bal || 0))), 0)
  const monthlyExpensesList = activeExpenses.filter((e) => String(e.date || '').startsWith(month))
  const monthlyExpenses = monthlyExpensesList.reduce((s, e) => s + Number(e.amount || 0), 0)
  const monthlyNetOperatingBalance = monthlyVerifiedRevenue - monthlyExpenses

  const byCategoryMap = new Map()
  for (const e of activeExpenses) {
    byCategoryMap.set(e.category, (byCategoryMap.get(e.category) || 0) + Number(e.amount || 0))
  }
  const categoryBreakdown = [...byCategoryMap.entries()].map(([category, amount]) => ({ category, amount }))

  return {
    month,
    summary: {
      totalVerifiedRevenue,
      totalBilledRevenue,
      totalExpenses,
      netOperatingBalance,
      monthlyVerifiedRevenue,
      monthlyBilledRevenue,
      monthlyExpenses,
      monthlyNetOperatingBalance,
    },
    categoryBreakdown,
  }
}
