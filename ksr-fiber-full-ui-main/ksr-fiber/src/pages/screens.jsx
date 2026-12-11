import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Plus, Eye, Pencil, Printer, Download, Upload, Send, Check, X, UserCheck, ShieldAlert, BarChart3, BellRing, FileSpreadsheet, Share2, Tv, Wallet, Search, Lock, Save, Trash2, History, Activity } from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { Field, Grid, Head, Section, Stats, Status, Table, inr, mono } from '../components/kit.jsx'
import { AdminPaymentQrManager, ClientScanAndPay } from '../components/PaymentQrPanel.jsx'
import { Badge, Modal } from '../components/ui.jsx'
import { downloadReceiptPdf, exportToExcel, exportToPdf } from '../utils/exportReports.js'

function useLiveResource(fetcher, deps = [], pollMs = 5000) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const refresh = useCallback(async () => {
    try {
      const res = await fetcher()
      setData(res)
      setError(null)
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => {
    setLoading(true)
    refresh()
    const onFocus = () => {
      if (document.visibilityState !== 'hidden') refresh()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    const timer = pollMs > 0 ? setInterval(() => {
      if (document.visibilityState !== 'hidden') refresh()
    }, pollMs) : null
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
      if (timer) clearInterval(timer)
    }
  }, [refresh, pollMs])

  return { data, loading, error, refresh }
}

// ALL DATA BELOW IS SAMPLE DATA from the Stitch design. Firebase replaces it in the database step.
const clients = [
  { crf: 'CRF-2026-0412', name: 'Karthik Subramanian', mobile: '98400 11223', stb: 'STB-7781-A2', plan: 'HD Family Pack', emp: 'Arun Kumar', status: 'Active', due: 0 },
  { crf: 'CRF-2026-0389', name: 'Meenakshi Sundaram', mobile: '98410 44556', stb: 'STB-7745-C9', plan: 'South Silver SD', emp: 'Prakash V.', status: 'Active', due: 299 },
  { crf: 'CRF-2026-0274', name: 'Vigneshwaran K.', mobile: '99620 77889', stb: 'STB-7102-B4', plan: 'Sports & Cinema HD', emp: 'Deepak M.', status: 'Inactive', due: 650 },
  { crf: 'CRF-2026-0198', name: 'Lakshmi Narayanan', mobile: '90030 12345', stb: 'STB-6620-D1', plan: 'South Silver SD', emp: 'Naveen R.', status: 'Suspended', due: 897 },
]
const employees = [
  { id: 'EMP-001', name: 'Arun Kumar', zone: 'Anna Nagar', mobile: '98400 10001', clients: 320, coll: 114500, status: 'Active' },
  { id: 'EMP-002', name: 'Prakash V.', zone: 'Velachery', mobile: '98400 10002', clients: 280, coll: 96200, status: 'Active' },
  { id: 'EMP-003', name: 'Deepak M.', zone: 'Tambaram', mobile: '98400 10003', clients: 240, coll: 81400, status: 'Active' },
  { id: 'EMP-004', name: 'Naveen R.', zone: 'Porur', mobile: '98400 10004', clients: 210, coll: 68900, status: 'Suspended' },
]
const payments = [
  { inv: 'INV-2026-1108', crf: 'CRF-2026-0412', name: 'Karthik Subramanian', date: '02 Nov 2026', method: 'UPI', paid: 499, bal: 0, status: 'Paid' },
  { inv: 'INV-2026-1107', crf: 'CRF-2026-0389', name: 'Meenakshi Sundaram', date: '01 Nov 2026', method: 'Cash', paid: 150, bal: 149, status: 'Partial' },
  { inv: 'INV-2026-1106', crf: 'CRF-2026-0274', name: 'Vigneshwaran K.', date: '30 Oct 2026', method: 'QR', paid: 650, bal: 0, status: 'Paid' },
]
const plans = [
  { name: 'HD Family Pack', price: 499, validity: '30 Days', desc: 'All HD family and entertainment channels' },
  { name: 'South Silver SD', price: 299, validity: '30 Days', desc: 'Popular South Indian SD channels' },
  { name: 'Sports & Cinema HD', price: 650, validity: '30 Days', desc: 'Sports and movie channels in HD' },
]
const complaints = [
  { id: 'CMP-1041', client: 'Karthik Subramanian', crf: 'CRF-2026-0412', type: 'No Signal', desc: 'Channels not coming since morning', to: 'Arun Kumar', status: 'Open' },
  { id: 'CMP-1039', client: 'Meenakshi Sundaram', crf: 'CRF-2026-0389', type: 'Set-top Box', desc: 'Remote not working', to: 'Prakash V.', status: 'In Progress' },
  { id: 'CMP-1030', client: 'Vigneshwaran K.', crf: 'CRF-2026-0274', type: 'Billing', desc: 'Wrong amount in invoice', to: 'Deepak M.', status: 'Resolved' },
]

const ActionLinks = ({ view, edit }) => (
  <div className="flex gap-1">
    <Link to={view} className="btn-outline px-2.5 py-1.5" aria-label="View"><Eye className="h-4 w-4" /></Link>
    {edit && <Link to={edit} className="btn-outline px-2.5 py-1.5" aria-label="Edit"><Pencil className="h-4 w-4" /></Link>}
  </div>
)

const NOTE_EXAMPLES = [
  'Customer frequently pays late.',
  'Collect payment directly from customer.',
  'Special discount approved.',
  'Customer has two TV connections.',
  'Follow up next month.',
  'Important customer information.',
]

function formatTs(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return iso
  }
}

/* ---------- Clients ---------- */
export function Clients({ base = '/owner' }) {
  const { user } = useAuth()
  const { data, loading } = useLiveResource(() => apiFetch('/api/clients'), [user?.userId])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const rows = data?.clients || []
  const isOwner = user?.role === 'owner'

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((c) => {
      if (statusFilter && c.status !== statusFilter) return false
      if (!q) return true
      return [c.crf, c.name, c.mobile, c.boxNumber, c.stb, c.plan, c.address, c.emp].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    })
  }, [rows, search, statusFilter])

  return (
    <>
      <Head title="Client Management" sub={isOwner ? 'All Cable TV connections' : 'Clients assigned to you by Admin'}>
        {isOwner && <Link to={`${base}/clients/new`} className="btn-primary"><Plus className="h-4 w-4" />Add Client</Link>}
      </Head>
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div className="relative flex min-w-[240px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
          <input
            type="search"
            className="input pl-10 pr-3.5"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by CRF, name, mobile, BOX Number, plan, address..."
          />
        </div>
        <select
          className="input w-auto min-w-[150px] px-3.5"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
          <option value="Suspended">Suspended</option>
          {isOwner && <option value="Archived">Archived</option>}
        </select>
      </div>
      <Table rows={filteredRows} cols={[
        { label: 'CRF Number', r: (r) => <span className={mono}>{r.crf}</span> },
        { label: 'Client & Mobile', r: (r) => <><div className="font-medium">{r.name}</div><div className="text-xs text-ink2">{r.mobile}</div></> },
        { label: 'BOX Number', r: (r) => <span className={mono}>{r.boxNumber || r.stb || '—'}</span> },
        { label: 'TV Plan', k: 'plan' }, { label: 'Assigned Employee', k: 'emp' },
        { label: 'Due Amount', r: (r) => <span className="font-semibold tabular-nums">{inr(r.due)}</span> },
        { label: 'Status', r: (r) => <Status v={r.status} /> },
        { label: 'Actions', r: (r) => <ActionLinks view={`${base}/clients/${encodeURIComponent(r.crf)}`} edit={isOwner ? `${base}/clients/${encodeURIComponent(r.crf)}/edit` : null} /> },
      ]} />
      {!loading && filteredRows.length === 0 && (
        <div className="card p-6 text-center text-sm text-ink2">
          {rows.length === 0
            ? (isOwner ? 'No clients registered yet.' : 'No clients are currently assigned to your account. Contact the Admin.')
            : 'No clients match your search or status filter.'}
        </div>
      )}
    </>
  )
}

