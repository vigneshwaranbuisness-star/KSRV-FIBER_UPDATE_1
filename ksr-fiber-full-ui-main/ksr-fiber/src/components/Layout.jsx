import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Tv, X, Menu, Megaphone, UserRound, KeyRound, LogOut } from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { navByRole, consoleName } from '../data/nav.js'

export default function Layout({ role }) {
  const [open, setOpen] = useState(false)
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const lastInteractionRef = useRef(Date.now())
  const items = navByRole[role]
  const initials = user.name.split(' ').map((w) => w[0]).slice(0, 2).join('')

  // Activity-gated heartbeat for employees: only sends when tab is visible AND real user input happened recently
  useEffect(() => {
    if (role !== 'employee') return undefined
    const markActive = () => {
      lastInteractionRef.current = Date.now()
    }
    const events = ['pointerdown', 'keydown', 'scroll', 'click', 'touchstart']
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }))

    const sendHeartbeat = () => {
      if (document.visibilityState !== 'visible') return
      const recentlyInteracted = Date.now() - lastInteractionRef.current <= 45000
      if (!recentlyInteracted) return
      apiFetch('/api/employee/heartbeat', {
        method: 'POST',
        body: { active: true, activity: `Active on ${location.pathname}` },
      }).catch(() => {})
    }

    sendHeartbeat()
    const timer = setInterval(sendHeartbeat, 25000)
    return () => {
      clearInterval(timer)
      events.forEach((ev) => window.removeEventListener(ev, markActive))
    }
  }, [role, location.pathname])

  const linkClass = ({ isActive }) =>
    `flex items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors ${
      isActive ? 'bg-accent text-white' : 'text-white/80 hover:bg-navy-hover hover:text-white'
    }`

  return (
    <div className="flex min-h-screen">
      {open && <div className="fixed inset-0 z-30 bg-navy/50 lg:hidden" onClick={() => setOpen(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col justify-between overflow-y-auto bg-navy transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex flex-col gap-6 p-5">
          <div className="flex items-center justify-between px-2">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-md bg-accent text-white"><Tv className="h-4 w-4" /></div>
              <div>
                <span className="block font-headline text-[15px] font-semibold leading-none text-white">KSR FIBER</span>
                <span className="text-[11px] text-white/70">{consoleName[role]}</span>
              </div>
            </div>
            <button className="text-white lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
          </div>

          <nav className="flex flex-col gap-1">
            {items.map(({ to, label, icon: Icon, end, badge, badgeTone }) => (
              <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)} className={linkClass}>
                <span className="flex items-center gap-3"><Icon className="h-4 w-4" />{label}</span>
                {badge && (
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeTone === 'warning' ? 'bg-warning-bg text-warning-fg' : 'bg-accent text-white'}`}>{badge}</span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex flex-col gap-1 border-t border-navy-muted p-5">
          <NavLink to={`/${role}/profile`} onClick={() => setOpen(false)} className={linkClass}><span className="flex items-center gap-3"><UserRound className="h-4 w-4" />Profile</span></NavLink>
          {role === 'owner' && (
            <NavLink to={`/${role}/password`} onClick={() => setOpen(false)} className={linkClass}><span className="flex items-center gap-3"><KeyRound className="h-4 w-4" />Change Password</span></NavLink>
          )}
          <button onClick={() => { logout(); navigate('/login') }} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-[#FFB3B2] hover:bg-navy-hover">
            <LogOut className="h-4 w-4" />Logout
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button className="flex h-9 w-9 items-center justify-center rounded border border-line lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
            <div>
              <h1 className="font-headline text-lg font-semibold leading-tight sm:text-2xl">{consoleName[role].replace('Console', 'Dashboard').replace('Portal', 'Dashboard')}</h1>
              <p className="text-[11px] text-ink2">Billing Cycle: {new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' })} • Cable TV Operations</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {role === 'owner' && (
              <button className="btn-outline"><Megaphone className="h-4 w-4 text-accent" /><span className="hidden sm:inline">Send Announcement</span></button>
            )}
            <div className="flex items-center gap-2.5 border-l border-line pl-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white">{initials}</div>
              <div className="hidden sm:block">
                <span className="block text-sm font-semibold leading-tight">{user.name}</span>
                <span className="text-[11px] capitalize text-ink2">{role}</span>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-8 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
