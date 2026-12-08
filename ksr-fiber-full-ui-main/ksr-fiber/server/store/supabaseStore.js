import { getSupabaseAdminClient, getSupabaseEnv } from './supabaseClient.js'
import { COLLECTION_TABLE_MAP, SUPABASE_TABLES } from './mappers.js'

export const SUPABASE_BACKEND = 'supabase'

/**
 * Phase 2A foundation: safe, read-oriented Supabase adapter.
 *
 * IMPORTANT:
 * - Does not migrate data.
 * - Does not switch live app behavior by default.
 * - Mutation methods throw a clear "not enabled" error until Phase 2B.
 * - Smoke test uses a dedicated temporary table/record and never touches customer tables.
 */
export function getSupabaseStore() {
  const env = getSupabaseEnv({ required: false })

  return {
    backend: SUPABASE_BACKEND,
    env,

    async ensureReady() {
      getSupabaseEnv({ required: true })
      return { ok: true }
    },

    // Read-only introspection helper used by smoke/diagnostics.
    async getTableCount(table, { head = true } = {}) {
      getSupabaseEnv({ required: true })
      if (!SUPABASE_TABLES.includes(table)) throw new Error(`Unsupported table for count: ${table}`)
      const supabase = getSupabaseAdminClient()
      const res = await supabase.from(table).select('*', { count: 'exact', head })
      if (res.error) return { ok: false, table, error: normalizeError(res.error) }
      return { ok: true, table, count: res.count ?? 0 }
    },

    async listTableRows(table, { columns = '*', limit = 1000, orderBy } = {}) {
      getSupabaseEnv({ required: true })
      if (!SUPABASE_TABLES.includes(table)) throw new Error(`Unsupported table for read: ${table}`)
      const supabase = getSupabaseAdminClient()
      let q = supabase.from(table).select(columns).limit(limit)
      if (orderBy) q = q.order(orderBy, { ascending: true })
      const { data, error } = await q
      if (error) return { ok: false, table, error: normalizeError(error) }
      return { ok: true, table, rows: data || [] }
    },

    // Safe smoke test: uses a dedicated temporary test table name only.
    // It will NOT create the table automatically and will NOT touch real tables.
    async smokeTestTempTable({ tableName = 'integration_smoke_test' } = {}) {
      getSupabaseEnv({ required: true })
      assertSafeSmokeTableName(tableName)
      const supabase = getSupabaseAdminClient()
      const marker = `ksr-smoke-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      const payload = { marker, created_at: new Date().toISOString(), source: 'ksr-fiber-phase2a' }

      const insert = await supabase.from(tableName).insert(payload).select('*').limit(1)
      if (insert.error) return { ok: false, stage: 'insert', tableName, marker, error: normalizeError(insert.error) }
      const inserted = Array.isArray(insert.data) ? insert.data[0] : insert.data
      if (!inserted) return { ok: false, stage: 'insert', tableName, marker, error: { message: 'Insert returned no row' } }

      const readBack = await supabase.from(tableName).select('*').eq('marker', marker).limit(1)
      if (readBack.error) return { ok: false, stage: 'read-back', tableName, marker, error: normalizeError(readBack.error) }
      const row = Array.isArray(readBack.data) ? readBack.data[0] : readBack.data
      if (!row || row.marker !== marker) return { ok: false, stage: 'read-back', tableName, marker, error: { message: 'Read-back row mismatch' } }

      const cleanup = await supabase.from(tableName).delete().eq('marker', marker)
      if (cleanup.error) return { ok: false, stage: 'cleanup', tableName, marker, error: normalizeError(cleanup.error) }

      return { ok: true, tableName, marker, insertedId: inserted.id ?? null }
    },

    async readOnlyCustomerSnapshot() {
      // Safe read-only helper: reads existing real client records only.
      const result = await this.listTableRows('clients', { columns: 'crf,name,box_number,area,status', orderBy: 'crf', limit: 2000 })
      if (!result.ok) return result
      return { ok: true, count: result.rows.length, crfs: result.rows.map((r) => r.crf) }
    },

    // Not enabled in Phase 2A. Prevent accidental use.
    async readDb() {
      throw notEnabledError()
    },
    async writeDb() {
      throw notEnabledError()
    },
    async mutateDb() {
      throw notEnabledError()
    },
  }
}

export function normalizeError(error) {
  if (!error) return { message: 'Unknown error' }
  return {
    message: error.message || String(error),
    code: error.code || null,
    details: error.details || null,
    hint: error.hint || null,
  }
}

export function assertSafeSmokeTableName(tableName) {
  const allowed = new Set(['integration_smoke_test', 'ksr_integration_smoke_test'])
  if (!allowed.has(String(tableName))) {
    throw new Error('Unsafe smoke test table name. Only dedicated temporary smoke-test tables are allowed.')
  }
}

function notEnabledError() {
  return new Error('Supabase data backend is not enabled for live app operations in Phase 2A. JSON remains the default backend.')
}

export function describeSupabaseMapping() {
  return { tables: SUPABASE_TABLES, collectionTableMap: COLLECTION_TABLE_MAP }
}