export function ClientForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const nav = useNavigate()
  const { user } = useAuth()
  const [crf, setCrf] = useState('')
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [boxNumber, setBoxNumber] = useState('')
  const [plan, setPlan] = useState(plans[0].name)
  const [monthlyAmount, setMonthlyAmount] = useState(String(plans[0].price))
  const [dueDate, setDueDate] = useState('2026-12-10')
  const [empId, setEmpId] = useState('')
  const [status, setStatus] = useState('Active')
  const [description, setDescription] = useState('')
  const [initialPassword, setInitialPassword] = useState('')
  const [loadingClient, setLoadingClient] = useState(isEdit)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const { data: empData } = useLiveResource(
    () => (user?.role === 'owner' ? apiFetch('/api/employees') : Promise.resolve({ employees: [] })),
    [user?.role],
    0
  )
  const empList = empData?.employees || []

  useEffect(() => {
    if (!isEdit || user?.role !== 'owner') return
    let active = true
    setLoadingClient(true)
    apiFetch(`/api/clients/${encodeURIComponent(id)}`)
      .then((res) => {
        if (!active || !res?.client) return
        const c = res.client
        setCrf(c.crf || '')
        setName(c.name || '')
        setMobile(c.mobile || '')
        setEmail(c.email || '')
        setAddress(c.address || '')
        setBoxNumber(c.boxNumber || c.stb || '')
        setPlan(c.plan || plans[0].name)
        setMonthlyAmount(String(c.monthlyAmount ?? plans.find((p) => p.name === c.plan)?.price ?? 0))
        setDueDate(c.dueDate || '2026-12-10')
        setStatus(c.status || 'Active')
        setDescription(c.description || '')
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoadingClient(false)
      })
    return () => { active = false }
  }, [id, isEdit, user?.role])

  if (user?.role !== 'owner') {
    return (
      <div className="card flex flex-col items-center gap-3 p-8 text-center">
        <ShieldAlert className="h-8 w-8 text-danger" />
        <h2 className="font-headline text-lg font-semibold">Admin Permission Required</h2>
        <p className="max-w-md text-sm text-ink2">Only the KSR FIBER Owner/Admin can register or edit client records.</p>
        <button className="btn-outline" onClick={() => nav(-1)}>Go Back</button>
      </div>
    )
  }

  const handlePlanChange = (nextPlan) => {
    setPlan(nextPlan)
    const matched = plans.find((p) => p.name === nextPlan)
    if (matched) setMonthlyAmount(String(matched.price))
  }

  const handleSave = async () => {
    setError('')
    setSaving(true)
    try {
      if (isEdit) {
        await apiFetch(`/api/clients/${encodeURIComponent(id)}`, {
          method: 'PUT',
          body: {
            name,
            mobile,
            email,
            address,
            boxNumber,
            plan,
            monthlyAmount: monthlyAmount === '' ? 0 : Number(monthlyAmount),
            dueDate,
            status,
          },
        })
        await apiFetch(`/api/admin/clients/${encodeURIComponent(id)}/description`, {
          method: 'PUT',
          body: { description },
        })
        nav(`/owner/clients/${encodeURIComponent(id)}`)
      } else {
        await apiFetch('/api/clients', {
          method: 'POST',
          body: {
            crf,
            name,
            mobile,
            email,
            address,
            boxNumber,
            plan,
            monthlyAmount: monthlyAmount === '' ? 0 : Number(monthlyAmount),
            dueDate,
            status,
            assignedEmployeeId: empId || undefined,
            description,
            initialPassword: initialPassword || undefined,
          },
        })
        nav('/owner/clients')
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  if (loadingClient) {
    return <div className="card p-6 text-sm text-ink2">Loading client record...</div>
  }

  return (
    <>
      <Head title={isEdit ? `Edit Client — ${name || id}` : 'Add / Edit Client'} sub={isEdit ? 'Update Cable TV connection, BOX Number, and Admin details' : "Create the client's login and Cable TV connection"} />
      {error && <p className="rounded border border-danger/30 bg-danger-bg px-4 py-2.5 text-sm text-danger-fg" role="alert">{error}</p>}
      <Section title="Personal Details"><Grid>
        <Field label="CRF Number (Customer ID)" placeholder="CRF-2026-0000" value={crf} onChange={(e) => setCrf(e.target.value)} readOnly={isEdit} />
        <Field label="Full Name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Mobile Number" type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />
        <Field label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="House No, Street, Area, City" />
        <Field label="Due Date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </Grid></Section>
      {!isEdit && (
        <Section title="Login Details">
          <p className="mb-2 text-xs text-ink2">Initial password must be 10+ characters with upper, lower, number, and special character. It is never shown again after save.</p>
          <Grid>
            <Field label="Username (CRF ID)" value={crf} readOnly />
            <Field label="Initial Password" type="password" value={initialPassword} onChange={(e) => setInitialPassword(e.target.value)} autoComplete="new-password" />
          </Grid>
        </Section>
      )}
      <Section title="TV Connection Details"><Grid>
        <Field label="BOX Number" value={boxNumber} onChange={(e) => setBoxNumber(e.target.value)} placeholder="e.g. STB-7781-A2" />
        <Field label="TV Plan" options={plans.map((p) => p.name)} value={plan} onChange={(e) => handlePlanChange(e.target.value)} />
        <Field label="Monthly Subscription Amount (₹)" type="number" min="0" value={monthlyAmount} onChange={(e) => setMonthlyAmount(e.target.value)} />
        <Field label="Connection Status" options={['Active', 'Inactive', 'Suspended']} value={status} onChange={(e) => setStatus(e.target.value)} />
        {!isEdit && (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Assigned Employee</span>
            <select className="input px-3.5" value={empId} onChange={(e) => setEmpId(e.target.value)}>
              <option value="">Unassigned</option>
              {empList.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.id})</option>)}
            </select>
          </label>
        )}
      </Grid></Section>
      <Section title="Admin Internal Description (Private — Admin Only)">
        <p className="text-xs text-ink2">For internal administrative understanding only. Employees and clients can never view this note.</p>
        <Field
          label="Internal Notes"
          type="textarea"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Customer frequently pays late, special discount approved, two TV connections..."
        />
      </Section>
      <div className="flex justify-end gap-2"><button className="btn-outline" onClick={() => nav(-1)}>Cancel</button><button className="btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Saving...' : isEdit ? 'Update Client' : 'Save Client'}</button></div>
    </>
  )
}

