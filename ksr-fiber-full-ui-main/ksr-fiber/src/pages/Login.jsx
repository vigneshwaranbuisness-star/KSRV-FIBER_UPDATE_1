import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Tv, ShieldCheck, User, Lock, Eye, EyeOff, ArrowRight, Ban } from 'lucide-react'
import { useAuth, roleHome } from '../auth/AuthContext.jsx'
import { Modal } from '../components/ui.jsx'

const demos = [
  { label: 'Owner', user: 'ksr.owner' },
  { label: 'Employee', user: 'emp.arun' },
  { label: 'Client', user: 'CRF-2026-0412' },
  { label: 'Suspended', user: 'CRF-2026-0198', danger: true },
]

export default function Login() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [suspendedMsg, setSuspendedMsg] = useState('')
  const [forgot, setForgot] = useState(false)
  const [loading, setLoading] = useState(false)

  if (user) return <Navigate to={roleHome[user.role]} replace />

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setSuspendedMsg('')
    if (!username.trim()) return setError('Username is required.')
    if (!password) return setError('Password is required.')
    if (loading) return

    setLoading(true)
    try {
      const res = await login(username, password)
      if (!res?.ok) {
        if (res?.status === 403) {
          setSuspendedMsg(res.error || 'Your account is currently suspended. Contact the KSR FIBER Owner to restore access.')
          return
        }
        setError(res?.error || 'Invalid username or password.')
        return
      }
      navigate(roleHome[res.user.role])
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="flex flex-col justify-between bg-navy p-8 text-white lg:w-[44%] lg:p-12">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-accent shadow-sm"><Tv className="h-5 w-5" /></div>
          <div>
            <span className="block font-headline text-lg font-semibold leading-none">KSR FIBER</span>
            <span className="text-[11px] text-white/75">Cable TV Operations</span>
          </div>
        </div>

        <div className="my-12 max-w-md lg:my-0">
          <p className="mb-4 text-xs font-semibold uppercase tracking-widest text-[#81AAFF]">Billing &amp; Subscriber Portal</p>
          <h1 className="mb-4 font-headline text-2xl font-semibold lg:text-4xl">Unified Cable TV Billing &amp; Customer Management</h1>
          <p className="text-sm text-white/80">Manage set-top box connections, monthly cable renewals, UPI payment verifications, and subscriber support from a single modern workspace.</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-navy-muted pt-6">
          <div className="flex items-center gap-2 text-[11px] text-white/80"><ShieldCheck className="h-4 w-4 text-[#81AAFF]" />Role-based access: Owner • Employee • Client</div>
          <span className="font-mono text-[13px] text-white/70">v0.1</span>
        </div>
      </aside>

      <main className="flex flex-1 items-center justify-center p-6 sm:p-10 lg:p-12">
        <div className="card flex w-full max-w-md flex-col gap-6 p-6 sm:p-8">
          <header className="flex flex-col gap-1.5">
            <h2 className="font-headline text-2xl font-semibold">Sign in to KSR FIBER</h2>
            <p className="text-sm text-ink2">Enter your assigned username and password. Role access is determined securely by the server.</p>
          </header>

          {suspendedMsg && (
            <div role="alert" className="flex items-start gap-3 rounded-md border border-danger/30 bg-danger-bg p-3.5 text-danger-fg">
              <Ban className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
              <div className="flex flex-col gap-0.5 text-sm">
                <span className="font-semibold">Access Denied</span>
                <span>{suspendedMsg}</span>
              </div>
            </div>
          )}
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}

          <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">Username</span>
              <div className="relative flex items-center">
                <User className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
                <input
                  className="input pl-10 pr-3.5"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username, Employee ID, or full CRF ID"
                  autoComplete="username"
                  name="username"
                  required
                  disabled={loading}
                />
              </div>
            </label>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="pw" className="text-xs font-semibold">Password</label>
                <button type="button" onClick={() => setForgot(true)} className="text-xs font-semibold text-accent underline underline-offset-4 hover:text-navy">Forgot password?</button>
              </div>
              <div className="relative flex items-center">
                <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
                <input
                  id="pw"
                  name="password"
                  className="input pl-10 pr-11"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                  disabled={loading}
                />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2.5 flex h-8 w-8 items-center justify-center rounded text-ink2 hover:text-accent">
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button type="submit" className="btn-primary w-full py-3" disabled={loading} aria-busy={loading}>
              {loading ? 'Signing in…' : <>Sign In <ArrowRight className="h-4 w-4" /></>}
            </button>
          </form>

          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-ink2">Username shortcuts (passwords are not stored here)</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {demos.map((d) => (
                <button key={d.label} type="button" onClick={() => setUsername(d.user)}
                  className={`rounded border px-2.5 py-1.5 text-xs font-semibold transition-colors ${d.danger ? 'border-danger/30 bg-danger-bg text-danger-fg' : 'border-line bg-canvas hover:border-accent hover:bg-tint'}`}>
                  {d.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-ink2">Accounts and passwords are provisioned by the Owner. Public registration is disabled.</p>
          </div>
        </div>
      </main>

      {forgot && (
        <Modal title="Password Recovery" onClose={() => setForgot(false)}>
          <p className="mb-4 text-sm text-ink2">
            Password reset cannot be completed from username or CRF ID alone. Contact the KSR FIBER Admin to authorize a secure password reset for Employees and Clients. Admin recovery uses a protected server-side process.
          </p>
          <div className="flex justify-end gap-2">
            <button className="btn-primary" onClick={() => setForgot(false)}>Understood</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
