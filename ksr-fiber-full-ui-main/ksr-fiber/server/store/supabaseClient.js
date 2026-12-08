import { createClient } from '@supabase/supabase-js'

const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']

function readEnv(name) {
  const value = process.env[name]
  return typeof value === 'string' ? value.trim() : ''
}

export function normalizeSupabaseProjectUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '')
  // Accept either project URL (https://<ref>.supabase.co) or accidental REST URL.
  return trimmed.replace(/\/rest\/v1$/i, '')
}

export function getSupabaseEnv({ required = false } = {}) {
  const rawUrl = readEnv('SUPABASE_URL')
  const env = {
    supabaseUrl: normalizeSupabaseProjectUrl(rawUrl),
    supabaseServiceRoleKey: readEnv('SUPABASE_SERVICE_ROLE_KEY'),
  }
  const missing = REQUIRED_ENV.filter((name) => !readEnv(name))
  if (required && missing.length > 0) {
    throw new Error(`Supabase backend requires server env vars: ${missing.join(', ')}.`)
  }
  if (required && env.supabaseUrl && !/^https?:\/\//i.test(env.supabaseUrl)) {
    throw new Error('SUPABASE_URL must be a valid https URL.')
  }
  return { ...env, missing, configured: missing.length === 0 }
}

let cached = null
let cachedKey = ''

export function getSupabaseAdminClient() {
  const { supabaseUrl, supabaseServiceRoleKey } = getSupabaseEnv({ required: true })
  const cacheKey = `${supabaseUrl}::${supabaseServiceRoleKey.length}`
  if (cached && cachedKey === cacheKey) return cached

  // Server-only service-role client. Never import this from frontend/browser code.
  cached = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        'X-Client-Info': 'ksr-fiber-server',
      },
    },
  })
  cachedKey = cacheKey
  return cached
}

export function resetSupabaseClientCache() {
  cached = null
  cachedKey = ''
}