export function ClientProfile() {
  const { id } = useParams()
  const nav = useNavigate()
  const { user } = useAuth()
  const { data, loading, error, refresh } = useLiveResource(
    async () => {
      const [clientRes, payRes] = await Promise.all([
        apiFetch(`/api/clients/${encodeURIComponent(id)}`),
        apiFetch(`/api/payments?crf=${encodeURIComponent(id)}`),
      ])
      return {
        client: clientRes.client,
        dueAdjustments: clientRes.dueAdjustments || [],
        payments: payRes.payments,
      }
    },
    [id, user?.userId]
  )

  const [feedback, setFeedback] = useState(null)
  const [editDueOpen, setEditDueOpen] = useState(false)
  const [newDue, setNewDue] = useState('')
  const [dueReason, setDueReason] = useState('')
  const [dueSaving, setDueSaving] = useState(false)
  const [dueError, setDueError] = useState('')

  const [editClientOpen, setEditClientOpen] = useState(false)
  const [editForm, setEditForm] = useState({
    name: '',
    mobile: '',
    email: '',
    address: '',
    boxNumber: '',
    plan: plans[0].name,
    monthlyAmount: '',
    dueDate: '',
    status: 'Active',
  })
  const [clientSaving, setClientSaving] = useState(false)
  const [clientError, setClientError] = useState('')

  const [noteDraft, setNoteDraft] = useState('')
  const [noteDirty, setNoteDirty] = useState(false)
  const [noteSaving, setNoteSaving] = useState(false)

  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiveReason, setArchiveReason] = useState('')
  const [archiving, setArchiving] = useState(false)
  const [restoring, setRestoring] = useState(false)

  useEffect(() => {
    if (data?.client && !noteDirty && user?.role === 'owner') {
      setNoteDraft(data.client.description || '')
    }
  }, [data?.client, noteDirty, user?.role])

  useEffect(() => {
    setNoteDirty(false)
  }, [id])

  if (error) {
    return (
      <div className="card flex flex-col items-center gap-3 p-8 text-center">
        <ShieldAlert className="h-8 w-8 text-danger" />
        <h2 className="font-headline text-lg font-semibold">Access Denied</h2>
        <p className="max-w-md text-sm text-ink2">{error.message}</p>
        <button className="btn-outline" onClick={() => nav(-1)}>Back to Assigned Clients</button>
      </div>
    )
  }

  if (loading || !data?.client) {
    return <div className="card p-6 text-sm text-ink2">Loading client profile...</div>
  }

  const c = data.client
  const dueAdjustments = data.dueAdjustments || []
  const isOwner = user?.role === 'owner'
  const invoiceTo = isOwner ? '/owner/payments/invoice' : user?.role === 'employee' ? '/employee/payments/invoice' : '/client/invoices'

  const openEditDue = () => {
    setNewDue(String(c.due ?? 0))
    setDueReason('')
    setDueError('')
    setEditDueOpen(true)
  }

  const handleSaveDue = async (e) => {
    e.preventDefault()
    setDueError('')
    setDueSaving(true)
    try {
      const res = await apiFetch(`/api/admin/clients/${encodeURIComponent(c.crf)}/due`, {
        method: 'POST',
        body: { newDue: Number(newDue), reason: dueReason },
      })
      setEditDueOpen(false)
      await refresh()
      setFeedback({
        type: 'success',
        text: `Updated due amount for ${c.name} from ${inr(res.adjustment?.previousDue)} to ${inr(res.adjustment?.newDue)}. Adjustment ${res.adjustment?.adjustmentId} recorded.`,
      })
    } catch (err) {
      setDueError(err.message)
    } finally {
      setDueSaving(false)
    }
  }

  const openEditClient = () => {
    setEditForm({
      name: c.name || '',
      mobile: c.mobile || '',
      email: c.email || '',
      address: c.address || '',
      boxNumber: c.boxNumber || c.stb || '',
      plan: c.plan || plans[0].name,
      monthlyAmount: String(c.monthlyAmount ?? 0),
      dueDate: c.dueDate || '2026-12-10',
      status: c.status || 'Active',
    })
    setClientError('')
    setEditClientOpen(true)
  }

  const handleSaveClient = async (e) => {
    e.preventDefault()
    setClientError('')
    setClientSaving(true)
    try {
      await apiFetch(`/api/clients/${encodeURIComponent(c.crf)}`, {
        method: 'PUT',
        body: {
          ...editForm,
          monthlyAmount: editForm.monthlyAmount === '' ? 0 : Number(editForm.monthlyAmount),
        },
      })
      setEditClientOpen(false)
      await refresh()
      setFeedback({ type: 'success', text: `Updated client details and BOX Number (${editForm.boxNumber || '—'}) for ${editForm.name}.` })
    } catch (err) {
      setClientError(err.message)
    } finally {
      setClientSaving(false)
    }
  }

  const handleToggleSuspend = async () => {
    const nextStatus = c.status === 'Suspended' ? 'Active' : 'Suspended'
    setFeedback(null)
    try {
      await apiFetch(`/api/clients/${encodeURIComponent(c.crf)}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      })
      await refresh()
      setFeedback({ type: 'success', text: `Client ${c.name} status updated to ${nextStatus}.` })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    }
  }

  const handleDeleteClient = async () => {
    setDeleting(true)
    try {
      await apiFetch(`/api/clients/${encodeURIComponent(c.crf)}`, { method: 'DELETE' })
      nav('/owner/clients')
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
      setDeleteOpen(false)
    } finally {
      setDeleting(false)
    }
  }

  const handleSaveDescription = async () => {
    setNoteSaving(true)
    setFeedback(null)
    try {
      await apiFetch(`/api/admin/clients/${encodeURIComponent(c.crf)}/description`, {
        method: 'PUT',
        body: { description: noteDraft },
      })
      setNoteDirty(false)
      await refresh()
      setFeedback({ type: 'success', text: noteDraft.trim() ? 'Admin internal description saved.' : 'Admin internal description cleared.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setNoteSaving(false)
    }
  }

  const handleDeleteDescription = async () => {
    setNoteSaving(true)
    setFeedback(null)
    try {
      await apiFetch(`/api/admin/clients/${encodeURIComponent(c.crf)}/description`, { method: 'DELETE' })
      setNoteDraft('')
      setNoteDirty(false)
      await refresh()
      setFeedback({ type: 'success', text: 'Admin internal description deleted.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setNoteSaving(false)
    }
  }

  const deltaPreview = newDue !== '' && Number.isFinite(Number(newDue)) ? Number(newDue) - Number(c.due || 0) : 0

  return (
    <>
      <Head title={c.name} sub={`${c.crf} • BOX: ${c.boxNumber || c.stb || '—'} • ${c.plan}`}>
        {isOwner && (
          <>
            <button type="button" className="btn-primary" onClick={openEditDue}>
              <Pencil className="h-4 w-4" />Edit Due
            </button>
            <button type="button" className="btn-outline" onClick={openEditClient}>
              <Pencil className="h-4 w-4" />Edit Client / BOX
            </button>
            <button type="button" className="btn-outline" onClick={handleToggleSuspend}>
              {c.status === 'Suspended' ? 'Activate Account' : 'Suspend Account'}
            </button>
            <button type="button" className="btn-outline text-danger" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4" />Delete
            </button>
          </>
        )}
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
          <button type="button" className="text-xs font-semibold underline" onClick={() => setFeedback(null)}>Dismiss</button>
        </div>
      )}

      <Stats items={[
        { label: 'Connection Status', value: c.status, sub: `Assigned: ${c.emp}` },
        { label: 'BOX Number', value: c.boxNumber || c.stb || '—', sub: c.plan },
        { label: 'Monthly Subscription', value: inr(c.monthlyAmount ?? 0), sub: `Due Date: ${c.dueDate || '—'}` },
        { label: 'Current Due Amount', value: inr(c.due), sub: isOwner ? 'Click Edit Due to adjust' : 'Live balance' },
      ]} />

      <Section title="Client Details">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="text-xs font-semibold text-ink2">Client Name</div>
            <div className="mt-1 font-medium text-ink">{c.name}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="text-xs font-semibold text-ink2">Customer ID</div>
            <div className={`mt-1 ${mono}`}>{c.crf}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="text-xs font-semibold text-ink2">Mobile Number</div>
            <div className="mt-1 font-medium">{c.mobile || '—'}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="text-xs font-semibold text-ink2">Address</div>
            <div className="mt-1 text-sm text-ink">{c.address || '—'}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="text-xs font-semibold text-ink2">Monthly Subscription Amount</div>
            <div className="mt-1 font-headline text-base font-semibold tabular-nums">{inr(c.monthlyAmount ?? 0)}</div>
            <div className="text-[11px] text-ink2">{c.plan}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink2">Current Due Amount</span>
              {isOwner && (
                <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={openEditDue}>
                  Edit Due
                </button>
              )}
            </div>
            <div className="mt-1 font-headline text-base font-semibold tabular-nums">{inr(c.due)}</div>
            <div className="text-[11px] text-ink2">Due Date: {c.dueDate || '—'}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink2">BOX Number</span>
              {isOwner && (
                <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={openEditClient}>
                  Edit
                </button>
              )}
            </div>
            <div className={`mt-1 ${mono}`}>{c.boxNumber || c.stb || '—'}</div>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-3.5">
            <div className="text-xs font-semibold text-ink2">Connection Status</div>
            <div className="mt-1.5"><Status v={c.status} /></div>
            <div className="mt-1 text-[11px] text-ink2">Employee: {c.emp}</div>
          </div>
        </div>
      </Section>

      {isOwner && (
        <Section title="Admin Internal Description (Private — Admin Only)">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs text-ink2">
              <Lock className="h-3.5 w-3.5 text-accent" />
              Only Admin can view, create, edit, or delete this description. Hidden from employees and clients.
            </span>
            {c.descriptionUpdatedAt && (
              <span className="text-[11px] text-ink2">
                Last updated by {c.descriptionUpdatedBy || 'Admin'} • {formatTs(c.descriptionUpdatedAt)}
              </span>
            )}
          </div>
          <textarea
            rows={3}
            className="input px-3.5 py-2"
            value={noteDraft}
            onChange={(e) => { setNoteDraft(e.target.value); setNoteDirty(true) }}
            placeholder="Add private administrative notes about this customer..."
          />
          <div className="flex flex-wrap gap-1.5">
            {NOTE_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setNoteDraft((prev) => (prev.trim() ? `${prev.trim()}\n${ex}` : ex))
                  setNoteDirty(true)
                }}
                className="rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] text-ink2 hover:border-accent hover:text-accent"
              >
                + {ex}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {(c.description || noteDraft.trim()) && (
              <button type="button" className="btn-outline text-danger" onClick={handleDeleteDescription} disabled={noteSaving}>
                <Trash2 className="h-4 w-4" />Delete Description
              </button>
            )}
            <button type="button" className="btn-primary" onClick={handleSaveDescription} disabled={noteSaving}>
              <Save className="h-4 w-4" />{noteSaving ? 'Saving...' : 'Save Description'}
            </button>
          </div>
        </Section>
      )}

      <Section title="Payment History">
        <PaymentTable rows={data.payments || []} invoiceTo={invoiceTo} />
      </Section>

      {isOwner && (
        <Section title="Due Amount Adjustment History">
          {dueAdjustments.length === 0 ? (
            <div className="flex items-center gap-2 py-2 text-sm text-ink2">
              <History className="h-4 w-4 text-accent" />
              No manual due adjustments recorded for this client yet.
            </div>
          ) : (
            <Table
              rows={dueAdjustments}
              cols={[
                { label: 'Adjustment ID', r: (r) => <span className={mono}>{r.adjustmentId}</span> },
                { label: 'Previous Due', r: (r) => <span className="tabular-nums">{inr(r.previousDue)}</span> },
                { label: 'Corrected Due', r: (r) => <span className="font-semibold tabular-nums">{inr(r.newDue)}</span> },
                {
                  label: 'Change',
                  r: (r) => {
                    const diff = Number(r.difference ?? (r.newDue - r.previousDue))
                    return (
                      <Badge tone={diff > 0 ? 'warning' : 'success'}>
                        {diff > 0 ? `+${inr(diff)}` : `-${inr(Math.abs(diff))}`}
                      </Badge>
                    )
                  },
                },
                { label: 'Reason', k: 'reason' },
                { label: 'Changed By', k: 'changedByName' },
                { label: 'Date & Time', r: (r) => <span className="text-xs text-ink2">{formatTs(r.changedAt)}</span> },
              ]}
            />
          )}
        </Section>
      )}

      {isOwner && editDueOpen && (
        <Modal title={`Edit Due Amount — ${c.name}`} onClose={() => setEditDueOpen(false)}>
          <form onSubmit={handleSaveDue} className="flex flex-col gap-3">
            <div className="rounded-lg border border-line bg-canvas p-3 text-xs text-ink2">
              <div>Current Due Amount: <strong className="text-sm text-ink">{inr(c.due)}</strong></div>
              <div className="mt-1">Manual adjustments update the due balance and audit history without creating fake payment transactions.</div>
            </div>
            {dueError && <p className="rounded border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger-fg" role="alert">{dueError}</p>}
            <Field
              label="Corrected Due Amount (₹)"
              type="number"
              min="0"
              step="1"
              value={newDue}
              onChange={(e) => setNewDue(e.target.value)}
              required
            />
            {newDue !== '' && Number.isFinite(Number(newDue)) && deltaPreview !== 0 && (
              <div className="text-xs font-medium text-ink2">
                Adjustment: <span className={deltaPreview > 0 ? 'text-warning-fg' : 'text-success-fg'}>
                  {deltaPreview > 0 ? `Increase by ${inr(deltaPreview)}` : `Decrease by ${inr(Math.abs(deltaPreview))}`}
                </span>
              </div>
            )}
            <Field
              label="Reason for Changing Due Amount"
              type="textarea"
              value={dueReason}
              onChange={(e) => setDueReason(e.target.value)}
              placeholder="e.g. Billing correction, waived late fee, previous balance adjustment..."
              required
            />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setEditDueOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={dueSaving}>{dueSaving ? 'Saving...' : 'Save Due Amount'}</button>
            </div>
          </form>
        </Modal>
      )}

      {isOwner && editClientOpen && (
        <Modal title={`Edit Client & BOX Number — ${c.crf}`} onClose={() => setEditClientOpen(false)}>
          <form onSubmit={handleSaveClient} className="flex flex-col gap-3">
            {clientError && <p className="rounded border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger-fg" role="alert">{clientError}</p>}
            <Grid>
              <Field label="Client Name" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required />
              <Field label="Mobile Number" value={editForm.mobile} onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })} />
              <Field label="BOX Number" value={editForm.boxNumber} onChange={(e) => setEditForm({ ...editForm, boxNumber: e.target.value })} />
              <Field label="Connection Status" options={['Active', 'Inactive', 'Suspended']} value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })} />
              <Field
                label="TV Plan"
                options={plans.map((p) => p.name)}
                value={editForm.plan}
                onChange={(e) => {
                  const matched = plans.find((p) => p.name === e.target.value)
                  setEditForm({
                    ...editForm,
                    plan: e.target.value,
                    monthlyAmount: matched ? String(matched.price) : editForm.monthlyAmount,
                  })
                }}
              />
              <Field label="Monthly Subscription (₹)" type="number" min="0" value={editForm.monthlyAmount} onChange={(e) => setEditForm({ ...editForm, monthlyAmount: e.target.value })} />
              <Field label="Due Date" type="date" value={editForm.dueDate} onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })} />
              <Field label="Email" type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
            </Grid>
            <Field label="Address" value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setEditClientOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={clientSaving}>{clientSaving ? 'Saving...' : 'Save Changes'}</button>
            </div>
          </form>
        </Modal>
      )}

      {isOwner && deleteOpen && (
        <Modal title="Confirm Delete Client" onClose={() => setDeleteOpen(false)}>
          <div className="mb-4 flex items-start gap-3 text-sm text-ink2">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <p>Are you sure you want to delete <strong className="text-ink">{c.name}</strong> ({c.crf})? This will revoke employee access and remove the client profile.</p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={() => setDeleteOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary bg-danger hover:bg-danger/90" onClick={handleDeleteClient} disabled={deleting}>
              {deleting ? 'Deleting...' : 'Delete Client'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}

/* ---------- Employees ---------- */
export function Employees() {
  const { data } = useLiveResource(() => apiFetch('/api/employees'), [], 10000)
  const rows = data?.employees || employees
  const totalClients = data?.totalClients ?? rows.reduce((s, e) => s + Number(e.clients || 0), 0)
  const activeAccounts = rows.filter((e) => e.status === 'Active').length
  const onlineAccounts = rows.filter((e) => e.online).length

  return (
    <>
      <Head title="Employee Management" sub="Field collectors, live online status, and zones">
        <Link to="/owner/employees/monitoring" className="btn-outline"><Activity className="h-4 w-4" />Activity Monitor</Link>
        <Link to="/owner/employees/performance" className="btn-outline"><BarChart3 className="h-4 w-4" />Performance</Link>
        <Link to="/owner/employees/assign-clients" className="btn-outline"><UserCheck className="h-4 w-4" />Assign Clients</Link>
        <Link to="/owner/employees/new" className="btn-primary"><Plus className="h-4 w-4" />Add Employee</Link>
      </Head>
      <Stats items={[
        { label: 'Total Employees', value: rows.length },
        { label: 'Active Accounts', value: activeAccounts },
        { label: 'Currently Online', value: onlineAccounts, sub: `${rows.length - onlineAccounts} offline` },
        { label: 'Registered Clients', value: totalClients },
      ]} />
      <Table rows={rows} cols={[
        { label: 'Emp ID', r: (r) => <span className={mono}>{r.id}</span> },
        { label: 'Employee Name', k: 'name' },
        {
          label: 'Online Status',
          r: (r) => (
            <div className="flex flex-col gap-0.5">
              <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                <span className={`h-2 w-2 rounded-full ${r.online ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                {r.online ? 'Online' : 'Offline'}
              </span>
              {r.lastSeenAt && <span className="text-[11px] text-ink2">Seen: {formatTs(r.lastSeenAt)}</span>}
            </div>
          ),
        },
        { label: 'Assigned Zone', k: 'zone' }, { label: 'Mobile', k: 'mobile' },
        { label: 'Assigned Clients', r: (r) => <span className="font-semibold tabular-nums">{r.assignedClientCount ?? r.clients}</span> },
        { label: 'Collection', r: (r) => <span className="tabular-nums">{inr(r.coll)}</span> },
        { label: 'Status', r: (r) => <Status v={r.displayAccountStatus || r.status} /> },
        {
          label: 'Actions',
          r: (r) => (
            <div className="flex gap-1">
              <Link to={`/owner/employees/monitoring?employeeId=${encodeURIComponent(r.id)}`} className="btn-outline px-2.5 py-1.5" aria-label={`Activity history for ${r.name}`} title="View Activity & Controls">
                <Activity className="h-4 w-4" />
              </Link>
              <Link to={`/owner/employees/assign-clients?employeeId=${encodeURIComponent(r.id)}`} className="btn-outline px-2.5 py-1.5" aria-label={`Assign clients to ${r.name}`} title="Assign Clients">
                <UserCheck className="h-4 w-4" />
              </Link>
              <ActionLinks view="/owner/employees/new" edit="/owner/employees/new" />
            </div>
          ),
        },
      ]} />
    </>
  )
}

