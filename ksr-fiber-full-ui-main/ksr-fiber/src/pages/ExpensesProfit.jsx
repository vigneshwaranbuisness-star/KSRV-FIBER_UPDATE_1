import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Pencil, Ban, ArrowLeft, Download, FileSpreadsheet, ShieldAlert, History } from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { Field, Grid, Head, Section, Stats, Table, inr, mono } from '../components/kit.jsx'
import { Modal } from '../components/ui.jsx'
import { exportToExcel, exportToPdf } from '../utils/exportReports.js'

const todayIso = () => new Date().toISOString().slice(0, 10)
const currentMonthIso = () => new Date().toISOString().slice(0, 7)

export default function ExpensesProfit() {
  const [expenses, setExpenses] = useState([])
  const [categories, setCategories] = useState([])
  const [pnl, setPnl] = useState(null)

  const [month, setMonth] = useState(currentMonthIso())
  const [filterFrom, setFilterFrom] = useState('')
  const [filterTo, setFilterTo] = useState('')
  const [filterCat, setFilterCat] = useState('')
  const [statusFilter, setStatusFilter] = useState('active')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState({
    title: '',
    category: 'Cable Maintenance',
    amount: '',
    date: todayIso(),
    paymentMethod: 'Cash',
    description: '',
  })
  const [voidTarget, setVoidTarget] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidKey, setVoidKey] = useState('')
  const [historyTarget, setHistoryTarget] = useState(null)
  const [historyRows, setHistoryRows] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const expParams = new URLSearchParams()
      if (filterFrom) expParams.set('from', filterFrom)
      if (filterTo) expParams.set('to', filterTo)
      if (filterCat) expParams.set('category', filterCat)
      expParams.set('status', statusFilter)

      const [expRes, pnlRes] = await Promise.all([
        apiFetch(`/api/admin/expenses?${expParams.toString()}`),
        apiFetch(`/api/admin/profit-loss?month=${encodeURIComponent(month)}`),
      ])
      setExpenses(expRes.expenses || [])
      setCategories(expRes.categories || [])
      setPnl(pnlRes)
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setLoading(false)
    }
  }, [filterFrom, filterTo, filterCat, month, statusFilter])

  useEffect(() => {
    loadData()
  }, [loadData])

  const openCreate = () => {
    setEditingId(null)
    setForm({
      title: '',
      category: categories[0] || 'Cable Maintenance',
      amount: '',
      date: todayIso(),
      paymentMethod: 'Cash',
      description: '',
    })
    setFormOpen(true)
  }

  const openEdit = (exp) => {
    if (exp.status === 'Voided') return
    setEditingId(exp.expenseId)
    setForm({
      title: exp.title,
      category: exp.category,
      amount: String(exp.amount),
      date: exp.date,
      paymentMethod: exp.paymentMethod || 'Cash',
      description: exp.description || '',
    })
    setFormOpen(true)
  }

  const handleSaveExpense = async (e) => {
    e.preventDefault()
    setSaving(true)
    setFeedback(null)
    try {
      if (editingId) {
        await apiFetch(`/api/admin/expenses/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: { ...form, amount: Number(form.amount) },
        })
        setFeedback({ type: 'success', text: `Updated expense ${editingId}.` })
      } else {
        await apiFetch('/api/admin/expenses', {
          method: 'POST',
          body: { ...form, amount: Number(form.amount) },
        })
        setFeedback({ type: 'success', text: `Recorded expense "${form.title}".` })
      }
      setFormOpen(false)
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const handleVoid = async () => {
    if (!voidTarget) return
    const reason = String(voidReason || '').trim()
    if (reason.length < 2) {
      setFeedback({ type: 'error', text: 'Void reason is required.' })
      return
    }
    if (saving) return
    setSaving(true)
    setFeedback(null)
    const idempotencyKey = voidKey || (globalThis.crypto?.randomUUID?.() || `idem-void-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    if (!voidKey) setVoidKey(idempotencyKey)
    try {
      const res = await apiFetch(`/api/admin/expenses/${encodeURIComponent(voidTarget.expenseId)}/void`, {
        method: 'POST',
        body: { reason },
        idempotencyKey,
      })
      setVoidTarget(null)
      setVoidReason('')
      setVoidKey('')
      await loadData()
      setFeedback({ type: 'success', text: res.alreadyVoided ? `Expense ${voidTarget.expenseId} was already voided.` : `Voided expense ${voidTarget.expenseId}. Original record preserved.` })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const openHistory = async (exp) => {
    setHistoryTarget(exp)
    setHistoryRows([])
    setHistoryLoading(true)
    try {
      const res = await apiFetch(`/api/admin/expenses/${encodeURIComponent(exp.expenseId)}/history`)
      setHistoryRows(res.history || [])
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setHistoryLoading(false)
    }
  }

  const s = pnl?.summary || {
    totalVerifiedRevenue: 0,
    totalBilledRevenue: 0,
    totalExpenses: 0,
    netOperatingBalance: 0,
    monthlyVerifiedRevenue: 0,
    monthlyBilledRevenue: 0,
    monthlyExpenses: 0,
    monthlyNetOperatingBalance: 0,
  }

  const exportExpenseReport = (format) => {
    const cols = [
      { header: 'Expense ID', key: 'expenseId', width: 14 },
      { header: 'Title', key: 'title', width: 24 },
      { header: 'Category', key: 'category', width: 20 },
      { header: 'Amount', key: 'amount', width: 14 },
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Method', key: 'paymentMethod', width: 14 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Added By', key: 'addedBy', width: 18 },
      { header: 'Description', key: 'description', width: 28 },
    ]
    const activeRows = expenses.filter((x) => x.status !== 'Voided')
    const total = activeRows.reduce((sum, x) => sum + Number(x.amount || 0), 0)
    const scopeLabel = statusFilter === 'all' ? 'All Records (Active + Voided)' : statusFilter === 'voided' ? 'Voided Records Only' : 'Active Records Only'
    if (format === 'xlsx') {
      exportToExcel({
        filename: 'ksr-fiber-expense-report.xlsx',
        title: 'Expense Report',
        subtitle: `Scope: ${scopeLabel} | Filter: ${filterCat || 'All Categories'} | ${filterFrom || 'All'} to ${filterTo || 'Present'}`,
        columns: cols,
        rows: expenses,
        totalsRow: ['ACTIVE TOTAL', '', '', total, '', '', '', '', ''],
      })
    } else {
      exportToPdf({
        filename: 'ksr-fiber-expense-report.pdf',
        title: 'Expense Report',
        subtitle: `Scope: ${scopeLabel} | Filter: ${filterCat || 'All Categories'} | ${filterFrom || 'All'} to ${filterTo || 'Present'}`,
        columns: cols,
        rows: expenses,
        summaryLines: [`Active Expenses Total (excluded voided): Rs. ${total.toLocaleString('en-IN')}`, `Scope: ${scopeLabel}`],
      })
    }
  }

  const exportPnlReport = (format) => {
    const pnlRows = [
      { metric: 'Total Verified (Collected) Revenue', overall: s.totalVerifiedRevenue, monthly: s.monthlyVerifiedRevenue },
      { metric: 'Total Billed Revenue (excl. Rejected)', overall: s.totalBilledRevenue, monthly: s.monthlyBilledRevenue },
      { metric: 'Total Recorded Expenses', overall: s.totalExpenses, monthly: s.monthlyExpenses },
      { metric: 'Net Operating Balance (Verified Revenue - Expenses)', overall: s.netOperatingBalance, monthly: s.monthlyNetOperatingBalance },
    ]
    const cols = [
      { header: 'Financial Metric', key: 'metric', width: 44 },
      { header: 'Overall (All Time)', key: 'overall', width: 20 },
      { header: `Selected Month (${month})`, key: 'monthly', width: 22 },
    ]
    if (format === 'xlsx') {
      exportToExcel({
        filename: 'ksr-fiber-profit-and-loss.xlsx',
        title: 'Profit and Loss Report',
        subtitle: `Month: ${month} • Verified payments only`,
        columns: cols,
        rows: pnlRows,
      })
    } else {
      exportToPdf({
        filename: 'ksr-fiber-profit-and-loss.pdf',
        title: 'Profit and Loss Report',
        subtitle: `Month: ${month} • Verified payments only`,
        columns: cols,
        rows: pnlRows,
        summaryLines: [
          `Net Operating Balance = Verified Revenue - Recorded Expenses`,
          `Overall Net Balance: Rs. ${s.netOperatingBalance.toLocaleString('en-IN')} | Monthly Net Balance: Rs. ${s.monthlyNetOperatingBalance.toLocaleString('en-IN')}`,
        ],
      })
    }
  }

  return (
    <>
      <Head title="Expense & Profit Management" sub="Track operating expenses and verified Profit & Loss">
        <Link to="/owner/reports" className="btn-outline"><ArrowLeft className="h-4 w-4" />Reports</Link>
        <button type="button" className="btn-outline" onClick={() => exportPnlReport('xlsx')}>
          <FileSpreadsheet className="h-4 w-4" />P&amp;L Excel
        </button>
        <button type="button" className="btn-outline" onClick={() => exportPnlReport('pdf')}>
          <Download className="h-4 w-4" />P&amp;L PDF
        </button>
        <button type="button" className="btn-primary" onClick={openCreate}>
          <Plus className="h-4 w-4" />Add Expense
        </button>
      </Head>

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
          <button className="text-xs font-semibold underline" onClick={() => setFeedback(null)}>Dismiss</button>
        </div>
      )}

      <Section title="Profit and Loss Dashboard">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink2">
            Net Operating Balance = Verified Collected Revenue − Recorded Expenses (pending and rejected payments are excluded).
          </p>
          <label className="flex items-center gap-2 text-xs font-semibold">
            <span>Billing Month</span>
            <input type="month" className="input w-auto px-3 py-1.5" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
        </div>

        <Stats
          items={[
            { label: 'Total Verified Revenue', value: inr(s.totalVerifiedRevenue), sub: `Billed: ${inr(s.totalBilledRevenue)}` },
            { label: 'Total Expenses', value: inr(s.totalExpenses), sub: `${expenses.length} recorded entries` },
            { label: 'Net Operating Balance', value: inr(s.netOperatingBalance), sub: 'Verified Revenue − Expenses' },
            { label: `Monthly Net (${month})`, value: inr(s.monthlyNetOperatingBalance), sub: `Rev ${inr(s.monthlyVerifiedRevenue)} • Exp ${inr(s.monthlyExpenses)}` },
          ]}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-canvas p-4">
            <div className="text-xs font-semibold text-ink2">Monthly Verified Revenue</div>
            <div className="mt-1 font-headline text-xl font-semibold tabular-nums">{inr(s.monthlyVerifiedRevenue)}</div>
            <div className="mt-1 text-[11px] text-ink2">Monthly Billed: {inr(s.monthlyBilledRevenue)}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-4">
            <div className="text-xs font-semibold text-ink2">Monthly Expenses</div>
            <div className="mt-1 font-headline text-xl font-semibold tabular-nums">{inr(s.monthlyExpenses)}</div>
            <div className="mt-1 text-[11px] text-ink2">For {month}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-4">
            <div className="text-xs font-semibold text-ink2">Monthly Operating Balance</div>
            <div className={`mt-1 font-headline text-xl font-semibold tabular-nums ${s.monthlyNetOperatingBalance < 0 ? 'text-danger' : 'text-success'}`}>
              {inr(s.monthlyNetOperatingBalance)}
            </div>
            <div className="mt-1 text-[11px] text-ink2">Actual collected vs recorded spend</div>
          </div>
        </div>
      </Section>

      <Section title="Expense History & Filters">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold">From Date</span>
              <input type="date" className="input px-3" value={filterFrom} onChange={(e) => setFilterFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold">To Date</span>
              <input type="date" className="input px-3" value={filterTo} onChange={(e) => setFilterTo(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold">Category</span>
              <select className="input px-3" value={filterCat} onChange={(e) => setFilterCat(e.target.value)}>
                <option value="">All Categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-outline" onClick={() => exportExpenseReport('xlsx')} disabled={!expenses.length}>
              <FileSpreadsheet className="h-4 w-4" />Expense Excel
            </button>
            <button type="button" className="btn-outline" onClick={() => exportExpenseReport('pdf')} disabled={!expenses.length}>
              <Download className="h-4 w-4" />Expense PDF
            </button>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-ink2">Loading expenses...</p>
        ) : expenses.length === 0 ? (
          <p className="py-4 text-sm text-ink2">No expenses recorded for the selected filters. Click <strong>Add Expense</strong> to record an operating expense.</p>
        ) : (
          <Table
            rows={expenses}
            cols={[
              { label: 'Expense ID', r: (r) => <span className={mono}>{r.expenseId}</span> },
              { label: 'Title & Description', r: (r) => <><div className="font-medium">{r.title}</div>{r.description && <div className="text-xs text-ink2">{r.description}</div>}</> },
              { label: 'Category', k: 'category' },
              { label: 'Date', r: (r) => <span className={mono}>{r.date}</span> },
              { label: 'Method', k: 'paymentMethod' },
              { label: 'Amount', r: (r) => <span className="font-semibold tabular-nums">{inr(r.amount)}</span> },
              { label: 'Added By', k: 'addedBy' },
              {
                label: 'Actions',
                r: (r) => (
                  <div className="flex gap-1">
                    <button type="button" className="btn-outline px-2.5 py-1.5" onClick={() => openEdit(r)} aria-label="Edit expense">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button type="button" className="btn-outline px-2.5 py-1.5 text-danger" onClick={() => setDeleteTarget(r)} aria-label="Delete expense">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Section>

      {formOpen && (
        <Modal title={editingId ? `Edit Expense (${editingId})` : 'Add New Expense'} onClose={() => setFormOpen(false)}>
          <form onSubmit={handleSaveExpense} className="flex flex-col gap-3">
            <Field label="Expense Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            <Grid>
              <Field label="Category" options={categories} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              <Field label="Amount (₹)" type="number" min="1" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
            </Grid>
            <Grid>
              <Field label="Date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
              <Field label="Payment Method" options={['Cash', 'UPI', 'Bank Transfer', 'Card']} value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })} />
            </Grid>
            <Field label="Description" type="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setFormOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save Expense'}</button>
            </div>
          </form>
        </Modal>
      )}

      {voidTarget && (
        <Modal title="Void Expense (Preserves Record)" onClose={() => { if (!saving) { setVoidTarget(null); setVoidReason(''); } }}>
          <div className="mb-4 flex items-start gap-3 text-sm text-ink2">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <p>Void <strong className="text-ink">{voidTarget.title}</strong> ({inr(voidTarget.amount)})? The original record will be preserved for audit/history and excluded from active totals.</p>
          </div>
          <Field label="Void Reason (required)" type="textarea" value={voidReason} onChange={(e) => { setVoidReason(e.target.value); setVoidKey('') }} placeholder="Reason for voiding this expense..." />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={() => { setVoidTarget(null); setVoidReason('') }} disabled={saving}>Cancel</button>
            <button type="button" className="btn-primary bg-danger hover:bg-danger/90" onClick={handleVoid} disabled={saving}>
              {saving ? 'Voiding...' : 'Void Expense'}
            </button>
          </div>
        </Modal>
      )}

      {historyTarget && (
        <Modal title={`Expense History — ${historyTarget.expenseId}`} onClose={() => { setHistoryTarget(null); setHistoryRows([]) }}>
          {historyLoading ? <p className="text-sm text-ink2">Loading history...</p> : historyRows.length === 0 ? (
            <p className="text-sm text-ink2">No history entries recorded for this expense.</p>
          ) : (
            <div className="space-y-3">
              {historyRows.slice().reverse().map((h) => (
                <div key={h.historyId || h.timestamp} className="rounded border border-line p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-ink">{h.action}</div>
                    <div className="text-ink2">{new Date(h.timestamp).toLocaleString()}</div>
                  </div>
                  <div className="mt-1 text-ink2">Actor: {h.actorName} ({h.actorRole})</div>
                  {h.reason ? <div className="mt-1 text-ink2">Reason: {h.reason}</div> : null}
                  {Array.isArray(h.changedFields) && h.changedFields.length > 0 ? <div className="mt-1 text-ink2">Changed: {h.changedFields.join(', ')}</div> : null}
                  <div className="mt-2 grid gap-2 md:grid-cols-2">
                    <div><div className="font-semibold text-ink2">Before</div><pre className="mt-1 whitespace-pre-wrap break-words rounded bg-canvas p-2">{JSON.stringify(h.before, null, 2)}</pre></div>
                    <div><div className="font-semibold text-ink2">After</div><pre className="mt-1 whitespace-pre-wrap break-words rounded bg-canvas p-2">{JSON.stringify(h.after, null, 2)}</pre></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
