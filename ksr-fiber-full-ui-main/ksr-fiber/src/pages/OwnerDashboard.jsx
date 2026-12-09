import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Users, Tv, PauseCircle, Ban, RefreshCw, Clock, CheckCircle2, BarChart3, BellRing, Wallet, IndianRupee, Lock, Pencil, Plus, Trash2, Activity } from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { AdminPaymentQrManager } from '../components/PaymentQrPanel.jsx'
import { Modal } from '../components/ui.jsx'

const iconBg = { success: 'bg-success-bg text-success-fg', warning: 'bg-warning-bg text-warning-fg', danger: 'bg-danger-bg text-danger-fg' }

const months = ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov']
const revenue = [310, 345, 372, 410, 448, 483]
const growth = [1180, 1230, 1290, 1350, 1420, 1482]
const NOTE_EXAMPLES = [
  'Customer frequently pays late.',
  'Collect payment directly from customer.',
  'Special discount approved.',
  'Customer has two TV connections.',
  'Follow up next month.',
  'Important customer information.',
]
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN')

function computeAgingBuckets(pendingClients, todayStr) {
  const buckets = [
    { label: '0 – 7 Days', amount: 0, color: 'bg-accent' },
    { label: '8 – 15 Days', amount: 0, color: 'bg-warning' },
    { label: '16 – 30+ Days', amount: 0, color: 'bg-danger' },
  ]
  const todayMs = Date.parse(`${todayStr || new Date().toISOString().slice(0, 10)}T00:00:00Z`)
  let total = 0
  for (const c of pendingClients || []) {
    const due = Number(c.due || 0)
    if (due <= 0) continue
    total += due
    const dueMs = Date.parse(`${c.dueDate || ''}T00:00:00Z`)
    const overdueDays = Number.isNaN(dueMs) ? 0 : Math.max(0, Math.round((todayMs - dueMs) / 86400000))
    if (overdueDays <= 7) buckets[0].amount += due
    else if (overdueDays <= 15) buckets[1].amount += due
    else buckets[2].amount += due
  }
  return buckets.map((b) => ({
    ...b,
    pct: total > 0 ? Math.round((b.amount / total) * 100) : 0,
  }))
}

