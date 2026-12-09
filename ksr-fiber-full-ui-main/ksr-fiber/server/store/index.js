import { getJsonStore, JSON_BACKEND } from './jsonStore.js'
import { getSupabaseStore, SUPABASE_BACKEND } from './supabaseStore.js'
import { assertStoreInterface, getStoreInterfaceSpec } from './contract.js'

export const SUPPORTED_DATA_BACKENDS = Object.freeze([JSON_BACKEND, SUPABASE_BACKEND])

export function normalizeDataBackend(value = process.env.KSR_DATA_BACKEND) {
  const normalized = String(value || JSON_BACKEND).trim().toLowerCase()
  if (!SUPPORTED_DATA_BACKENDS.includes(normalized)) {
    throw new Error(`Unsupported KSR_DATA_BACKEND "${value}". Supported values: ${SUPPORTED_DATA_BACKENDS.join(', ')}.`)
  }
  return normalized
}

export function getSelectedDataBackend(value = process.env.KSR_DATA_BACKEND) {
  return normalizeDataBackend(value)
}

export function getDataStore({ backend = process.env.KSR_DATA_BACKEND } = {}) {
  const selected = normalizeDataBackend(backend)
  const store = selected === SUPABASE_BACKEND ? getSupabaseStore() : getJsonStore()
  // Defensive: store must satisfy the Phase 1 interface shape.
  assertStoreInterface(store, { requireEnabled: selected === JSON_BACKEND })
  return store
}

export function isSupabaseBackendSelected(value = process.env.KSR_DATA_BACKEND) {
  return normalizeDataBackend(value) === SUPABASE_BACKEND
}

// Phase 2A runtime helper: JSON is the only active backend.
// This intentionally ignores env selection for runtime calls to avoid accidental Supabase activation.
export function getRuntimeDataStore() {
  return getDataStore({ backend: JSON_BACKEND })
}

export { JSON_BACKEND, SUPABASE_BACKEND, getStoreInterfaceSpec }
