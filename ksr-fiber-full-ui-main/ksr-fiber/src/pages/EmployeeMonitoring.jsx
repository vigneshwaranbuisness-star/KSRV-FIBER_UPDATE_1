import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCheck,
  History,
  Lock,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { Field, Head, Section, Stats, Status, Table, inr, mono } from '../components/kit.jsx'
import { Badge, Modal } from '../components/ui.jsx'

function formatTs(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return iso
  }
}

function OnlineIndicator({ online, lastSeenAt }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span
        className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
          online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-400'}`} />
        {online ? 'Online' : 'Offline'}
      </span>
      <span className="text-[11px] text-ink2">Last seen: {formatTs(lastSeenAt)}</span>
    </div>
  )
}

export default function EmployeeMonitoring() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialEmpParam = searchParams.get('employeeId') || ''

  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const [search, setSearch] = useState('')
  const [filterMode, setFilterMode] = useState('all')

  const [historyTarget, setHistoryTarget] = useState(null)
  const [historyData, setHistoryData] = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)

  const [controlModal, setControlModal] = useState(null) // { emp, action: 'deactivate' | 'block' | 'activate' | 'restore' }
  const [controlReason, setControlReason] = useState('')
  const [blockHours, setBlockHours] = useState('24')
  const [controlBusy, setControlBusy] = useState(false)

  const loadMonitoring = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    else setRefreshing(true)
    try {
      const data = await apiFetch('/api/admin/employee-monitoring')
      setReport(data)
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadMonitoring(false)
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') loadMonitoring(true)
    }, 15000)
    const onFocus = () => {
      if (document.visibilityState !== 'hidden') loadMonitoring(true)
    }
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [loadMonitoring])

  const openHistory = useCallback(async (emp) => {
    setHistoryTarget(emp)
    setHistoryLoading(true)
    setHistoryData(null)
    try {
      const res = await apiFetch(`/api/admin/employee-monitoring/${encodeURIComponent(emp.id)}`)
      setHistoryData(res)
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
      setHistoryTarget(null)
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!initialEmpParam || !report?.employees?.length) return
    const match = report.employees.find((e) => e.id === initialEmpParam)
    if (match) {
      openHistory(match)
      setSearchParams({})
    }
  }, [initialEmpParam, report?.employees, openHistory, setSearchParams])

  const openControl = (emp, action) => {
    setControlModal({ emp, action })
    setControlReason('')
    setBlockHours('24')
  }

  const handleControlSubmit = async (e) => {
    e.preventDefault()
    if (!controlModal) return
    const { emp, action } = controlModal
    setControlBusy(true)
    setFeedback(null)
    try {
      const res = await apiFetch(`/api/admin/employees/${encodeURIComponent(emp.id)}/status`, {
        method: 'POST',
        body: {
          action,
          reason: controlReason,
          blockHours: action === 'block' ? Number(blockHours) : undefined,
        },
      })
      if (res.report) setReport(res.report)
      else await loadMonitoring(true)
      setControlModal(null)
      const actionLabels = {
        activate: `Activated employee account for ${emp.name}.`,
        restore: `Restored employee access for ${emp.name}.`,
        deactivate: `Deactivated ${emp.name}. Revoked ${res.revokedSessions || 0} active session(s) immediately.`,
        block: `Temporarily blocked login for ${emp.name} (${blockHours}h). Revoked ${res.revokedSessions || 0} active session(s).`,
      }
      setFeedback({ type: 'success', text: actionLabels[action] })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setControlBusy(false)
    }
  }

  const handleMarkRead = async (notificationId) => {
    try {
      await apiFetch(`/api/admin/employee-notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'POST',
      })
      await loadMonitoring(true)
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    }
  }

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/admin/employee-notifications/read-all', { method: 'POST' })
      await loadMonitoring(true)
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    }
  }

  const summary = report?.summary || {
    totalEmployees: 0,
    activeEmployees: 0,
    inactiveEmployees: 0,
    onlineEmployees: 0,
    offlineEmployees: 0,
    notLoggedInRecently: 0,
    unreadNotifications: 0,
  }
  const employees = report?.employees || []
  const notifications = report?.notifications || []
  const sessions = report?.sessions || []

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase()
    return employees.filter((e) => {
      if (filterMode === 'online' && !e.online) return false
      if (filterMode === 'offline' && e.online) return false
      if (filterMode === 'active' && e.status !== 'Active') return false
      if (filterMode === 'inactive' && e.status === 'Active') return false
      if (filterMode === 'blocked' && !e.isTemporarilyBlocked) return false
      if (filterMode === 'stale' && !e.notLoggedInRecently) return false
      if (!q) return true
      return [e.id, e.name, e.username, e.zone, e.mobile, e.lastDevice, e.lastBrowser].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    })
  }, [employees, search, filterMode])

  return (
    <>
      <Head
        title="Employee Activity Monitoring"
        sub="Real-time online status, login history, work performance, security alerts, and account controls"
      >
        <Link to="/owner/employees" className="btn-outline">
          <ArrowLeft className="h-4 w-4" />Employees
        </Link>
        <Link to="/owner/employees/performance" className="btn-outline">
          <Activity className="h-4 w-4" />Performance Reports
        </Link>
        <button type="button" className="btn-primary" onClick={() => loadMonitoring(true)} disabled={refreshing}>
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing...' : 'Refresh Live Status'}
        </button>
      </Head>

      <Stats
        items={[
          {
            label: 'Total Employees',
            value: summary.totalEmployees,
            sub: `${summary.activeEmployees} active • ${summary.inactiveEmployees} inactive`,
          },
          {
            label: 'Active / Inactive Accounts',
            value: `${summary.activeEmployees} / ${summary.inactiveEmployees}`,
            sub: 'Account permission state',
          },
          {
            label: 'Currently Online',
            value: summary.onlineEmployees,
            sub: `${summary.offlineEmployees} currently offline`,
          },
          {
            label: 'Not Logged In Recently',
            value: summary.notLoggedInRecently,
            sub: `${summary.unreadNotifications} unread admin alert(s)`,
          },
        ]}
      />

      {feedback && (
        <div
          role="alert"
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-danger/30 bg-danger-bg text-danger-fg'
              : 'border-success/30 bg-success-bg text-success-fg'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => setFeedback(null)}>
            Dismiss
          </button>
        </div>
      )}

      <Section title={`Automatic Admin Notifications & Security Alerts (${summary.unreadNotifications} Unread)`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs text-ink2">
            <Bell className="h-4 w-4 text-accent" />
            Monitors 2-day login gaps, 7-day inactivity, account deactivations, and suspicious login attempts.
          </span>
          {summary.unreadNotifications > 0 && (
            <button type="button" className="btn-outline px-3 py-1.5 text-xs" onClick={handleMarkAllRead}>
              <CheckCheck className="h-3.5 w-3.5" />Mark All Read
            </button>
          )}
        </div>
        {notifications.length === 0 ? (
          <p className="text-sm text-ink2">No employee alerts triggered yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {notifications.slice(0, 8).map((n) => (
              <div
                key={n.notificationId}
                className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
                  n.read ? 'border-line bg-canvas/50 opacity-80' : 'border-warning/40 bg-warning-bg/30'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {n.severity === 'danger' ? (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-fg" />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{n.title}</span>
                      <Badge tone={n.severity === 'danger' ? 'danger' : 'warning'}>{n.type.replaceAll('_', ' ')}</Badge>
                      {!n.read && <Badge tone="success">New</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-ink2">{n.message}</p>
                    <p className="mt-0.5 text-[11px] text-muted">{formatTs(n.createdAt)}</p>
                  </div>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    className="btn-outline px-2.5 py-1 text-xs"
                    onClick={() => handleMarkRead(n.notificationId)}
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="Real-Time Employee Status, Performance & Account Controls">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex min-w-[240px] flex-1 items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
            <input
              type="search"
              className="input pl-10 pr-3.5"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee ID, name, zone, mobile, device, browser..."
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'online', label: `Online (${summary.onlineEmployees})` },
              { id: 'offline', label: `Offline (${summary.offlineEmployees})` },
              { id: 'active', label: `Active (${summary.activeEmployees})` },
              { id: 'inactive', label: `Inactive (${summary.inactiveEmployees})` },
              { id: 'blocked', label: 'Blocked' },
              { id: 'stale', label: 'No Login 2+ Days' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={filterMode === f.id ? 'btn-primary px-3 py-1.5 text-xs' : 'btn-outline px-3 py-1.5 text-xs'}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading && !report ? (
          <p className="text-sm text-ink2">Loading employee activity monitoring data...</p>
        ) : filteredEmployees.length === 0 ? (
          <p className="text-sm text-ink2">No employees match the selected filter.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[1060px] text-left text-sm">
              <thead className="bg-canvas text-xs text-ink2">
                <tr>
                  <th className="px-4 py-3 font-semibold">Employee</th>
                  <th className="px-4 py-3 font-semibold">Online Status</th>
                  <th className="px-4 py-3 font-semibold">Account</th>
                  <th className="px-4 py-3 font-semibold">Login &amp; Device Info</th>
                  <th className="px-4 py-3 font-semibold">Daily &amp; Monthly Perf</th>
                  <th className="px-4 py-3 font-semibold">Total &amp; Pending Tasks</th>
                  <th className="px-4 py-3 font-semibold">Account Controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((e) => (
                  <tr key={e.id} className="border-t border-line align-top">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink">{e.name}</div>
                      <div className={`text-xs text-ink2 ${mono}`}>{e.id} • {e.username}</div>
                      <div className="text-xs text-ink2">{e.zone} • {e.mobile}</div>
                    </td>
                    <td className="px-4 py-3">
                      <OnlineIndicator online={e.online} lastSeenAt={e.lastSeenAt} />
                    </td>
                    <td className="px-4 py-3">
                      <Status v={e.displayAccountStatus} />
                      {e.isTemporarilyBlocked && (
                        <div className="mt-1 text-[11px] text-danger-fg">
                          Until {formatTs(e.loginBlockedUntil)}
                        </div>
                      )}
                      {e.notLoggedInRecently && e.status === 'Active' && (
                        <div className="mt-1 text-[11px] font-medium text-warning-fg">
                          No recent login (2+ days)
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div><span className="text-ink2">Last Login:</span> {formatTs(e.lastLoginAt)}</div>
                      <div><span className="text-ink2">Last Logout:</span> {formatTs(e.lastLogoutAt)}</div>
                      <div><span className="text-ink2">Sessions:</span> <strong>{e.totalLoginSessions}</strong></div>
                      <div><span className="text-ink2">Last Activity:</span> {e.lastActivityLabel}</div>
                      <div className="text-[11px] text-ink2">{e.lastDevice} • {e.lastBrowser}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div>
                        <span className="text-ink2">Today:</span>{' '}
                        <strong className="tabular-nums text-ink">{inr(e.todayCollection)}</strong>{' '}
                        <span className="text-ink2">({e.todayCustomerCollectionsCount} cust)</span>
                      </div>
                      <div className="mt-0.5">
                        <span className="text-ink2">Monthly:</span>{' '}
                        <strong className="tabular-nums text-ink">{inr(e.monthlyCollection)}</strong>{' '}
                        <span className="text-ink2">({e.monthlyPaymentsCount} txns)</span>
                      </div>
                      <div className="mt-0.5 text-ink2">
                        Handled: <strong className="text-ink">{e.customersHandled}</strong> ({e.assignedCustomers} assigned)
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div>
                        <span className="text-ink2">Total Collected:</span>{' '}
                        <strong className="tabular-nums text-ink">{inr(e.totalCollections)}</strong>
                      </div>
                      <div className="mt-0.5">
                        <span className="text-ink2">Payments Received:</span>{' '}
                        <strong className="text-ink">{e.successfulPaymentCount}</strong>
                      </div>
                      <div className="mt-0.5">
                        <span className="text-ink2">Pending Tasks:</span>{' '}
                        <strong className="text-warning-fg">{e.pendingCustomerCount} dues ({inr(e.pendingAmount)})</strong>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="btn-outline px-2.5 py-1 text-xs"
                          onClick={() => openHistory(e)}
                        >
                          <History className="h-3.5 w-3.5" />History
                        </button>
                        {e.status === 'Active' ? (
                          <button
                            type="button"
                            className="btn-outline px-2.5 py-1 text-xs text-danger"
                            onClick={() => openControl(e, 'deactivate')}
                          >
                            <Power className="h-3.5 w-3.5" />Deactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-primary px-2.5 py-1 text-xs"
                            onClick={() => openControl(e, 'activate')}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />Activate
                          </button>
                        )}
                        {e.isTemporarilyBlocked || e.status !== 'Active' ? (
                          <button
                            type="button"
                            className="btn-outline px-2.5 py-1 text-xs"
                            onClick={() => openControl(e, 'restore')}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />Restore Access
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-outline px-2.5 py-1 text-xs"
                            onClick={() => openControl(e, 'block')}
                          >
                            <Lock className="h-3.5 w-3.5" />Block Login
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title={`Recent Employee Login Sessions (${sessions.length})`}>
        {sessions.length === 0 ? (
          <p className="text-sm text-ink2">No employee login sessions recorded yet. Sessions appear as soon as employees sign in.</p>
        ) : (
          <Table
            rows={sessions.slice(0, 20)}
            cols={[
              { label: 'Session ID', r: (r) => <span className={mono}>{r.sessionId}</span> },
              {
                label: 'Employee',
                r: (r) => (
                  <>
                    <div className="font-medium">{r.employeeName}</div>
                    <div className={`text-xs text-ink2 ${mono}`}>{r.employeeId}</div>
                  </>
                ),
              },
              { label: 'Status', r: (r) => <Status v={r.status} /> },
              { label: 'Login Time', r: (r) => <span className="text-xs">{formatTs(r.loginAt)}</span> },
              { label: 'Logout / End', r: (r) => <span className="text-xs">{formatTs(r.logoutAt)}</span> },
              { label: 'Last Activity', r: (r) => <><div className="text-xs">{r.lastActivityLabel}</div><div className="text-[11px] text-ink2">{formatTs(r.lastActivityAt)}</div></> },
              { label: 'Device & Browser', r: (r) => <><div className="text-xs">{r.device} ({r.os})</div><div className="text-[11px] text-ink2">{r.browser} • {r.ipAddress}</div></> },
            ]}
          />
        )}
      </Section>

      {historyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy/50 p-4"
          onClick={() => setHistoryTarget(null)}
        >
          <div
            className="card max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="font-headline text-lg font-semibold">{historyTarget.name} — Activity &amp; Session History</h3>
                  <Status v={historyTarget.displayAccountStatus} />
                </div>
                <p className="mt-0.5 text-xs text-ink2">
                  {historyTarget.id} • {historyTarget.username} • Zone: {historyTarget.zone} • Last Seen: {formatTs(historyTarget.lastSeenAt)}
                </p>
              </div>
              <div className="flex gap-2">
                <Link
                  to={`/owner/employees/assign-clients?employeeId=${encodeURIComponent(historyTarget.id)}`}
                  className="btn-outline px-3 py-1.5 text-xs"
                >
                  <UserCheck className="h-3.5 w-3.5" />Manage Clients
                </Link>
                <button type="button" className="btn-outline px-3 py-1.5 text-xs" onClick={() => setHistoryTarget(null)}>
                  Close
                </button>
              </div>
            </div>

            {historyLoading || !historyData ? (
              <p className="py-6 text-sm text-ink2">Loading employee history...</p>
            ) : (
              <div className="flex flex-col gap-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded border border-line bg-canvas p-3">
                    <div className="text-[11px] text-ink2">Daily Collections</div>
                    <div className="mt-1 font-headline text-base font-semibold">{inr(historyData.employee.todayCollection)}</div>
                  </div>
                  <div className="rounded border border-line bg-canvas p-3">
                    <div className="text-[11px] text-ink2">Monthly Perf</div>
                    <div className="mt-1 font-headline text-base font-semibold">{inr(historyData.employee.monthlyCollection)}</div>
                  </div>
                  <div className="rounded border border-line bg-canvas p-3">
                    <div className="text-[11px] text-ink2">Total Collected</div>
                    <div className="mt-1 font-headline text-base font-semibold">{inr(historyData.employee.totalCollections)}</div>
                  </div>
                  <div className="rounded border border-line bg-canvas p-3">
                    <div className="text-[11px] text-ink2">Payments Received</div>
                    <div className="mt-1 font-headline text-base font-semibold">{historyData.employee.successfulPaymentCount}</div>
                  </div>
                  <div className="rounded border border-line bg-canvas p-3">
                    <div className="text-[11px] text-ink2">Customers Handled</div>
                    <div className="mt-1 font-headline text-base font-semibold">{historyData.employee.customersHandled}</div>
                  </div>
                  <div className="rounded border border-line bg-canvas p-3">
                    <div className="text-[11px] text-ink2">Pending Tasks</div>
                    <div className="mt-1 font-headline text-base font-semibold text-warning-fg">
                      {historyData.employee.pendingCustomerCount} ({inr(historyData.employee.pendingAmount)})
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 font-headline text-sm font-semibold">Login Sessions ({historyData.sessions.length})</h4>
                  {historyData.sessions.length === 0 ? (
                    <p className="text-xs text-ink2">No login sessions recorded for this employee yet.</p>
                  ) : (
                    <Table
                      rows={historyData.sessions}
                      cols={[
                        { label: 'Session', r: (r) => <span className={mono}>{r.sessionId}</span> },
                        { label: 'Status', r: (r) => <Status v={r.status} /> },
                        { label: 'Login', r: (r) => <span className="text-xs">{formatTs(r.loginAt)}</span> },
                        { label: 'Logout / Revoked', r: (r) => <span className="text-xs">{formatTs(r.logoutAt)}</span> },
                        { label: 'Last Activity', r: (r) => <span className="text-xs">{r.lastActivityLabel}</span> },
                        { label: 'Device & Browser', r: (r) => <span className="text-xs">{r.device} ({r.os}) • {r.browser}</span> },
                      ]}
                    />
                  )}
                </div>

                <div>
                  <h4 className="mb-2 font-headline text-sm font-semibold">Audit &amp; Activity Trail ({historyData.employee.activityHistory.length})</h4>
                  {historyData.employee.activityHistory.length === 0 ? (
                    <p className="text-xs text-ink2">No audit trail entries yet.</p>
                  ) : (
                    <Table
                      rows={historyData.employee.activityHistory}
                      cols={[
                        { label: 'Action', r: (r) => <span className={`text-xs font-semibold ${mono}`}>{r.action}</span> },
                        { label: 'Details', k: 'details' },
                        { label: 'Result', r: (r) => <Status v={r.status} /> },
                        { label: 'Time', r: (r) => <span className="text-xs">{formatTs(r.timestamp)}</span> },
                      ]}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {controlModal && (
        <Modal
          title={
            controlModal.action === 'deactivate'
              ? `Deactivate Employee — ${controlModal.emp.name}`
              : controlModal.action === 'block'
                ? `Temporarily Block Login — ${controlModal.emp.name}`
                : controlModal.action === 'restore'
                  ? `Restore Employee Access — ${controlModal.emp.name}`
                  : `Activate Employee — ${controlModal.emp.name}`
          }
          onClose={() => setControlModal(null)}
        >
          <form onSubmit={handleControlSubmit} className="flex flex-col gap-3">
            <p className="text-xs text-ink2">
              {controlModal.action === 'deactivate'
                ? 'Deactivating immediately revokes all active employee sessions and blocks any further logins until reactivated.'
                : controlModal.action === 'block'
                  ? 'Temporarily blocking revokes active sessions and prevents login for the specified duration.'
                  : 'This will restore active account status and allow the employee to sign in again.'}
            </p>
            {controlModal.action === 'block' && (
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Block Duration</span>
                <select className="input px-3.5" value={blockHours} onChange={(e) => setBlockHours(e.target.value)}>
                  <option value="1">1 Hour</option>
                  <option value="6">6 Hours</option>
                  <option value="24">24 Hours (1 Day)</option>
                  <option value="72">72 Hours (3 Days)</option>
                  <option value="168">168 Hours (7 Days)</option>
                </select>
              </label>
            )}
            <Field
              label="Reason / Admin Note (Optional)"
              value={controlReason}
              onChange={(e) => setControlReason(e.target.value)}
              placeholder="e.g. Security check, leave of absence, shift completed..."
            />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setControlModal(null)}>Cancel</button>
              <button
                type="submit"
                className={
                  controlModal.action === 'deactivate' || controlModal.action === 'block'
                    ? 'btn-primary bg-danger hover:bg-danger/90'
                    : 'btn-primary'
                }
                disabled={controlBusy}
              >
                {controlBusy ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