function Growth() {
  const min = Math.min(...growth), max = Math.max(...growth)
  const pts = growth.map((v, i) => `${(i / (growth.length - 1)) * 300},${90 - ((v - min) / (max - min)) * 80}`).join(' ')
  return (
    <svg viewBox="0 0 300 100" className="h-36 w-full" preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke="#0866D9" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export default function OwnerDashboard() {
  const [modal, setModal] = useState(null)
  const [summary, setSummary] = useState(null)
  const [verifying, setVerifying] = useState('')
  const [verifyKeys, setVerifyKeys] = useState({})
  const [noteModalOpen, setNoteModalOpen] = useState(false)
  const [noteCrf, setNoteCrf] = useState('')
  const [noteText, setNoteText] = useState('')
  const [noteSaving, setNoteSaving] = useState(false)
  const [noteError, setNoteError] = useState('')
  const maxRev = Math.max(...revenue)

  const loadSummary = useCallback(async () => {
    try {
      const data = await apiFetch('/api/admin/dashboard-summary')
      setSummary(data)
    } catch {
      // Handled gracefully if session transitions
    }
  }, [])

  useEffect(() => {
    loadSummary()
  }, [loadSummary])

  const handleQuickVerify = async (inv) => {
    if (verifying) return
    setVerifying(inv)
    const keyName = `${inv}:Approved`
    const idempotencyKey = verifyKeys[keyName] || (globalThis.crypto?.randomUUID?.() || `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    if (!verifyKeys[keyName]) setVerifyKeys((m) => ({ ...m, [keyName]: idempotencyKey }))
    try {
      await apiFetch(`/api/admin/verifications/${encodeURIComponent(inv)}/decide`, {
        method: 'POST',
        body: { decision: 'Approved' },
        idempotencyKey,
      })
      await loadSummary()
      setVerifyKeys((m) => {
        const next = { ...m }
        delete next[keyName]
        return next
      })
    } catch {
      // Keep same idempotency key for retry of the same logical decision.
    } finally {
      setVerifying('')
    }
  }

  const k = summary?.kpis
  const daily = summary?.dailyCollection
  const ds = daily?.summary || {
    todayTotal: 0,
    todayCash: 0,
    todayUpi: 0,
    todayOther: 0,
    customersPaid: 0,
    totalPendingPayments: 0,
    totalPendingAmount: 0,
  }
  const collectors = (daily?.employeeWise || []).map((e) => ({
    name: e.employeeName,
    amount: e.total,
  }))
  const maxCol = Math.max(1, ...collectors.map((c) => c.amount))
  const queue = summary?.pendingQueue || []
  const internalNotes = summary?.internalNotes || []
  const clientsSummary = summary?.clientsSummary || []
  const aging = useMemo(
    () => computeAgingBuckets(daily?.pendingClients, summary?.todayStr),
    [daily?.pendingClients, summary?.todayStr]
  )

  const openNoteEditor = (crf = '', currentText = '') => {
    const targetCrf = crf || clientsSummary[0]?.crf || ''
    const existing = internalNotes.find((n) => n.crf === targetCrf)
    setNoteCrf(targetCrf)
    setNoteText(currentText || existing?.description || '')
    setNoteError('')
    setNoteModalOpen(true)
  }

  const handleNoteClientChange = (nextCrf) => {
    setNoteCrf(nextCrf)
    const existing = internalNotes.find((n) => n.crf === nextCrf)
    setNoteText(existing?.description || '')
  }

  const handleSaveNote = async (e) => {
    e.preventDefault()
    if (!noteCrf) return
    setNoteSaving(true)
    setNoteError('')
    try {
      await apiFetch(`/api/admin/clients/${encodeURIComponent(noteCrf)}/description`, {
        method: 'PUT',
        body: { description: noteText },
      })
      setNoteModalOpen(false)
      await loadSummary()
    } catch (err) {
      setNoteError(err.message)
    } finally {
      setNoteSaving(false)
    }
  }

  const handleDeleteNote = async (crf) => {
    setNoteSaving(true)
    setNoteError('')
    try {
      await apiFetch(`/api/admin/clients/${encodeURIComponent(crf)}/description`, { method: 'DELETE' })
      if (noteModalOpen) setNoteModalOpen(false)
      await loadSummary()
    } catch (err) {
      setNoteError(err.message)
    } finally {
      setNoteSaving(false)
    }
  }

  const kpis = [
    { label: 'Total Employees', value: String(k?.totalEmployees ?? 4), note: `${k?.onlineEmployees ?? 0} online • ${k?.activeEmployees ?? 3} active`, icon: BadgeCheck },
    { label: 'Total Clients', value: String(k?.totalClients ?? 4), note: 'Registered connections', noteTone: 'success', icon: Users },
    { label: 'Active Clients', value: String(k?.activeClients ?? 2), note: `${k?.totalClients ? Math.round((k.activeClients / k.totalClients) * 100) : 0}% active`, noteTone: 'success', icon: Tv, tone: 'success' },
    { label: 'Inactive Clients', value: String(k?.inactiveClients ?? 1), note: 'Awaiting renewal', icon: PauseCircle, tone: 'warning' },
    { label: 'Suspended Clients', value: String(k?.suspendedClients ?? 1), note: 'Overdue / suspended', icon: Ban, tone: 'danger' },
    { label: 'Pending Verifications', value: String(k?.pendingVerifications ?? 0), note: 'Awaiting approval', icon: RefreshCw },
    { label: 'Pending Payments', value: inr(k?.pendingAmount ?? 0), note: `${k?.pendingClientCount ?? 0} clients`, icon: Clock, tone: 'warning' },
    { label: 'Verified Collections', value: inr(k?.receivedPayments ?? 0), note: 'Verified receipts only', icon: CheckCircle2, tone: 'success' },
  ]

  return (
    <>
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-lg font-semibold">Operational Overview</h2>
            <span className="text-[11px] text-ink2">Live database totals • Only verified payments are counted as revenue</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/owner/reports" className="btn-outline px-3 py-1.5 text-xs"><BarChart3 className="h-3.5 w-3.5 text-accent" />Collection Reports &amp; Exports</Link>
            <Link to="/owner/employees/monitoring" className="btn-outline px-3 py-1.5 text-xs"><Activity className="h-3.5 w-3.5 text-accent" />Employee Activity{k?.unreadEmployeeAlerts ? ` (${k.unreadEmployeeAlerts})` : ''}</Link>
            <Link to="/owner/employees/performance" className="btn-outline px-3 py-1.5 text-xs"><Users className="h-3.5 w-3.5 text-accent" />Employee Performance</Link>
            <Link to="/owner/expenses" className="btn-outline px-3 py-1.5 text-xs"><Wallet className="h-3.5 w-3.5 text-accent" />Expenses &amp; P&amp;L</Link>
            <Link to="/owner/reminders" className="btn-outline px-3 py-1.5 text-xs"><BellRing className="h-3.5 w-3.5 text-accent" />Due Reminders</Link>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map(({ label, value, note, noteTone, icon: Icon, tone }) => (
            <button key={label} onClick={() => setModal(label)} className="card flex h-full flex-col gap-3 p-4 text-left transition-shadow hover:border-accent hover:shadow-md">
              <div className="flex w-full items-center justify-between">
                <span className="text-xs font-semibold text-ink2">{label}</span>
                <span className={`flex h-8 w-8 items-center justify-center rounded-md ${iconBg[tone] || 'bg-tint text-accent'}`}><Icon className="h-4 w-4" /></span>
              </div>
              <div className="flex w-full items-end justify-between gap-2">
                <span className="font-headline text-2xl font-semibold tabular-nums">{value}</span>
                <span className={`text-[11px] ${noteTone === 'success' ? 'font-semibold text-success' : 'text-ink2'}`}>{note}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="card flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-headline text-base font-semibold">Daily Collection Report ({summary?.todayStr || 'Today'})</h3>
            <p className="text-[11px] text-ink2">Verified collections by payment method, customers paid, and pending dues</p>
          </div>
          <Link to="/owner/reports" className="btn-primary px-3 py-1.5 text-xs">
            <IndianRupee className="h-3.5 w-3.5" />Open Full Collection Report
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <div className="rounded-lg border border-line bg-canvas p-3">
            <div className="text-[11px] font-semibold text-ink2">Today&apos;s Total</div>
            <div className="mt-1 font-headline text-lg font-semibold tabular-nums">{inr(ds.todayTotal)}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3">
            <div className="text-[11px] font-semibold text-ink2">Cash Collection</div>
            <div className="mt-1 font-headline text-lg font-semibold tabular-nums">{inr(ds.todayCash)}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3">
            <div className="text-[11px] font-semibold text-ink2">UPI Collection</div>
            <div className="mt-1 font-headline text-lg font-semibold tabular-nums">{inr(ds.todayUpi)}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3">
            <div className="text-[11px] font-semibold text-ink2">Other Methods</div>
            <div className="mt-1 font-headline text-lg font-semibold tabular-nums">{inr(ds.todayOther)}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3">
            <div className="text-[11px] font-semibold text-ink2">Customers Paid</div>
            <div className="mt-1 font-headline text-lg font-semibold tabular-nums">{ds.customersPaid}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3">
            <div className="text-[11px] font-semibold text-ink2">Pending ({ds.totalPendingPayments})</div>
            <div className="mt-1 font-headline text-lg font-semibold tabular-nums text-warning-fg">{inr(ds.totalPendingAmount)}</div>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-base font-semibold">Monthly Revenue</h3>
              <p className="text-[11px] text-ink2">Cable TV subscription collections</p>
            </div>
            <span className="font-headline text-lg font-semibold tabular-nums">{inr(k?.receivedPayments ?? 0)}</span>
          </div>
          <div className="flex h-44 items-end gap-3">
            {revenue.map((v, i) => (
              <div key={months[i]} className="flex flex-1 flex-col items-center gap-2">
                <div className={`w-full rounded-t ${i === revenue.length - 1 ? 'bg-accent' : 'bg-[#D5E3FF]'}`} style={{ height: `${(v / maxRev) * 100}%` }} />
                <span className="text-[11px] text-ink2">{months[i]}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-base font-semibold">Pending Collections</h3>
              <p className="text-[11px] text-ink2">Outstanding dues by aging bucket</p>
            </div>
            <span className="font-headline text-lg font-semibold tabular-nums">{inr(k?.pendingAmount ?? 0)}</span>
          </div>
          <div className="flex flex-col gap-4">
            {aging.map((a) => (
              <div key={a.label} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs"><span className="text-ink2">{a.label}</span><span className="font-semibold tabular-nums">{inr(a.amount)}</span></div>
                <div className="h-2 rounded-full bg-line"><div className={`h-2 rounded-full ${a.color}`} style={{ width: `${a.pct}%` }} /></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-base font-semibold">Client Growth</h3>
              <p className="text-[11px] text-ink2">Net active Cable TV connections</p>
            </div>
            <span className="text-xs font-semibold text-success">{k?.activeClients ?? 0} Active</span>
          </div>
          <Growth />
          <div className="flex justify-between text-[11px] text-ink2">{months.map((m) => <span key={m}>{m}</span>)}</div>
        </div>

        <div className="card p-5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-base font-semibold">Employee-wise Collections</h3>
              <p className="text-[11px] text-ink2">Verified field collections today</p>
            </div>
            <Link to="/owner/employees/performance" className="text-xs font-semibold text-accent hover:underline">View Performance</Link>
          </div>
          <div className="flex flex-col gap-4">
            {collectors.map((c) => (
              <div key={c.name} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-sm"><span>{c.name}</span><span className="font-semibold tabular-nums">{inr(c.amount)}</span></div>
                <div className="h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-navy" style={{ width: `${Math.round((c.amount / maxCol) * 100)}%` }} /></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line p-5">
          <div>
            <h3 className="font-headline text-base font-semibold">Payment Verification Queue</h3>
            <p className="text-[11px] text-ink2">Recent UPI &amp; QR submissions awaiting approval (excluded from revenue until verified)</p>
          </div>
          <Link to="/owner/verification" className="btn-outline">View All {queue.length} Requests</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-canvas text-xs text-ink2">
              <tr>{['CRF Number', 'Client Name', 'TV Plan', 'Method / Ref', 'Amount', 'Action'].map((h) => <th key={h} className="px-5 py-3 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {queue.map((r) => (
                <tr key={r.inv} className="border-t border-line">
                  <td className="px-5 py-3 font-mono text-[13px] tabular-nums">{r.crf}</td>
                  <td className="px-5 py-3 font-medium">{r.name}</td>
                  <td className="px-5 py-3 text-ink2">{r.plan}</td>
                  <td className="px-5 py-3 font-mono text-[13px] tabular-nums text-ink2">{r.method}{r.transactionId ? ` • ${r.transactionId}` : ''}</td>
                  <td className="px-5 py-3 font-semibold tabular-nums">₹{Number(r.paid).toFixed(2)}</td>
                  <td className="px-5 py-3">
                    <button
                      className="btn-primary px-3 py-1.5"
                      onClick={() => handleQuickVerify(r.inv)}
                      disabled={verifying === r.inv}
                    >
                      {verifying === r.inv ? 'Verifying...' : 'Verify'}
                    </button>
                  </td>
                </tr>
              ))}
              {queue.length === 0 && (
                <tr className="border-t border-line">
                  <td colSpan={6} className="px-5 py-6 text-center text-sm text-ink2">No pending payment verification requests.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminPaymentQrManager qr={summary?.paymentQr} onUpdated={() => loadSummary()} />

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line p-5">
          <div>
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-accent" />
              <h3 className="font-headline text-base font-semibold">Internal Notes (Admin Only)</h3>
            </div>
            <p className="text-[11px] text-ink2">Private administrative descriptions for clients • Never visible to employees or clients</p>
          </div>
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => openNoteEditor()} disabled={!clientsSummary.length}>
            <Plus className="h-3.5 w-3.5" />Add / Edit Note
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-canvas text-xs text-ink2">
              <tr>{['CRF Number', 'Client Name', 'BOX Number', 'Current Due', 'Internal Note', 'Updated', 'Actions'].map((h) => <th key={h} className="px-5 py-3 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {internalNotes.map((n) => (
                <tr key={n.crf} className="border-t border-line">
                  <td className="px-5 py-3 font-mono text-[13px] tabular-nums">
                    <Link to={`/owner/clients/${encodeURIComponent(n.crf)}`} className="text-accent hover:underline">{n.crf}</Link>
                  </td>
                  <td className="px-5 py-3 font-medium">{n.clientName}</td>
                  <td className="px-5 py-3 font-mono text-[13px] tabular-nums text-ink2">{n.boxNumber || '—'}</td>
                  <td className="px-5 py-3 font-semibold tabular-nums">{inr(n.due)}</td>
                  <td className="max-w-xs px-5 py-3 text-xs text-ink">{n.description}</td>
                  <td className="px-5 py-3 text-xs text-ink2">
                    <div>{n.updatedByName}</div>
                    <div>{n.updatedAt ? new Date(n.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex gap-1">
                      <button type="button" className="btn-outline px-2.5 py-1.5" aria-label={`Edit note for ${n.clientName}`} onClick={() => openNoteEditor(n.crf, n.description)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" className="btn-outline px-2.5 py-1.5 text-danger" aria-label={`Delete note for ${n.clientName}`} onClick={() => handleDeleteNote(n.crf)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {internalNotes.length === 0 && (
                <tr className="border-t border-line">
                  <td colSpan={7} className="px-5 py-6 text-center text-sm text-ink2">
                    No internal client notes added yet. Click <strong>Add / Edit Note</strong> or open any Client Details page to add private admin notes.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {modal && (
        <Modal title={modal} onClose={() => setModal(null)}>
          <p className="mb-4 text-sm text-ink2">Open the dedicated module to inspect full live database records for {modal}.</p>
          <div className="flex justify-end gap-2">
            <button className="btn-outline" onClick={() => setModal(null)}>Close</button>
            <Link to="/owner/reports" className="btn-primary" onClick={() => setModal(null)}>Open Reports</Link>
          </div>
        </Modal>
      )}

      {noteModalOpen && (
        <Modal title="Admin Internal Client Note" onClose={() => setNoteModalOpen(false)}>
          <form onSubmit={handleSaveNote} className="flex flex-col gap-3">
            <div className="rounded border border-line bg-canvas px-3 py-2 text-xs text-ink2">
              Private to Admin only. Employees and clients can never view this description.
            </div>
            {noteError && (
              <p className="rounded border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger-fg" role="alert">{noteError}</p>
            )}
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">Select Client</span>
              <select className="input px-3.5" value={noteCrf} onChange={(e) => handleNoteClientChange(e.target.value)}>
                {clientsSummary.map((c) => (
                  <option key={c.crf} value={c.crf}>{c.crf} — {c.name} ({c.boxNumber || 'No BOX'})</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">Internal Description</span>
              <textarea
                rows={4}
                className="input px-3.5 py-2"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Add private administrative notes..."
              />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {NOTE_EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setNoteText((prev) => (prev.trim() ? `${prev.trim()}\n${ex}` : ex))}
                  className="rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] text-ink2 hover:border-accent hover:text-accent"
                >
                  + {ex}
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              {internalNotes.some((n) => n.crf === noteCrf) ? (
                <button type="button" className="btn-outline text-danger" onClick={() => handleDeleteNote(noteCrf)} disabled={noteSaving}>
                  <Trash2 className="h-4 w-4" />Delete Note
                </button>
              ) : <span />}
              <div className="flex gap-2">
                <button type="button" className="btn-outline" onClick={() => setNoteModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={noteSaving}>{noteSaving ? 'Saving...' : 'Save Note'}</button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
