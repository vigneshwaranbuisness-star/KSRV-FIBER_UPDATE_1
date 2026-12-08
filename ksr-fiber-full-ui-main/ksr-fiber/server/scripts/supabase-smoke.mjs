import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDataStore, normalizeDataBackend, SUPPORTED_DATA_BACKENDS } from '../store/index.js'
import { getSupabaseEnv } from '../store/supabaseClient.js'

function readArg(name) {
  const idx = process.argv.indexOf(`--${name}`)
  if (idx === -1) return ''
  return process.argv[idx + 1] || ''
}

// Safe local-only .env loader for smoke script convenience. Does NOT print values.
function loadDotEnvIfPresent() {
  try {
    const __dirname = path.dirname(fileURLToPath(import.meta.url))
    const envPath = path.resolve(__dirname, '..', '..', '.env')
    if (!fs.existsSync(envPath)) return
    const content = fs.readFileSync(envPath, 'utf8')
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) continue
      const key = trimmed.slice(0, eq).trim()
      const value = trimmed.slice(eq + 1).trim()
      if (!process.env[key]) process.env[key] = value
    }
  } catch {
    // ignore; explicit process env still works
  }
}

async function main() {
  loadDotEnvIfPresent()
  const backend = normalizeDataBackend(readArg('backend') || process.env.KSR_DATA_BACKEND || 'json')
  console.log(`Selected backend: ${backend}`)
  console.log(`Supported backends: ${SUPPORTED_DATA_BACKENDS.join(', ')}`)

  if (backend !== 'supabase') {
    console.log('JSON mode selected. No Supabase connection attempt made.')
    console.log('RESULT=SKIPPED')
    return
  }

  // Server-side env validation only.
  const env = getSupabaseEnv({ required: true })
  console.log(`Supabase env present: ${env.configured ? 'yes' : 'no'} (values not shown)`)

  const store = getDataStore({ backend: 'supabase' })

  // SAFE read-only check: existing real clients table count/list CRFs. No writes.
  const clients = await store.readOnlyCustomerSnapshot()
  if (!clients.ok) {
    console.log('READ_ONLY_CLIENT_CHECK=FAILED')
    console.log(`ERROR=${JSON.stringify(clients.error)}`)
    console.log('RESULT=FAILED_READ_ONLY')
    process.exitCode = 2
    return
  }
  console.log('READ_ONLY_CLIENT_CHECK=OK')
  console.log(`CLIENT_COUNT=${clients.count}`)
  console.log(`CLIENT_CRFS=${clients.crfs.join(',')}`)

  // Optional real write/read-back smoke test ONLY on a dedicated temp table.
  // This does NOT touch real customer records. It requires an existing dedicated table.
  const tableName = readArg('table') || process.env.KSR_SUPABASE_SMOKE_TABLE || 'integration_smoke_test'
  console.log(`TEMP_TABLE_SMOKE_ATTEMPT=${tableName}`)
  const smoke = await store.smokeTestTempTable({ tableName })
  if (!smoke.ok) {
    console.log('TEMP_TABLE_SMOKE=FAILED')
    console.log(`SMOKE_STAGE=${smoke.stage || 'unknown'}`)
    console.log(`ERROR=${JSON.stringify(smoke.error)}`)
    console.log('RESULT=READ_ONLY_OK_WRITE_SMOKE_NOT_CONFIRMED')
    process.exitCode = 3
    return
  }

  console.log('TEMP_TABLE_SMOKE=OK')
  console.log(`SMOKE_MARKER=${smoke.marker}`)
  console.log('RESULT=SUCCESS_READ_WRITE_READBACK')
}

main().catch((err) => {
  console.error('SMOKE_ERROR=' + (err?.message || String(err)))
  process.exitCode = 1
})
