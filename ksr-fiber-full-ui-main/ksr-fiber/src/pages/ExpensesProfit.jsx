import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Pencil, Trash2, ArrowLeft, Download, FileSpreadsheet, ShieldAlert } from 'lucide-react'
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
  const [deleteTarget, setDeleteTarget] = useState(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const expParams = new URLSearchParams()
      if (filterFrom) expParams.set('from', filterFrom)
      if (filterTo) expParams.set('to', filterTo)
      if (filterCat) expParams.set('category', filterCat)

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
  }, [filterFrom, filterTo, filterCat, month])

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

  const handleDelete = async () => {
    if (!deleteTarget) return
    setSaving(true)
    setFeedback(null)
    try {
      await apiFetch(`/api/admin/expenses/${encodeURIComponent(deleteTarget.expenseId)}`, { method: 'DELETE' })
      setDeleteTarget(null)
      await loadData()
      setFeedback({ type: 'success', text: `Deleted expense ${deleteTarget.expenseId}.` })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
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
      { header: 'Added By', key: 'addedBy', width: 18 },
      { header: 'Description', key: 'description', width: 28 },
    ]
    const total = expenses.reduce((sum, x) => sum + Number(x.amount || 0), 0)
    if (format === 'xlsx') {
      exportToExcel({
        filename: 'ksr-fiber-expense-report.xlsx',
        title: 'Expense Report',
        subtitle: `Filter: ${filterCat || 'All Categories'} | ${filterFrom || 'All'} to ${filterTo || 'Present'}`,
        columns: cols,
        rows: expenses,
        totalsRow: ['TOTAL', '', '', total, '', '', '', ''],
      })
    } else {
      exportToPdf({
        filename: 'ksr-fiber-expense-report.pdf',
        title: 'Expense Report',
        subtitle: `Filter: ${filterCat || 'All Categories'} | ${filterFrom || 'All'} to ${filterTo || 'Present'}`,
        columns: cols,
        rows: expenses,
        summaryLines: [`Total Recorded Expenses: Rs. ${total.toLocaleString('en-IN')}`],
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

      {deleteTarget && (
        <Modal title="Confirm Delete Expense" onClose={() => setDeleteTarget(null)}>
          <div className="mb-4 flex items-start gap-3 text-sm text-ink2">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <p>Delete expense <strong className="text-ink">{deleteTarget.title}</strong> ({inr(deleteTarget.amount)})?</p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={() => setDeleteTarget(null)}>Cancel</button>
            <button type="button" className="btn-primary bg-danger hover:bg-danger/90" onClick={handleDelete} disabled={saving}>
              {saving ? 'Deleting...' : 'Delete Expense'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