export function EmployeeForm() {
  const nav = useNavigate()
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [zone, setZone] = useState('')
  const [username, setUsername] = useState('')
  const [initialPassword, setInitialPassword] = useState('')
  const [status, setStatus] = useState('Active')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setError('')
    setSaving(true)
    try {
      await apiFetch('/api/employees', {
        method: 'POST',
        body: { id, name, mobile, zone, username, status, initialPassword: initialPassword || undefined },
      })
      nav('/owner/employees')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Head title="Add Employee"><Link to="/owner/employees" className="btn-outline">View All Employees</Link></Head>
      {error && <p className="rounded border border-danger/30 bg-danger-bg px-4 py-2.5 text-sm text-danger-fg" role="alert">{error}</p>}
      <Section title="Employee Details"><Grid>
        <Field label="Employee ID" placeholder="EMP-005" value={id} onChange={(e) => setId(e.target.value)} />
        <Field label="Full Name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Mobile Number" type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />
        <Field label="Email Address" type="email" />
        <Field label="Assigned Collection Zone / Area" value={zone} onChange={(e) => setZone(e.target.value)} />
      </Grid></Section>
      <Section title="Login Credentials">
        <p className="mb-2 text-xs text-ink2">Initial password must be 10+ characters with upper, lower, number, and special character. It is never returned by the API.</p>
        <Grid>
          <Field label="Username" placeholder="emp.name" value={username} onChange={(e) => setUsername(e.target.value)} />
          <Field label="Initial Password" type="password" value={initialPassword} onChange={(e) => setInitialPassword(e.target.value)} autoComplete="new-password" />
        </Grid>
      </Section>
      <Section title="Permissions & Account Status"><Field label="Account Status" options={['Active', 'Suspended']} value={status} onChange={(e) => setStatus(e.target.value)} /></Section>
      <div className="flex justify-end gap-2"><button className="btn-outline" onClick={() => nav(-1)}>Cancel</button><button className="btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Saving...' : 'Save Employee'}</button></div>
    </>
  )
}

/* ---------- Payments ---------- */
function PaymentTable({ rows, invoiceTo = '/owner/payments/invoice' }) {
  return (
    <Table rows={rows} cols={[
      { label: 'Invoice / Receipt', r: (r) => <><div className={mono}>{r.inv}</div>{r.receiptNumber && <div className={`text-xs text-success-fg ${mono}`}>{r.receiptNumber}</div>}</> },
      { label: 'CRF & Client', r: (r) => <><div className="font-medium">{r.name}</div><div className={`${mono} text-ink2`}>{r.crf}</div></> },
      { label: 'Date', k: 'date' }, { label: 'Method', k: 'method' },
      { label: 'Paid', r: (r) => <span className="tabular-nums">{inr(r.paid)}</span> },
      { label: 'Pending Bal', r: (r) => <span className="tabular-nums">{inr(r.bal)}</span> },
      { label: 'Status', r: (r) => <Status v={r.status} /> },
      {
        label: 'Receipt',
        r: (r) =>
          r.verificationStatus === 'Verified' && r.receiptNumber ? (
            <Link to={`${invoiceTo}?inv=${encodeURIComponent(r.inv)}`} className="btn-outline px-2.5 py-1.5" title="View Digital Receipt">
              <Download className="h-4 w-4" />
            </Link>
          ) : (
            <span className="text-xs text-ink2">{r.verificationStatus || 'Pending'}</span>
          ),
      },
    ]} />
  )
}
export function Payments({ invoiceTo }) {
  const { user } = useAuth()
  const { data } = useLiveResource(() => apiFetch('/api/payments'), [user?.userId])
  return (<><Head title="Payment History" sub="All payment records and verified receipts" /><PaymentTable rows={data?.payments || []} invoiceTo={invoiceTo} /></>)
}

export function CollectPayment() {
  const { user } = useAuth()
  const { data, refresh } = useLiveResource(() => apiFetch('/api/clients'), [user?.userId])
  const assignedClients = data?.clients || []
  const [selectedCrf, setSelectedCrf] = useState('')
  const [plan, setPlan] = useState(plans[0].name)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('Cash')
  const [refNo, setRefNo] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [lastInv, setLastInv] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitKey, setSubmitKey] = useState('')

  const activeCrf = assignedClients.some((c) => c.crf === selectedCrf) ? selectedCrf : (assignedClients[0]?.crf || '')
  const currentClient = assignedClients.find((c) => c.crf === activeCrf)
  useEffect(() => { setSubmitKey('') }, [activeCrf, plan, amount, method, refNo])

  const recordPayment = async () => {
    if (submitting) return
    setFeedback(null)
    setLastInv('')
    const idempotencyKey = submitKey || (globalThis.crypto?.randomUUID?.() || `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    if (!submitKey) setSubmitKey(idempotencyKey)
    setSubmitting(true)
    try {
      const res = await apiFetch('/api/payments', {
        method: 'POST',
        body: { crf: activeCrf, plan, amount: Number(amount || currentClient?.due || 0), method, refNo },
        idempotencyKey,
      })
      setAmount('')
      setRefNo('')
      setLastInv(res.payment?.inv || '')
      setSubmitKey('')
      await refresh()
      setFeedback({
        type: 'success',
        text: `Payment recorded for ${currentClient?.name || activeCrf}. Digital Receipt ${res.payment?.receiptNumber || ''} generated.`,
      })
    } catch (err) {
      // Keep same idempotency key for retry of the same logical operation.
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const receiptBase = user?.role === 'owner' ? '/owner/payments/invoice' : '/employee/payments/invoice'

  return (
    <>
      <Head title="Payment Collection">
        <Link to="/employee/clients" className="btn-outline">View Assigned Clients</Link>
        {lastInv && <Link to={`${receiptBase}?inv=${encodeURIComponent(lastInv)}`} className="btn-outline">View Digital Receipt</Link>}
      </Head>
      {feedback && (
        <div role="alert" className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm ${feedback.type === 'error' ? 'border-danger/30 bg-danger-bg text-danger-fg' : 'border-success/30 bg-success-bg text-success-fg'}`}>
          <span>{feedback.text}</span>
          {lastInv && <Link to={`${receiptBase}?inv=${encodeURIComponent(lastInv)}`} className="text-xs font-semibold underline">Open Receipt</Link>}
        </div>
      )}
      {assignedClients.length === 0 ? (
        <div className="card p-6 text-center text-sm text-ink2">No clients are currently assigned to you. Contact the Admin to assign clients before collecting payments.</div>
      ) : (
        <>
          <Section title="Client Details"><Grid>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">Client</span>
              <select className="input px-3.5" value={activeCrf} onChange={(e) => setSelectedCrf(e.target.value)}>
                {assignedClients.map((c) => <option key={c.crf} value={c.crf}>{`${c.crf} – ${c.name}`}</option>)}
              </select>
            </label>
            <Field label="Outstanding Amount" value={inr(currentClient?.due || 0)} readOnly />
          </Grid></Section>
          <Section title="Payment Details"><Grid>
            <Field label="Year" options={['2026', '2027']} /><Field label="Month" options={['November', 'December']} />
            <Field label="TV Plan" options={plans.map((p) => p.name)} value={plan} onChange={(e) => setPlan(e.target.value)} />
            <Field label="Payment Amount (₹)" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(currentClient?.due || 299)} />
            <Field label="Payment Method" options={['Cash', 'UPI', 'QR']} value={method} onChange={(e) => setMethod(e.target.value)} />
            <Field label="UPI / Transaction Reference Number" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
          </Grid></Section>
          <div className="flex justify-end"><button className="btn-primary" onClick={recordPayment} disabled={submitting}>{submitting ? 'Recording...' : 'Record Payment'}</button></div>
        </>
      )}
    </>
  )
}

