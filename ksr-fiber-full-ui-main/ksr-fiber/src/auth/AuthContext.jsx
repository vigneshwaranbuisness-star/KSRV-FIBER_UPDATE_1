import { createContext, useContext, useEffect, useState } from 'react'
import { apiFetch, readStoredSession, writeStoredSession } from '../api/client.js'

const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

export const roleHome = { owner: '/owner', employee: '/employee', client: '/client' }

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => readStoredSession())

  useEffect(() => {
    const onRevoked = () => {
      writeStoredSession(null)
      setSession(null)
    }
    window.addEventListener('ksr-session-revoked', onRevoked)
    return () => window.removeEventListener('ksr-session-revoked', onRevoked)
  }, [])

  const login = async (username, password) => {
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      })
      const next = { user: data.user, token: data.token }
      writeStoredSession(next)
      setSession(next)
      return { ok: true, user: data.user }
    } catch (err) {
      return {
        ok: false,
        error: err.message || 'Sign in failed.',
        status: err.status,
        data: err.data,
      }
    }
  }

  const logout = () => {
    const currentToken = session?.token
    if (currentToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${currentToken}`,
        },
        keepalive: true,
      }).catch(() => {})
    }
    writeStoredSession(null)
    setSession(null)
  }

  const changePassword = async (currentPassword, newPassword) => {
    try {
      const data = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      })
      if (data.reauthenticate) {
        writeStoredSession(null)
        setSession(null)
      }
      return { ok: true, ...data }
    } catch (err) {
      return { ok: false, error: err.message || 'Password update failed.' }
    }
  }

  return (
    <AuthContext.Provider value={{ user: session?.user || null, token: session?.token || null, login, logout, changePassword }}>
      {children}
    </AuthContext.Provider>
  )
}
