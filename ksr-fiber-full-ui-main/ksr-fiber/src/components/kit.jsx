import { Badge } from './ui.jsx'

const tone = {
  Active: 'success', Paid: 'success', Resolved: 'success', Approved: 'success', 'Full Access': 'success', Allowed: 'success', Online: 'success',
  Inactive: 'warning', Pending: 'warning', 'In Progress': 'warning', Partial: 'warning', Unassigned: 'warning', Offline: 'warning', LoggedOut: 'warning', Expired: 'warning',
  Suspended: 'danger', Rejected: 'danger', Open: 'danger', Revoked: 'danger', Blocked: 'danger',
}
export const Status = ({ v }) => <Badge tone={tone[v] || 'warning'}>{v}</Badge>

export const Head = ({ title, sub, children }) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div><h2 className="font-headline text-xl font-semibold">{title}</h2>{sub && <p className="text-xs text-ink2">{sub}</p>}</div>
    <div className="flex flex-wrap gap-2">{children}</div>
  </div>
)

export const Section = ({ title, children }) => (
  <section className="card flex flex-col gap-4 p-5">
    <h3 className="font-headline text-base font-semibold">{title}</h3>
    {children}
  </section>
)
export const Grid = ({ children }) => <div className="grid gap-4 sm:grid-cols-2">{children}</div>

export function Field({ label, type = 'text', options, ...rest }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold">{label}</span>
      {options ? (
        <select className="input px-3.5" {...rest}>{options.map((o) => <option key={o}>{o}</option>)}</select>
      ) : type === 'textarea' ? (
        <textarea rows={3} className="input px-3.5" {...rest} />
      ) : (
        <input type={type} className="input px-3.5" {...rest} />
      )}
    </label>
  )
}

export function Table({ cols, rows }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-canvas text-xs text-ink2">
          <tr>{cols.map((c) => <th key={c.label} className="px-4 py-3 font-semibold">{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {cols.map((c) => <td key={c.label} className="px-4 py-3">{c.r ? c.r(r) : r[c.k]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export const Stat = ({ label, value, sub }) => (
  <div className="card flex flex-col gap-1 p-4">
    <span className="text-xs font-semibold text-ink2">{label}</span>
    <span className="font-headline text-2xl font-semibold tabular-nums">{value}</span>
    {sub && <span className="text-[11px] text-ink2">{sub}</span>}
  </div>
)
export const Stats = ({ items }) => (
  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{items.map((s) => <Stat key={s.label} {...s} />)}</div>
)
export const mono = 'font-mono text-[13px] tabular-nums'
export const inr = (n) => '₹' + Number(n).toLocaleString('en-IN')
