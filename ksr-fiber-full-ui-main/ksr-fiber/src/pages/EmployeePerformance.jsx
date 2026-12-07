import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Download, FileSpreadsheet } from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { Head, Section, Stats, Status, Table, inr, mono } from '../components/kit.jsx'
import { exportToExcel, exportToPdf } from '../utils/exportReports.js'

export default function EmployeePerformance() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [report, setReport] = useState(null)
  const [selectedEmpId, setSelectedEmpId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadReport = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (from) params.set('from', from)
      if (to) params.set('to', to)
      if (employeeId) params.set('employeeId', employeeId)
      const data = await apiFetch(`/api/admin/reports/employee-performance?${params.toString()}`)
      setReport(data)
      if (!selectedEmpId && data.employees?.length) {
        setSelectedEmpId(data.employees[0].employeeId)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [from, to, employeeId, selectedEmpId])

  useEffect(() => {
    loadReport()
  }, [loadReport])

  const rows = report?.employees || []
  const maxColl = useMemo(() => Math.max(1, ...rows.map((r) => Number(r.totalCollections || 0))), [rows])
  const totals = useMemo(() => rows.reduce(
    (acc, r) => ({
      assigned: acc.assigned + r.assignedCustomers,
      total: acc.total + r.totalCollections,
      today: acc.today + r.todayCollection,
      monthly: acc.monthly + r.monthlyCollection,
      payments: acc.payments + r.successfulPaymentCount,
      pending: acc.pending + r.pendingCustomerCount,
    }),
    { assigned: 0, total: 0, today: 0, monthly: 0, payments: 0, pending: 0 }
  ), [rows])

  const detailEmp = rows.find((r) => r.employeeId === selectedEmpId) || rows[0] || null

  const exportCols = [
    { header: 'Emp ID', key: 'employeeId', width: 12 },
    { header: 'Employee Name', key: 'employeeName', width: 22 },
    { header: 'Zone', key: 'zone', width: 16 },
    { header: 'Assigned Customers', key: 'assignedCustomers', width: 18 },
    { header: "Today's Collection", key: 'todayCollection', width: 18 },
    { header: 'Monthly Collection', key: 'monthlyCollection', width: 18 },
    { header: 'Total Collections', key: 'totalCollections', width: 18 },
    { header: 'Pending Customers', key: 'pendingCustomerCount', width: 18 },
    { header: 'Successful Payments', key: 'successfulPaymentCount', width: 18 },
  ]

  const handleExportExcel = () => {
    exportToExcel({
      filename: 'ksr-fiber-employee-performance.xlsx',
      title: 'Employee Performance Report',
      subtitle: `Period: ${from || 'All'} to ${to || 'Present'}`,
      columns: exportCols,
      rows,
      totalsRow: ['TOTAL', '', '', totals.assigned, totals.today, totals.monthly, totals.total, totals.pending, totals.payments],
    })
  }

  const handleExportPdf = () => {
    exportToPdf({
      filename: 'ksr-fiber-employee-performance.pdf',
      title: 'Employee Performance Report',
      subtitle: `Period: ${from || 'All'} to ${to || 'Present'}`,
      columns: exportCols,
      rows,
      summaryLines: [
        `Total Verified Collections: Rs. ${totals.total.toLocaleString('en-IN')}`,
        `Today's Collection: Rs. ${totals.today.toLocaleString('en-IN')} | Monthly Collection: Rs. ${totals.monthly.toLocaleString('en-IN')}`,
      ],
    })
  }

  return (
    <>
      <Head title="Employee Performance Management" sub="Verified collections, pending customers, and activity history">
        <Link to="/owner/employees" className="btn-outline"><ArrowLeft className="h-4 w-4" />Back to Employees</Link>
        <button type="button" className="btn-outline" onClick={handleExportExcel} disabled={!rows.length}>
          <FileSpreadsheet className="h-4 w-4" />
          Export Excel
        </button>
        <button type="button" className="btn-primary" onClick={handleExportPdf} disabled={!rows.length}>
          <Download className="h-4 w-4" />
          Export PDF
        </button>
      </Head>

      <Stats
        items={[
          { label: 'Total Verified Collections', value: inr(totals.total), sub: `${totals.payments} verified payments` },
          { label: "Today's Collection", value: inr(totals.today), sub: report?.todayStr || '' },
          { label: 'Monthly Collection', value: inr(totals.monthly), sub: report?.monthPrefix || '' },
          { label: 'Pending Customers', value: totals.pending, sub: `Across ${totals.assigned} assigned clients` },
        ]}
      />

      {error && <div className="rounded border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger-fg" role="alert">{error}</div>}

      <Section title="Filter Performance Report">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">From Date</span>
            <input type="date" className="input px-3.5" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">To Date</span>
            <input type="date" className="input px-3.5" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">Employee</span>
            <select className="input px-3.5" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All Employees</option>
              {(report?.employees || []).map((e) => (
                <option key={e.employeeId} value={e.employeeId}>{e.employeeName} ({e.employeeId})</option>
              ))}
            </select>
          </label>
        </div>
      </Section>

      <Section title="Employee Comparison Chart (Verified Collections)">
        {loading ? (
          <p className="text-sm text-ink2">Loading performance data...</p>
        ) : (
          <div className="flex flex-col gap-4">
            {rows.map((e) => (
              <div key={e.employeeId} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-sm">
                  <span className="font-medium">{e.employeeName} <span className="text-xs text-ink2">({e.zone})</span></span>
                  <span className="font-semibold tabular-nums">{inr(e.totalCollections)} • {e.successfulPaymentCount} payments</span>
                </div>
                <div className="h-2.5 rounded-full bg-line">
                  <div
                    className="h-2.5 rounded-full bg-accent transition-all"
                    style={{ width: `${Math.round((e.totalCollections / maxColl) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="Employee-wise Breakdown">
        <Table
          rows={rows}
          cols={[
            { label: 'Emp ID', r: (r) => <span className={mono}>{r.employeeId}</span> },
            { label: 'Employee', k: 'employeeName' },
            { label: 'Assigned', k: 'assignedCustomers' },
            { label: "Today's Collection", r: (r) => <span className="tabular-nums">{inr(r.todayCollection)}</span> },
            { label: 'Monthly Collection', r: (r) => <span className="tabular-nums">{inr(r.monthlyCollection)}</span> },
            { label: 'Total Collections', r: (r) => <span className="font-semibold tabular-nums">{inr(r.totalCollections)}</span> },
            { label: 'Pending Customers', k: 'pendingCustomerCount' },
            { label: 'Verified Payments', k: 'successfulPaymentCount' },
            {
              label: 'Inspect',
              r: (r) => (
                <button
                  type="button"
                  onClick={() => setSelectedEmpId(r.employeeId)}
                  className={detailEmp?.employeeId === r.employeeId ? 'btn-primary px-3 py-1 text-xs' : 'btn-outline px-3 py-1 text-xs'}
                >
                  History
                </button>
              ),
            },
          ]}
        />
      </Section>

      {detailEmp && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title={`Collection History — ${detailEmp.employeeName}`}>
            {detailEmp.collectionHistory.length === 0 ? (
              <p className="text-sm text-ink2">No verified collections recorded in this date range.</p>
            ) : (
              <Table
                rows={detailEmp.collectionHistory}
                cols={[
                  { label: 'Receipt', r: (r) => <span className={mono}>{r.receiptNumber || r.inv}</span> },
                  { label: 'Client', k: 'name' },
                  { label: 'Date', k: 'date' },
                  { label: 'Method', k: 'method' },
                  { label: 'Amount', r: (r) => inr(r.paid) },
                ]}
              />
            )}
          </Section>

          <Section title={`Activity History — ${detailEmp.employeeName}`}>
            {detailEmp.activityHistory.length === 0 ? (
              <p className="text-sm text-ink2">No activity logs recorded for this employee yet.</p>
            ) : (
              <Table
                rows={detailEmp.activityHistory}
                cols={[
                  { label: 'Action', r: (r) => <span className={`text-xs font-semibold ${mono}`}>{r.action}</span> },
                  { label: 'Details', k: 'details' },
                  { label: 'Status', r: (r) => <Status v={r.status} /> },
                ]}
              />
            )}
          </Section>
        </div>
      )}
    </>
  )
}
