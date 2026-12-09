const SESSION_KEY = 'ksr_session'

export function readStoredSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function writeStoredSession(session) {
  try {
    if (!session) sessionStorage.removeItem(SESSION_KEY)
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // Ignore storage quota / private mode issues
  }
}

export async function apiFetch(path, { method = 'GET', body, token, idempotencyKey, headers: extraHeaders } = {}) {
  const activeToken = token ?? readStoredSession()?.token
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  const headers = { ...(isFormData ? {} : { 'Content-Type': 'application/json' }), ...(extraHeaders || {}) }
  if (activeToken) headers.Authorization = `Bearer ${activeToken}`
  if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey)

  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && activeToken && !path.startsWith('/api/auth/login')) {
      writeStoredSession(null)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ksr-session-revoked', { detail: data.error || 'Session expired.' }))
      }
    }
    const err = new Error(data.error || `Request failed (${res.status})`)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

export async function fetchAuthenticatedImageUrl(path, token) {
  const activeToken = token ?? readStoredSession()?.token
  const headers = activeToken ? { Authorization: `Bearer ${activeToken}` } : {}
  const res = await fetch(path, { headers, cache: 'no-store' })
  if (!res.ok) {
    throw new Error(`Unable to load image (${res.status})`)
  }
  const blob = await res.blob()
  return URL.createObjectURL(blob)
}

export async function downloadAuthenticatedFile(path, filename, token) {
  const activeToken = token ?? readStoredSession()?.token
  const headers = activeToken ? { Authorization: `Bearer ${activeToken}` } : {}
  const res = await fetch(path, { headers, cache: 'no-store' })
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}))
    throw new Error(errData.error || `Download failed (${res.status})`)
  }
  const blob = await res.blob()
  const blobUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = blobUrl
  link.download = filename || 'KSR-FIBER-Payment-QR.png'
  link.rel = 'noopener noreferrer'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000)
}
