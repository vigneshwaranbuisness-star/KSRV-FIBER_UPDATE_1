import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, CheckSquare, ShieldAlert, Trash2, ArrowLeft, History, Save } from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { Head, Section, Stats, Status, Table, mono } from '../components/kit.jsx'
import { Badge, Modal } from '../components/ui.jsx'

function formatTs(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return iso
  }
}

export default function EmployeeClientAccess() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [employees, setEmployees] = useState([])
  const [clients, setClients] = useState([])
  const [assignments, setAssignments] = useState([])
  const [auditLogs, setAuditLogs] = useState([])

  const [selectedEmpId, setSelectedEmpId] = useState(searchParams.get('employeeId') || '')
  const [checkedIds, setCheckedIds] = useState(new Set())
  const [search, setSearch] = useState('')
  const [historyScope, setHistoryScope] = useState('selected')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false)

  const loadData = useCallback(async (preferredEmpId) => {
    setLoading(true)
    try {
      const [assignData, auditData] = await Promise.all([
        apiFetch('/api/admin/assignments'),
        apiFetch('/api/admin/audit-logs'),
      ])
      setEmployees(assignData.employees || [])
      setClients(assignData.clients || [])
      setAssignments(assignData.assignments || [])
      setAuditLogs(auditData.auditLogs || [])

      const empList = assignData.employees || []
      const targetId = preferredEmpId || selectedEmpId || searchParams.get('employeeId') || empList[0]?.id || ''
      const resolvedEmp = empList.find((e) => e.id === targetId) || empList[0]
      if (resolvedEmp) {
        setSelectedEmpId(resolvedEmp.id)
        setCheckedIds(new Set(resolvedEmp.assignedClientIds || []))
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setLoading(false)
    }
  }, [selectedEmpId, searchParams])

  useEffect(() => {
    loadData(searchParams.get('employeeId') || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmpId) || null,
    [employees, selectedEmpId]
  )

  const savedSet = useMemo(
    () => new Set(selectedEmployee?.assignedClientIds || []),
    [selectedEmployee]
  )

  const hasUnsavedChanges = useMemo(() => {
    if (checkedIds.size !== savedSet.size) return true
    for (const id of checkedIds) if (!savedSet.has(id)) return true
    return false
  }, [checkedIds, savedSet])

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return clients
    return clients.filter((c) =>
      [c.crf, c.name, c.mobile, c.boxNumber, c.stb, c.plan, c.emp].some((v) => String(v || '').toLowerCase().includes(q))
    )
  }, [clients, search])

  const allClientsSelected = clients.length > 0 && checkedIds.size === clients.length
  const filteredSelectedCount = filteredClients.filter((c) => checkedIds.has(c.crf)).length
  const allFilteredSelected = filteredClients.length > 0 && filteredSelectedCount === filteredClients.length

  const activeAssignmentByClient = useMemo(() => {
    const map = new Map()
    for (const a of assignments) {
      if (a.employeeId === selectedEmpId && a.status === 'Active') {
        map.set(a.clientId, a)
      }
    }
    return map
  }, [assignments, selectedEmpId])

  const selectEmployee = (empId) => {
    const emp = employees.find((e) => e.id === empId)
    setSelectedEmpId(empId)
    setCheckedIds(new Set(emp?.assignedClientIds || []))
    setSearchParams(empId ? { employeeId: empId } : {})
    setFeedback(null)
  }

  const toggleClient = (crf) => {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(crf)) next.delete(crf)
      else next.add(crf)
      return next
    })
  }

  const toggleSelectAll = () => {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (search.trim()) {
        if (allFilteredSelected) filteredClients.forEach((c) => next.delete(c.crf))
        else filteredClients.forEach((c) => next.add(c.crf))
      } else {
        if (allClientsSelected) next.clear()
        else clients.forEach((c) => next.add(c.crf))
      }
      return next
    })
  }

  const handleSave = async () => {
    if (!selectedEmpId) return
    setSaving(true)
    setFeedback(null)
    try {
      await apiFetch(`/api/admin/assignments/${encodeURIComponent(selectedEmpId)}`, {
        method: 'PUT',
        body: {
          clientIds: [...checkedIds],
          selectAll: allClientsSelected,
        },
      })
      await loadData(selectedEmpId)
      setFeedback({
        type: 'success',
        text: `Saved ${checkedIds.size} client assignment${checkedIds.size === 1 ? '' : 's'} for ${selectedEmployee?.name || selectedEmpId}.`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const handleCancel = () => {
    if (hasUnsavedChanges) {
      setCheckedIds(new Set(selectedEmployee?.assignedClientIds || []))
      setFeedback(null)
    } else {
      navigate('/owner/employees')
    }
  }

  const handleRemoveSingle = async (assignment) => {
    setSaving(true)
    setFeedback(null)
    try {
      await apiFetch(`/api/admin/assignments/${encodeURIComponent(assignment.assignmentId)}`, {
        method: 'DELETE',
      })
      await loadData(selectedEmpId)
      setFeedback({
        type: 'success',
        text: `Removed access to ${assignment.clientId} for ${selectedEmployee?.name || selectedEmpId}.`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const handleRemoveAll = async () => {
    if (!selectedEmpId) return
    setSaving(true)
    setFeedback(null)
    try {
      await apiFetch(`/api/admin/assignments/employee/${encodeURIComponent(selectedEmpId)}`, {
        method: 'DELETE',
      })
      setConfirmRemoveAll(false)
      await loadData(selectedEmpId)
      setFeedback({
        type: 'success',
        text: `Revoked all client access for ${selectedEmployee?.name || selectedEmpId}.`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const visibleHistory = useMemo(() => {
    if (historyScope === 'selected' && selectedEmpId) {
      return assignments.filter((a) => a.employeeId === selectedEmpId)
    }
    return assignments
  }, [assignments, historyScope, selectedEmpId])

  return (
    <>
      <Head
        title="Employee Client Access"
        sub="Assign registered Cable TV clients to individual field employees"
      >
        <Link to="/owner/employees" className="btn-outline">
          <ArrowLeft className="h-4 w-4" />
          Back to Employees
        </Link>
      </Head>

      <Stats
        items={[
          { label: 'Total Employees', value: employees.length },
          { label: 'Registered Clients', value: clients.length },
          {
            label: 'Assigned Clients',
            value: selectedEmployee ? `${selectedEmployee.assignedClientCount} / ${clients.length}` : '0',
            sub: selectedEmployee ? selectedEmployee.name : 'Select an employee',
          },
          {
            label: 'Assignment Status',
            value: selectedEmployee?.assignmentStatus || 'Unassigned',
            sub: hasUnsavedChanges ? `${checkedIds.size} selected (unsaved)` : 'Synced with database',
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
          <button className="text-xs font-semibold underline" onClick={() => setFeedback(null)}>Dismiss</button>
        </div>
      )}

      <Section title="Assign Clients to Employee">
        <div className="grid gap-4 lg:grid-cols-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Select Employee</span>
            <select
              className="input px-3.5"
              value={selectedEmpId}
              onChange={(e) => selectEmployee(e.target.value)}
              disabled={loading}
            >
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.id} — {e.name} ({e.zone}) • {e.assignedClientCount} assigned [{e.status}]
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Search Clients</span>
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
              <input
                type="search"
                className="input pl-10 pr-3.5"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search CRF, name, mobile, BOX Number, plan..."
              />
            </div>
          </label>

          <div className="flex flex-col justify-end gap-1.5">
            <span className="text-xs font-semibold">Full Client Permission</span>
            <label className="flex cursor-pointer items-center justify-between rounded border border-line bg-canvas px-3.5 py-2.5 text-sm">
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  className="rounded border-line text-accent focus:ring-accent"
                  checked={search.trim() ? allFilteredSelected : allClientsSelected}
                  onChange={toggleSelectAll}
                  disabled={loading || clients.length === 0}
                />
                {search.trim() ? 'Select All Filtered Clients' : 'Select All Clients'}
              </span>
              <span className="text-xs font-semibold text-ink2">
                {checkedIds.size} / {clients.length}
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink2">
            <span>Selected Employee:</span>
            <strong className="text-sm text-ink">{selectedEmployee?.name || '—'}</strong>
            {selectedEmployee && <Status v={selectedEmployee.assignmentStatus} />}
            {hasUnsavedChanges && <Badge tone="warning">Unsaved Changes</Badge>}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-outline text-danger"
              onClick={() => setConfirmRemoveAll(true)}
              disabled={saving || !selectedEmployee || selectedEmployee.assignedClientCount === 0}
            >
              <Trash2 className="h-4 w-4" />
              Remove Access
            </button>
            <button type="button" className="btn-outline" onClick={handleCancel} disabled={saving}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={handleSave}
              disabled={saving || !selectedEmpId}
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Assignments'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-canvas text-xs text-ink2">
              <tr>
                <th className="w-12 px-4 py-3 font-semibold">
                  <input
                    type="checkbox"
                    aria-label="Select all visible clients"
                    className="rounded border-line text-accent focus:ring-accent"
                    checked={search.trim() ? allFilteredSelected : allClientsSelected}
                    onChange={toggleSelectAll}
                    disabled={loading || filteredClients.length === 0}
                  />
                </th>
                <th className="px-4 py-3 font-semibold">CRF Number</th>
                <th className="px-4 py-3 font-semibold">Client &amp; Mobile</th>
                <th className="px-4 py-3 font-semibold">BOX Number &amp; TV Plan</th>
                <th className="px-4 py-3 font-semibold">Assigned To</th>
                <th className="px-4 py-3 font-semibold">Client Status</th>
                <th className="px-4 py-3 font-semibold">Assignment</th>
                <th className="px-4 py-3 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredClients.map((c) => {
                const isChecked = checkedIds.has(c.crf)
                const activeAssignment = activeAssignmentByClient.get(c.crf)
                return (
                  <tr
                    key={c.crf}
                    className={`border-t border-line transition-colors ${isChecked ? 'bg-tint/40' : ''}`}
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Assign ${c.name}`}
                        className="rounded border-line text-accent focus:ring-accent"
                        checked={isChecked}
                        onChange={() => toggleClient(c.crf)}
                      />
                    </td>
                    <td className={`px-4 py-3 ${mono}`}>{c.crf}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-xs text-ink2">{c.mobile}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-sm">{c.plan}</div>
                      <div className={`text-xs text-ink2 ${mono}`}>{c.boxNumber || c.stb}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink2">{c.emp}</td>
                    <td className="px-4 py-3"><Status v={c.status} /></td>
                    <td className="px-4 py-3">
                      <Status v={activeAssignment ? 'Active' : isChecked ? 'Pending' : 'Unassigned'} />
                    </td>
                    <td className="px-4 py-3">
                      {activeAssignment ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveSingle(activeAssignment)}
                          disabled={saving}
                          className="btn-outline px-2.5 py-1 text-xs text-danger"
                        >
                          Remove Access
                        </button>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {!loading && filteredClients.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-sm text-ink2">
                    No clients match your search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Employee-wise Assigned Client Summary">
        <Table
          rows={employees}
          cols={[
            { label: 'Emp ID', r: (r) => <span className={mono}>{r.id}</span> },
            { label: 'Employee Name', k: 'name' },
            { label: 'Zone', k: 'zone' },
            { label: 'Account Status', r: (r) => <Status v={r.status} /> },
            {
              label: 'Assigned Clients',
              r: (r) => (
                <span className="font-semibold tabular-nums">
                  {r.assignedClientCount} / {clients.length}
                </span>
              ),
            },
            { label: 'Assignment Status', r: (r) => <Status v={r.assignmentStatus} /> },
            {
              label: 'Manage',
              r: (r) => (
                <button
                  type="button"
                  onClick={() => selectEmployee(r.id)}
                  className={r.id === selectedEmpId ? 'btn-primary px-3 py-1.5 text-xs' : 'btn-outline px-3 py-1.5 text-xs'}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  {r.id === selectedEmpId ? 'Selected' : 'Manage'}
                </button>
              ),
            },
          ]}
        />
      </Section>

      <Section title="Employee-wise Client Assignment History">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs text-ink2">
            <History className="h-4 w-4 text-accent" />
            Showing {visibleHistory.length} assignment record{visibleHistory.length === 1 ? '' : 's'}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className={historyScope === 'selected' ? 'btn-primary px-3 py-1.5 text-xs' : 'btn-outline px-3 py-1.5 text-xs'}
              onClick={() => setHistoryScope('selected')}
            >
              Selected Employee
            </button>
            <button
              type="button"
              className={historyScope === 'all' ? 'btn-primary px-3 py-1.5 text-xs' : 'btn-outline px-3 py-1.5 text-xs'}
              onClick={() => setHistoryScope('all')}
            >
              All Employees
            </button>
          </div>
        </div>
        <Table
          rows={visibleHistory}
          cols={[
            { label: 'Assignment ID', r: (r) => <span className={mono}>{r.assignmentId}</span> },
            { label: 'Employee', r: (r) => <><div className="font-medium">{r.employeeName}</div><div className={`text-xs text-ink2 ${mono}`}>{r.employeeId}</div></> },
            { label: 'Client', r: (r) => <><div className="font-medium">{r.clientName}</div><div className={`text-xs text-ink2 ${mono}`}>{r.clientId}</div></> },
            { label: 'Assigned By', r: (r) => <span className={mono}>{r.assignedByAdminId}</span> },
            { label: 'Assigned At', r: (r) => <span className="text-xs text-ink2">{formatTs(r.assignedAt)}</span> },
            { label: 'Updated At', r: (r) => <span className="text-xs text-ink2">{formatTs(r.updatedAt)}</span> },
            { label: 'Status', r: (r) => <Status v={r.status} /> },
          ]}
        />
      </Section>

      <Section title="Security & Permission Audit Logs">
        <Table
          rows={auditLogs.slice(0, 20)}
          cols={[
            { label: 'Log ID', r: (r) => <span className={mono}>{r.logId}</span> },
            { label: 'Action', r: (r) => <span className={`text-xs font-semibold ${mono}`}>{r.action}</span> },
            { label: 'Actor', r: (r) => <><div className="font-medium">{r.actorName}</div><div className="text-xs capitalize text-ink2">{r.actorRole} ({r.actorId})</div></> },
            { label: 'Details', k: 'details' },
            { label: 'Result', r: (r) => <Status v={r.status} /> },
            { label: 'Timestamp', r: (r) => <span className="text-xs text-ink2">{formatTs(r.timestamp)}</span> },
          ]}
        />
      </Section>

      {confirmRemoveAll && (
        <Modal title="Remove All Client Access" onClose={() => setConfirmRemoveAll(false)}>
          <div className="mb-4 flex items-start gap-3 text-sm text-ink2">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <p>
              Revoke all assigned clients for <strong className="text-ink">{selectedEmployee?.name}</strong> ({selectedEmpId})?
              They will immediately lose access to all client profiles, payments, and complaints.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={() => setConfirmRemoveAll(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary bg-danger hover:bg-danger/90" onClick={handleRemoveAll} disabled={saving}>
              {saving ? 'Revoking...' : 'Confirm Remove Access'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
