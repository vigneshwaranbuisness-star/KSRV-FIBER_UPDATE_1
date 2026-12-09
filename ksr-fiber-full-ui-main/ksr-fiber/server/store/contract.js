export const JSON_BACKEND = 'json'

export const REQUIRED_ASYNC_STORE_METHODS = Object.freeze([
  'ensureDb',
  'readDb',
  'writeDb',
  'mutateDb',
])

export const REQUIRED_SYNC_STORE_MEMBERS = Object.freeze([
  'nextSequenceId',
  'resolveDbPath',
  'resolveUploadsDir',
  'backupDatabaseFile',
  'getTodayIso',
  'EXPENSE_CATEGORIES',
])

export const REQUIRED_STORE_METADATA = Object.freeze(['backend', 'capabilities'])

export function getStoreInterfaceSpec() {
  return {
    asyncMethods: [...REQUIRED_ASYNC_STORE_METHODS],
    syncMembers: [...REQUIRED_SYNC_STORE_MEMBERS],
    metadata: [...REQUIRED_STORE_METADATA],
  }
}

export function assertStoreInterface(store, { requireEnabled = false } = {}) {
  if (!store || typeof store !== 'object') {
    throw new Error('Store must be an object.')
  }
  for (const name of REQUIRED_STORE_METADATA) {
    if (!(name in store)) throw new Error(`Store missing required metadata: ${name}`)
  }
  if (typeof store.backend !== 'string' || !store.backend.trim()) {
    throw new Error('Store backend must be a non-empty string.')
  }
  if (!store.capabilities || typeof store.capabilities !== 'object') {
    throw new Error('Store capabilities must be an object.')
  }
  for (const name of REQUIRED_ASYNC_STORE_METHODS) {
    if (typeof store[name] !== 'function') {
      throw new Error(`Store missing async method: ${name}`)
    }
  }
  for (const name of REQUIRED_SYNC_STORE_MEMBERS) {
    if (!(name in store)) throw new Error(`Store missing required member: ${name}`)
  }
  if (typeof store.nextSequenceId !== 'function') throw new Error('Store nextSequenceId must be a function.')
  if (typeof store.resolveDbPath !== 'function') throw new Error('Store resolveDbPath must be a function.')
  if (typeof store.resolveUploadsDir !== 'function') throw new Error('Store resolveUploadsDir must be a function.')
  if (typeof store.backupDatabaseFile !== 'function') throw new Error('Store backupDatabaseFile must be a function.')
  if (typeof store.getTodayIso !== 'function') throw new Error('Store getTodayIso must be a function.')
  if (!Array.isArray(store.EXPENSE_CATEGORIES)) throw new Error('Store EXPENSE_CATEGORIES must be an array.')
  if (requireEnabled && store.capabilities.enabled !== true) {
    throw new Error(`Store backend "${store.backend}" is not enabled.`)
  }
  return true
}