export function Verification() {
  const { data, loading, refresh } = useLiveResource(() => apiFetch('/api/admin/verifications'), [], 0)
  const [busyInv, setBusyInv] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [decisionKeys, setDecisionKeys] = useState({})

  const queue = data?.queue || []
  const hist = data?.history || []

  const decide = async (r, decision) => {
    if (busyInv) return
    setBusyInv(r.inv)
    setFeedback(null)
    const keyName = `${r.inv}:${decision}`
    const idempotencyKey = decisionKeys[keyName] || (globalThis.crypto?.randomUUID?.() || `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    if (!decisionKeys[keyName]) setDecisionKeys((m) => ({ ...m, [keyName]: idempotencyKey }))
    try {
      const res = await apiFetch(`/api/admin/verifications/${encodeURIComponent(r.inv)}/decide`, {
        method: 'POST',
        body: { decision },
        idempotencyKey,
      })
      await refresh()
      setDecisionKeys((m) => {
        const next = { ...m }
        delete next[keyName]
        return next
      })
      setFeedback({
        type: 'success',
        text:
          decision === 'Approved'
            ? `Verified ${r.inv} and issued Digital Receipt ${res.payment?.receiptNumber}.`
            : `Rejected ${r.inv}. No receipt was generated and amount is excluded from revenue.`,
      })
    } catch (err) {
      // Keep same idempotency key for retry of the same logical decision.
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setBusyInv('')
    }
  }

  return (
    <>
      <Head title="Payment Verification" sub={`Pending Queue (${queue.length})`}>
        <Link to="/owner/payments/invoice" className="btn-outline">Receipt History</Link>
      </Head>
      {feedback && (
        <div role="alert" className={`rounded-lg border px-4 py-3 text-sm ${feedback.type === 'error' ? 'border-danger/30 bg-danger-bg text-danger-fg' : 'border-success/30 bg-success-bg text-success-fg'}`}>
          {feedback.text}
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {queue.map((r) => (
          <div key={r.inv} className="card flex flex-col gap-3 p-4">
            <div className="flex justify-between"><span className={mono}>{r.crf}</span><span className="font-semibold tabular-nums">{inr(r.paid)}</span></div>
            <div className="text-sm font-medium">{r.name}</div>
            <div className={`${mono} text-ink2`}>{r.method}{r.transactionId ? ` • ${r.transactionId}` : ''}</div>
            <div className="text-xs text-ink2">{r.inv} • {r.billingMonth}</div>
            <div className="flex gap-2">
              <button className="btn-primary flex-1" onClick={() => decide(r, 'Approved')} disabled={busyInv === r.inv}><Check className="h-4 w-4" />Approve</button>
              <button className="btn-outline flex-1 text-danger" onClick={() => decide(r, 'Rejected')} disabled={busyInv === r.inv}><X className="h-4 w-4" />Reject</button>
            </div>
          </div>
        ))}
        {!loading && !queue.length && <p className="text-sm text-ink2">All payment verification requests have been processed.</p>}
      </div>
      <h3 className="font-headline text-base font-semibold">Verification &amp; Receipt History</h3>
      <Table rows={hist} cols={[
        { label: 'Invoice / Receipt', r: (r) => <><div className={mono}>{r.inv}</div>{r.receiptNumber && <div className={`text-xs text-success-fg ${mono}`}>{r.receiptNumber}</div>}</> },
        { label: 'CRF Number', r: (r) => <span className={mono}>{r.crf}</span> },
        { label: 'Client', k: 'name' },
        { label: 'Amount', r: (r) => inr(r.paid) },
        { label: 'Decision', r: (r) => <Status v={r.verificationStatus === 'Verified' ? 'Approved' : 'Rejected'} /> },
        { label: 'Notes / Reason', r: (r) => r.notes || '—' },
        { label: 'Verified By', r: (r) => r.verifiedBy || '—' },
        {
          label: 'Receipt',
          r: (r) =>
            r.receiptNumber ? (
              <Link to={`/owner/payments/invoice?inv=${encodeURIComponent(r.inv)}`} className="btn-outline px-2.5 py-1 text-xs">View</Link>
            ) : (
              <span className="text-xs text-ink2">—</span>
            ),
        },
      ]} />
    </>
  )
}

/* ---------- Plans, complaints, notifications, reports ---------- */
export function Plans() {
  return (
    <>
      <Head title="TV Plan Management"><button className="btn-primary"><Plus className="h-4 w-4" />Add Plan</button></Head>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {plans.map((p) => (
          <div key={p.name} className="card flex flex-col gap-3 p-5">
            <h3 className="font-headline text-base font-semibold">{p.name}</h3>
            <Field label="Plan Name" defaultValue={p.name} /><Field label="Price (₹)" type="number" defaultValue={p.price} />
            <Field label="Validity" defaultValue={p.validity} /><Field label="Description" type="textarea" defaultValue={p.desc} />
            <div className="flex gap-2"><button className="btn-primary flex-1">Save</button><button className="btn-outline flex-1 text-danger">Deactivate</button></div>
          </div>
        ))}
      </div>
    </>
  )
}

export function Complaints() {
  const { user } = useAuth()
  const { data } = useLiveResource(() => apiFetch('/api/complaints'), [user?.userId])
  const rows = data?.complaints || []
  return (
    <>
      <Head title="Complaint Management" sub="Track and assign client complaints" />
      <Table rows={rows} cols={[
        { label: 'Complaint ID', r: (r) => <span className={mono}>{r.id}</span> },
        { label: 'Client & CRF', r: (r) => <><div className="font-medium">{r.client}</div><div className={`${mono} text-ink2`}>{r.crf}</div></> },
        { label: 'Type & Description', r: (r) => <><div className="font-medium">{r.type}</div><div className="text-xs text-ink2">{r.desc}</div></> },
        { label: 'Assigned To', k: 'to' }, { label: 'Status', r: (r) => <Status v={r.status} /> },
        { label: 'Actions', r: () => <button className="btn-outline px-3 py-1.5">Update</button> },
      ]} />
    </>
  )
}

export function Notifications() {
  const items = [{ t: 'Cable renewal reminder sent to 214 clients', d: 'Today, 10:30 AM' }, { t: 'Maintenance notice: Anna Nagar zone, Sunday 6–8 AM', d: 'Yesterday' }, { t: 'New plan "HD Family Pack" announced', d: '28 Nov 2026' }]
  return (
    <>
      <Head title="Notifications & Global Messages">
        <Link to="/owner/reminders" className="btn-primary"><BellRing className="h-4 w-4" />Automatic Due Reminders</Link>
        <button className="btn-outline">Mark All as Read</button>
      </Head>
      <Section title="Broadcast Global Announcement (Owner)">
        <Field label="Title" /><Field label="Message" type="textarea" />
        <div><button className="btn-primary"><Send className="h-4 w-4" />Publish Announcement</button></div>
      </Section>
      <Section title="Notification History">
        {items.map((n) => <div key={n.t} className="flex justify-between gap-3 border-t border-line pt-3 text-sm first:border-0 first:pt-0"><span>{n.t}</span><span className="shrink-0 text-xs text-ink2">{n.d}</span></div>)}
      </Section>
    </>
  )
}

export function Reports() {
  const [mode, setMode] = useState('daily')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [method, setMethod] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [report, setReport] = useState(null)
  const [empList, setEmpList] = useState([])
  const [pendingSearch, setPendingSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState('')

  const loadCollections = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ mode, date })
      if (from) params.set('from', from)
      if (to) params.set('to', to)
      if (employeeId) params.set('employeeId', employeeId)
      if (method) params.set('method', method)

      const [rep, emps] = await Promise.all([
        apiFetch(`/api/admin/reports/collections?${params.toString()}`),
        apiFetch('/api/employees'),
      ])
      setReport(rep)
      setEmpList(emps.employees || [])
    } finally {
      setLoading(false)
    }
  }, [mode, date, from, to, employeeId, method])

  useEffect(() => {
    loadCollections()
  }, [loadCollections])

  const summary = report?.summary || {
    todayTotal: 0,
    todayCash: 0,
    todayUpi: 0,
    todayOther: 0,
    periodTotal: 0,
    periodCash: 0,
    periodUpi: 0,
    periodOther: 0,
    customersPaid: 0,
    totalPendingPayments: 0,
    totalPendingAmount: 0,
  }
  const transactions = (report?.transactions || []).filter((t) => !statusFilter || t.status === statusFilter)
  const pendingClients = (report?.pendingClients || []).filter((c) => {
    const q = pendingSearch.trim().toLowerCase()
    if (!q) return true
    return [c.crf, c.name, c.mobile, c.boxNumber, c.stb, c.plan].some((v) => String(v || '').toLowerCase().includes(q))
  })
  const trend = report?.trend || []
  const maxTrend = Math.max(1, ...trend.map((t) => Number(t.total || 0)))

  const handleExport = async (type, format) => {
    setExporting(`${type}-${format}`)
    try {
      if (type === 'customers') {
        const res = await apiFetch('/api/clients')
        const rows = res.clients || []
        const cols = [
          { header: 'CRF Number', key: 'crf', width: 16 },
          { header: 'Client Name', key: 'name', width: 22 },
          { header: 'Mobile', key: 'mobile', width: 15 },
          { header: 'BOX Number', key: 'boxNumber', accessor: (r) => r.boxNumber || r.stb || '', width: 16 },
          { header: 'TV Plan', key: 'plan', width: 20 },
          { header: 'Assigned Employee', key: 'emp', width: 22 },
          { header: 'Status', key: 'status', width: 12 },
          { header: 'Pending Due', key: 'due', width: 14 },
        ]
        if (format === 'xlsx') exportToExcel({ filename: 'ksr-fiber-customers.xlsx', title: 'Customer List Report', columns: cols, rows })
        else exportToPdf({ filename: 'ksr-fiber-customers.pdf', title: 'Customer List Report', columns: cols, rows })
      } else if (type === 'daily' || type === 'monthly') {
        const targetMode = type === 'daily' ? 'daily' : 'monthly'
        const params = new URLSearchParams({ mode: targetMode, date })
        if (from) params.set('from', from)
        if (to) params.set('to', to)
        if (employeeId) params.set('employeeId', employeeId)
        if (method) params.set('method', method)
        const rep = await apiFetch(`/api/admin/reports/collections?${params.toString()}`)
        const rows = (rep.transactions || []).filter((t) => !statusFilter || t.status === statusFilter)
        const cols = [
          { header: 'Receipt No', key: 'receiptNumber', width: 16 },
          { header: 'Invoice', key: 'inv', width: 16 },
          { header: 'CRF Number', key: 'crf', width: 16 },
          { header: 'Client Name', key: 'name', width: 22 },
          { header: 'Date', key: 'date', width: 14 },
          { header: 'Method', key: 'method', width: 12 },
          { header: 'Amount Paid', key: 'paid', width: 14 },
          { header: 'Status', key: 'status', width: 12 },
          { header: 'Collector', key: 'employeeName', width: 18 },
        ]
        const total = rows.reduce((s, r) => s + Number(r.paid || 0), 0)
        const title = type === 'daily' ? 'Daily Collection Report' : 'Monthly Collection Report'
        const subtitle = `Range: ${rep.rangeStart} to ${rep.rangeEnd} • Verified Payments Only`
        if (format === 'xlsx') {
          exportToExcel({ filename: `ksr-fiber-${type}-collection.xlsx`, title, subtitle, columns: cols, rows, totalsRow: ['TOTAL', '', '', '', '', '', total, '', ''] })
        } else {
          exportToPdf({ filename: `ksr-fiber-${type}-collection.pdf`, title, subtitle, columns: cols, rows, summaryLines: [`Total Verified Collection: Rs. ${total.toLocaleString('en-IN')}`] })
        }
      } else if (type === 'pending') {
        const rows = report?.pendingClients || []
        const cols = [
          { header: 'CRF Number', key: 'crf', width: 16 },
          { header: 'Client Name', key: 'name', width: 22 },
          { header: 'BOX Number', key: 'boxNumber', accessor: (r) => r.boxNumber || r.stb || '', width: 16 },
          { header: 'Mobile', key: 'mobile', width: 15 },
          { header: 'TV Plan', key: 'plan', width: 20 },
          { header: 'Due Date', key: 'dueDate', width: 14 },
          { header: 'Pending Amount', key: 'due', width: 16 },
          { header: 'Status', key: 'status', width: 12 },
        ]
        const total = rows.reduce((s, r) => s + Number(r.due || 0), 0)
        if (format === 'xlsx') exportToExcel({ filename: 'ksr-fiber-pending-payments.xlsx', title: 'Pending Payment Report', columns: cols, rows, totalsRow: ['TOTAL', '', '', '', '', '', total, ''] })
        else exportToPdf({ filename: 'ksr-fiber-pending-payments.pdf', title: 'Pending Payment Report', columns: cols, rows, summaryLines: [`Total Pending Amount: Rs. ${total.toLocaleString('en-IN')}`] })
      } else if (type === 'performance') {
        const params = new URLSearchParams()
        if (from) params.set('from', from)
        if (to) params.set('to', to)
        if (employeeId) params.set('employeeId', employeeId)
        const perf = await apiFetch(`/api/admin/reports/employee-performance?${params.toString()}`)
        const rows = perf.employees || []
        const cols = [
          { header: 'Emp ID', key: 'employeeId', width: 12 },
          { header: 'Employee', key: 'employeeName', width: 20 },
          { header: 'Assigned', key: 'assignedCustomers', width: 12 },
          { header: "Today's Coll", key: 'todayCollection', width: 15 },
          { header: 'Monthly Coll', key: 'monthlyCollection', width: 15 },
          { header: 'Total Coll', key: 'totalCollections', width: 15 },
          { header: 'Pending Clients', key: 'pendingCustomerCount', width: 15 },
          { header: 'Verified Txns', key: 'successfulPaymentCount', width: 15 },
        ]
        if (format === 'xlsx') exportToExcel({ filename: 'ksr-fiber-employee-performance.xlsx', title: 'Employee Performance Report', columns: cols, rows })
        else exportToPdf({ filename: 'ksr-fiber-employee-performance.pdf', title: 'Employee Performance Report', columns: cols, rows })
      } else if (type === 'expenses') {
        const expRes = await apiFetch('/api/admin/expenses?status=active')
        const rows = (expRes.expenses || []).filter((r) => r.status !== 'Voided')
        const cols = [
          { header: 'Expense ID', key: 'expenseId', width: 14 },
          { header: 'Title', key: 'title', width: 22 },
          { header: 'Category', key: 'category', width: 18 },
          { header: 'Amount', key: 'amount', width: 14 },
          { header: 'Date', key: 'date', width: 14 },
          { header: 'Method', key: 'paymentMethod', width: 14 },
          { header: 'Status', key: 'status', width: 12 },
          { header: 'Added By', key: 'addedBy', width: 16 },
        ]
        const total = rows.reduce((s, r) => s + Number(r.amount || 0), 0)
        if (format === 'xlsx') exportToExcel({ filename: 'ksr-fiber-expenses.xlsx', title: 'Expense Report (Active Only)', columns: cols, rows, totalsRow: ['TOTAL', '', '', total, '', '', '', ''] })
        else exportToPdf({ filename: 'ksr-fiber-expenses.pdf', title: 'Expense Report (Active Only)', columns: cols, rows, summaryLines: [`Active Expenses Total (voided excluded): Rs. ${total.toLocaleString('en-IN')}`] })
      } else if (type === 'pnl') {
        const pnl = await apiFetch(`/api/admin/profit-loss?month=${encodeURIComponent(date.slice(0, 7))}`)
        const ps = pnl.summary
        const rows = [
          { metric: 'Total Verified Revenue', overall: ps.totalVerifiedRevenue, monthly: ps.monthlyVerifiedRevenue },
          { metric: 'Total Billed Revenue (excl. Rejected)', overall: ps.totalBilledRevenue, monthly: ps.monthlyBilledRevenue },
          { metric: 'Total Expenses', overall: ps.totalExpenses, monthly: ps.monthlyExpenses },
          { metric: 'Net Operating Balance', overall: ps.netOperatingBalance, monthly: ps.monthlyNetOperatingBalance },
        ]
        const cols = [
          { header: 'Metric', key: 'metric', width: 40 },
          { header: 'Overall', key: 'overall', width: 18 },
          { header: `Month (${pnl.month})`, key: 'monthly', width: 18 },
        ]
        if (format === 'xlsx') exportToExcel({ filename: 'ksr-fiber-profit-loss.xlsx', title: 'Profit and Loss Report', columns: cols, rows })
        else exportToPdf({ filename: 'ksr-fiber-profit-loss.pdf', title: 'Profit and Loss Report', columns: cols, rows })
      }
    } finally {
      setExporting('')
    }
  }

  return (
    <>
      <Head title="Collection Reports & Export Center" sub="Verified collections only • Daily, Weekly, and Monthly analytics">
        <Link to="/owner/employees/performance" className="btn-outline"><BarChart3 className="h-4 w-4" />Employee Performance</Link>
        <Link to="/owner/expenses" className="btn-outline"><Wallet className="h-4 w-4" />Expenses &amp; P&amp;L</Link>
        <Link to="/owner/reminders" className="btn-outline"><BellRing className="h-4 w-4" />Due Reminders</Link>
        <button className="btn-outline" onClick={() => window.print()}><Printer className="h-4 w-4" />Print</button>
      </Head>

      <Stats items={[
        { label: mode === 'daily' ? "Today's Total Collection" : `${mode.charAt(0).toUpperCase() + mode.slice(1)} Collection`, value: inr(summary.periodTotal), sub: `${summary.customersPaid} customers paid` },
        { label: 'Cash Collection', value: inr(summary.periodCash), sub: `Today: ${inr(summary.todayCash)}` },
        { label: 'UPI Collection', value: inr(summary.periodUpi), sub: `Today: ${inr(summary.todayUpi)}` },
        { label: 'Other Methods & Pending', value: inr(summary.periodOther), sub: `Pending (${summary.totalPendingPayments}): ${inr(summary.totalPendingAmount)}` },
      ]} />

      <Section title="Report Filters & Period">
        <div className="flex flex-wrap gap-2">
          {['daily', 'weekly', 'monthly'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => { setMode(m); setFrom(''); setTo('') }}
              className={mode === m ? 'btn-primary px-4 py-1.5 text-xs capitalize' : 'btn-outline px-4 py-1.5 text-xs capitalize'}
            >
              {m} Report
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Field label="Anchor Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label="From Date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Field label="To Date" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Employee</span>
            <select className="input px-3" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All Employees</option>
              {empList.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Method</span>
            <select className="input px-3" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">All Methods</option>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="QR">QR</option>
              <option value="Other">Other</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Payment Status</span>
            <select className="input px-3" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Verified</option>
              <option value="Paid">Paid</option>
              <option value="Partial">Partial</option>
            </select>
          </label>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Collection Trend Chart">
          {trend.length === 0 ? (
            <p className="text-sm text-ink2">No verified transactions in this period.</p>
          ) : (
            <div className="flex h-44 items-end gap-3 pt-4">
              {trend.map((t) => (
                <div key={t.isoDate} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[10px] font-semibold tabular-nums text-ink2">{t.total > 0 ? inr(t.total) : '—'}</span>
                  <div className="w-full rounded-t bg-accent" style={{ height: `${Math.max(4, Math.round((t.total / maxTrend) * 100))}%` }} />
                  <span className="text-[11px] text-ink2">{t.label}</span>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Excel & PDF Export Center">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {[
              { key: 'customers', label: 'Customer List' },
              { key: 'daily', label: 'Daily Collection Report' },
              { key: 'monthly', label: 'Monthly Collection Report' },
              { key: 'pending', label: 'Pending Payment Report' },
              { key: 'performance', label: 'Employee Performance Report' },
              { key: 'expenses', label: 'Expense Report' },
              { key: 'pnl', label: 'Profit and Loss Report' },
            ].map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-2 rounded border border-line bg-canvas px-3 py-2">
                <span className="text-xs font-semibold">{item.label}</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="btn-outline px-2 py-1 text-[11px]"
                    disabled={Boolean(exporting)}
                    onClick={() => handleExport(item.key, 'xlsx')}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />XLSX
                  </button>
                  <button
                    type="button"
                    className="btn-primary px-2 py-1 text-[11px]"
                    disabled={Boolean(exporting)}
                    onClick={() => handleExport(item.key, 'pdf')}
                  >
                    <Download className="h-3.5 w-3.5" />PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Section>
      </div>

      <Section title="Employee-wise Collection Summary">
        <Table rows={report?.employeeWise || []} cols={[
          { label: 'Emp ID', r: (r) => <span className={mono}>{r.employeeId}</span> },
          { label: 'Employee', k: 'employeeName' },
          { label: 'Zone', k: 'zone' },
          { label: 'Customers Paid', k: 'customersPaid' },
          { label: 'Cash', r: (r) => inr(r.cash) },
          { label: 'UPI', r: (r) => inr(r.upi) },
          { label: 'Other', r: (r) => inr(r.other) },
          { label: 'Total Verified', r: (r) => <span className="font-semibold tabular-nums">{inr(r.total)}</span> },
        ]} />
      </Section>

      <Section title={`Pending Due Customers (${pendingClients.length})`}>
        <div className="relative flex max-w-md items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
          <input
            type="search"
            className="input pl-10 pr-3.5"
            value={pendingSearch}
            onChange={(e) => setPendingSearch(e.target.value)}
            placeholder="Search pending customers by CRF, name, mobile, BOX Number..."
          />
        </div>
        {pendingClients.length === 0 ? (
          <p className="text-sm text-ink2">No pending due customers match your filter.</p>
        ) : (
          <Table rows={pendingClients} cols={[
            { label: 'CRF Number', r: (r) => <Link to={`/owner/clients/${encodeURIComponent(r.crf)}`} className={`${mono} text-accent hover:underline`}>{r.crf}</Link> },
            { label: 'Client Name', k: 'name' },
            { label: 'BOX Number', r: (r) => <span className={mono}>{r.boxNumber || r.stb || '—'}</span> },
            { label: 'Mobile', k: 'mobile' },
            { label: 'TV Plan', k: 'plan' },
            { label: 'Due Date', r: (r) => <span className={mono}>{r.dueDate || '—'}</span> },
            { label: 'Current Due', r: (r) => <span className="font-semibold tabular-nums">{inr(r.due)}</span> },
            { label: 'Status', r: (r) => <Status v={r.status} /> },
          ]} />
        )}
      </Section>

      <Section title={`Verified Collection Transactions (${transactions.length})`}>
        {loading ? (
          <p className="text-sm text-ink2">Loading collection records...</p>
        ) : transactions.length === 0 ? (
          <p className="text-sm text-ink2">No verified collections found for the selected filters.</p>
        ) : (
          <Table rows={transactions} cols={[
            { label: 'Receipt No', r: (r) => <span className={mono}>{r.receiptNumber}</span> },
            { label: 'CRF & Client', r: (r) => <><div className="font-medium">{r.name}</div><div className={`${mono} text-ink2`}>{r.crf}</div></> },
            { label: 'Date', k: 'date' },
            { label: 'Method', k: 'method' },
            { label: 'Collected By', k: 'employeeName' },
            { label: 'Paid', r: (r) => inr(r.paid) },
            { label: 'Status', r: (r) => <Status v={r.status} /> },
          ]} />
        )}
      </Section>
    </>
  )
}

/* ---------- Settings & profile ---------- */
export function QrUpi() {
  return (
    <>
      <Head title="QR Code & UPI Management" sub="Upload, preview, replace, and publish the payment QR code for all clients" />
      <AdminPaymentQrManager />
    </>
  )
}

export function Profile() {
  const { user, changePassword } = useAuth()
  const nav = useNavigate()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pwError, setPwError] = useState('')
  const [pwSuccess, setPwSuccess] = useState('')
  const [savingPw, setSavingPw] = useState(false)

  const handlePasswordUpdate = async () => {
    setPwError('')
    setPwSuccess('')
    if (!currentPassword || !newPassword) {
      setPwError('Current and new passwords are required.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation do not match.')
      return
    }
    setSavingPw(true)
    try {
      const res = await changePassword(currentPassword, newPassword)
      if (!res.ok) {
        setPwError(res.error || 'Password update failed.')
        return
      }
      setPwSuccess('Password updated. Please sign in again.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setTimeout(() => nav('/login'), 800)
    } finally {
      setSavingPw(false)
    }
  }

  return (
    <>
      <Head title="Profile & Change Password" />
      <Section title="Profile Details">
        <Grid>
          <Field label="Full Name" value={user?.name || ''} readOnly />
          <Field label="Username" value={user?.username || ''} readOnly />
          <Field label="Role" value={user?.role || ''} readOnly />
        </Grid>
      </Section>
      <Section title="Change Password">
        <p className="mb-2 text-xs text-ink2">New password must be 10–128 characters with upper, lower, number, and special character. Other sessions are revoked after a successful change.</p>
        {pwError && <p className="mb-2 text-sm text-danger" role="alert">{pwError}</p>}
        {pwSuccess && <p className="mb-2 text-sm text-success-fg" role="status">{pwSuccess}</p>}
        <Grid>
          <Field label="Current Password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          <span />
          <Field label="New Password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
          <Field label="Confirm New Password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
        </Grid>
        <div><button className="btn-primary" onClick={handlePasswordUpdate} disabled={savingPw}>{savingPw ? 'Updating...' : 'Update Password'}</button></div>
      </Section>
    </>
  )
}

export function Invoice() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const invParam = searchParams.get('inv') || searchParams.get('receipt') || ''
  const { data, loading, error } = useLiveResource(() => apiFetch('/api/receipts'), [user?.userId], 0)

  const receipts = data?.receipts || []
  const active = (invParam ? receipts.find((r) => r.inv === invParam || r.receiptNumber === invParam) : receipts[0]) || null

  const shareWhatsApp = (r) => {
    const text = [
      `KSR FIBER — Digital Payment Receipt`,
      `Receipt No: ${r.receiptNumber}`,
      `Customer: ${r.customerName} (${r.crf})`,
      `BOX Number: ${r.boxNumber || r.connectionNumber}`,
      `Billing Month: ${r.billingMonth}`,
      `Amount Paid: ${inr(r.amountPaid)} (${r.method})`,
      r.transactionId ? `Transaction ID: ${r.transactionId}` : null,
      `Remaining Balance: ${inr(r.remainingBalance)}`,
      `Status: ${r.paymentStatus}`,
    ].filter(Boolean).join('\n')
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  }

  return (
    <>
      <Head title="Digital Payment Receipt" sub="Issued automatically after payment verification">
        {active && (
          <>
            <button className="btn-outline" onClick={() => shareWhatsApp(active)}><Share2 className="h-4 w-4" />Share WhatsApp</button>
            <button className="btn-outline" onClick={() => window.print()}><Printer className="h-4 w-4" />Print</button>
            <button className="btn-primary" onClick={() => downloadReceiptPdf(active)}><Download className="h-4 w-4" />Download PDF</button>
          </>
        )}
      </Head>

      {error && <div className="rounded border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger-fg" role="alert">{error.message}</div>}

      {loading ? (
        <div className="card p-6 text-sm text-ink2">Loading verified receipts...</div>
      ) : !active ? (
        <div className="card p-8 text-center text-sm text-ink2">
          No verified digital receipts are available yet. Receipts are generated automatically once payment is verified.
        </div>
      ) : (
        <div className="card mx-auto w-full max-w-2xl p-8">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-md bg-accent text-white"><Tv className="h-5 w-5" /></div>
              <div>
                <div className="font-headline text-xl font-semibold">KSR FIBER</div>
                <div className="text-xs text-ink2">Cable TV Operations • Official Digital Receipt</div>
              </div>
            </div>
            <div className="text-right">
              <div className={`${mono} font-semibold text-accent`}>{active.receiptNumber}</div>
              <div className={`${mono} text-xs text-ink2`}>{active.inv} • {active.paymentDate}</div>
              <div className="mt-1"><Status v={active.paymentStatus} /></div>
            </div>
          </div>

          <div className="mb-6 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <div className="text-xs text-ink2">Customer Name &amp; ID</div>
              <div className="font-semibold">{active.customerName}</div>
              <div className={`${mono} text-ink2`}>{active.crf}</div>
            </div>
            <div>
              <div className="text-xs text-ink2">BOX Number &amp; Plan</div>
              <div className={mono}>{active.boxNumber || active.connectionNumber}</div>
              <div className="text-ink2">{active.plan}</div>
            </div>
          </div>

          <Table
            rows={[
              {
                period: active.billingMonth,
                method: `${active.method}${active.transactionId ? ` (${active.transactionId})` : ''}`,
                paid: active.amountPaid,
                bal: active.remainingBalance,
                status: active.paymentStatus,
              },
            ]}
            cols={[
              { label: 'Billing Month', k: 'period' },
              { label: 'Method & Txn ID', k: 'method' },
              { label: 'Amount Paid', r: (r) => <span className="font-semibold tabular-nums">{inr(r.paid)}</span> },
              { label: 'Remaining Balance', r: (r) => <span className="tabular-nums">{inr(r.bal)}</span> },
              { label: 'Status', r: (r) => <Status v={r.status} /> },
            ]}
          />

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink2">
            <span>Verified By: <strong className="text-ink">{active.verifiedBy}</strong></span>
            <span>Issued automatically upon payment verification</span>
          </div>
        </div>
      )}

      {receipts.length > 0 && (
        <Section title={user?.role === 'owner' ? 'Admin Receipt History' : 'Previous Digital Receipts'}>
          <Table
            rows={receipts}
            cols={[
              { label: 'Receipt No', r: (r) => <span className={mono}>{r.receiptNumber}</span> },
              { label: 'Invoice', r: (r) => <span className={mono}>{r.inv}</span> },
              { label: 'Customer', r: (r) => <><div className="font-medium">{r.customerName}</div><div className={`text-xs text-ink2 ${mono}`}>{r.crf}</div></> },
              { label: 'Billing Month', k: 'billingMonth' },
              { label: 'Method', k: 'method' },
              { label: 'Paid', r: (r) => inr(r.amountPaid) },
              { label: 'Balance', r: (r) => inr(r.remainingBalance) },
              { label: 'Status', r: (r) => <Status v={r.paymentStatus} /> },
              {
                label: 'Actions',
                r: (r) => (
                  <div className="flex gap-1">
                    <button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => setSearchParams({ inv: r.inv })}>View</button>
                    <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={() => downloadReceiptPdf(r)}><Download className="h-3.5 w-3.5" /></button>
                  </div>
                ),
              },
            ]}
          />
        </Section>
      )}
    </>
  )
}

/* ---------- Role dashboards ---------- */
export function EmployeeDashboard() {
  const { user } = useAuth()
  const { data, loading } = useLiveResource(() => apiFetch('/api/employee/dashboard'), [user?.userId])
  const [search, setSearch] = useState('')
  const stats = data?.stats || {
    totalAssigned: 0,
    activeClients: 0,
    pendingCustomerCount: 0,
    pendingAmount: 0,
    receivedAmount: 0,
    todayCollection: 0,
    monthlyCollection: 0,
    successfulPaymentCount: 0,
  }
  const rows = data?.clients || []
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((c) =>
      [c.crf, c.name, c.mobile, c.boxNumber, c.stb, c.plan].some((v) => String(v || '').toLowerCase().includes(q))
    )
  }, [rows, search])
  const history = data?.collectionHistory || []

  return (
    <>
      <Head title="My Collections & Performance" sub="Assigned clients only • Live verified figures">
        <Link to="/employee/collect" className="btn-primary"><Plus className="h-4 w-4" />Collect Payment</Link>
      </Head>
      <Stats items={[
        { label: 'Assigned Customers', value: stats.totalAssigned, sub: `${stats.activeClients} active • ${stats.pendingCustomerCount} pending` },
        { label: "Today's Collection", value: inr(stats.todayCollection), sub: 'Verified collections today' },
        { label: 'Monthly Collection', value: inr(stats.monthlyCollection), sub: `${stats.successfulPaymentCount} verified payments` },
        { label: 'Total Verified Collections', value: inr(stats.receivedAmount), sub: `Pending Dues: ${inr(stats.pendingAmount)}` },
      ]} />
      <div className="card p-4">
        <div className="relative flex max-w-md items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
          <input
            type="search"
            className="input pl-10 pr-3.5"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search assigned clients by CRF, name, mobile, BOX Number..."
          />
        </div>
      </div>
      <Table rows={filteredRows} cols={[
        { label: 'CRF Number', r: (r) => <span className={mono}>{r.crf}</span> }, { label: 'Client Name', k: 'name' },
        { label: 'BOX Number', r: (r) => <span className={mono}>{r.boxNumber || r.stb || '—'}</span> }, { label: 'TV Plan', k: 'plan' },
        { label: 'Due Amount', r: (r) => inr(r.due) },
        {
          label: 'Actions',
          r: (r) => (
            <div className="flex gap-1">
              <Link to={`/employee/clients/${r.crf}`} className="btn-outline px-2.5 py-1.5" aria-label="View"><Eye className="h-4 w-4" /></Link>
              <Link to="/employee/collect" className="btn-primary px-3 py-1.5">Collect</Link>
            </div>
          ),
        },
      ]} />
      {!loading && filteredRows.length === 0 && (
        <div className="card p-6 text-center text-sm text-ink2">
          {rows.length === 0
            ? 'No clients are assigned to your account yet. Contact the KSR FIBER Owner to assign clients.'
            : 'No assigned clients match your search.'}
        </div>
      )}
      {history.length > 0 && (
        <Section title="My Recent Verified Collections">
          <Table rows={history.slice(0, 10)} cols={[
            { label: 'Receipt No', r: (r) => <span className={mono}>{r.receiptNumber || r.inv}</span> },
            { label: 'Client', k: 'name' },
            { label: 'Date', k: 'date' },
            { label: 'Method', k: 'method' },
            { label: 'Paid', r: (r) => inr(r.paid) },
            { label: 'Status', r: (r) => <Status v={r.status} /> },
          ]} />
        </Section>
      )}
    </>
  )
}

export function ClientDashboard() {
  const { user } = useAuth()
  const { data, refresh } = useLiveResource(() => apiFetch('/api/client/dashboard'), [user?.userId])
  const [amount, setAmount] = useState('')
  const [txnId, setTxnId] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitKey, setSubmitKey] = useState('')

  const client = data?.client
  const payments = data?.payments || []
  const receipts = data?.receipts || []
  useEffect(() => { setSubmitKey('') }, [amount, txnId])

  const submitPayment = async () => {
    if (submitting) return
    setFeedback(null)
    const idempotencyKey = submitKey || (globalThis.crypto?.randomUUID?.() || `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    if (!submitKey) setSubmitKey(idempotencyKey)
    setSubmitting(true)
    try {
      const res = await apiFetch('/api/client/submit-payment', {
        method: 'POST',
        body: { amount: Number(amount || client?.due || 499), method: 'UPI', transactionId: txnId },
        idempotencyKey,
      })
      setAmount('')
      setTxnId('')
      setSubmitKey('')
      await refresh()
      setFeedback({ type: 'success', text: `Submitted ${res.payment?.inv} for Admin verification. Your digital receipt will be issued once verified.` })
    } catch (err) {
      // Keep same idempotency key for retry of the same logical operation.
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <Head title="My Cable TV" sub={client ? `${client.crf} • BOX: ${client.boxNumber || client.stb || '—'}` : user?.username}>
        <Link to="/client/invoices" className="btn-outline"><Download className="h-4 w-4" />Digital Receipts</Link>
        <Link to="/client/complaints" className="btn-outline">Register Complaint</Link>
      </Head>
      <Stats items={[
        { label: 'TV Connection Status', value: client?.status || 'Active' },
        { label: 'TV Plan', value: client?.plan || 'HD Family Pack' },
        { label: 'Due Date', value: client?.dueDate || '—' },
        { label: 'Due Amount', value: inr(client?.due ?? 0) },
      ]} />
      {feedback && (
        <div role="alert" className={`rounded-lg border px-4 py-3 text-sm ${feedback.type === 'error' ? 'border-danger/30 bg-danger-bg text-danger-fg' : 'border-success/30 bg-success-bg text-success-fg'}`}>
          {feedback.text}
        </div>
      )}
      <ClientScanAndPay qr={data?.paymentQr} />
      <Section title="Make Cable TV Payment">
        <p className="text-sm text-ink2">Official KSR FIBER UPI ID: <span className={mono}>{data?.paymentQr?.upiId || 'ksrfiber@upi'}</span></p>
        <Grid>
          <Field label="Enter Payment Amount (₹)" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(client?.due || 499)} />
          <Field label="UPI Transaction Reference ID" value={txnId} onChange={(e) => setTxnId(e.target.value)} placeholder="e.g. 4312990011" />
        </Grid>
        <div><button className="btn-primary" onClick={submitPayment}><Upload className="h-4 w-4" />Submit for Verification</button></div>
      </Section>
      <Section title="My Payment & Verification Status">
        {payments.length === 0 ? (
          <p className="text-sm text-ink2">No payment submissions recorded yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {payments.slice(0, 5).map((p) => (
              <div key={p.inv} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm first:border-0 first:pt-0">
                <span className={mono}>{p.inv} • {inr(p.paid)} • {p.date}</span>
                <div className="flex items-center gap-2">
                  <Status v={p.verificationStatus === 'Verified' ? p.status : p.verificationStatus} />
                  {p.receiptNumber && (
                    <Link to={`/client/invoices?inv=${encodeURIComponent(p.inv)}`} className="btn-outline px-2.5 py-1 text-xs">Receipt</Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
      {receipts.length > 0 && (
        <Section title="My Digital Receipts">
          <Table rows={receipts} cols={[
            { label: 'Receipt No', r: (r) => <span className={mono}>{r.receiptNumber}</span> },
            { label: 'Billing Month', k: 'billingMonth' },
            { label: 'Paid', r: (r) => inr(r.amountPaid) },
            { label: 'Balance', r: (r) => inr(r.remainingBalance) },
            { label: 'Status', r: (r) => <Status v={r.paymentStatus} /> },
            {
              label: 'Download',
              r: (r) => (
                <div className="flex gap-1">
                  <Link to={`/client/invoices?inv=${encodeURIComponent(r.inv)}`} className="btn-outline px-2.5 py-1 text-xs">View</Link>
                  <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={() => downloadReceiptPdf(r)}><Download className="h-3.5 w-3.5" /></button>
                </div>
              ),
            },
          ]} />
        </Section>
      )}
    </>
  )
}
