import { ensureDb as ensureJsonDb, readDb as readJsonDb, writeDb as writeJsonDb, mutateDb as mutateJsonDb, nextSequenceId, resolveDbPath, resolveUploadsDir, backupDatabaseFile, getTodayIso, EXPENSE_CATEGORIES } from '../db.js'
import { assertStoreInterface } from './contract.js'

export const JSON_BACKEND = 'json'

/**
 * JSON file store adapter (active/default backend).
 * Preserves existing db.js behavior and data shape exactly by delegating to it.
 */
export function createJsonStore() {
  const store = {
    backend: JSON_BACKEND,
    capabilities: Object.freeze({
      enabled: true,
      read: true,
      write: true,
      transactions: 'single-process-serialized-queue',
      mode: 'json',
    }),
    ensureDb: async (dbPath) => ensureJsonDb(resolveDbPath(dbPath)),
    readDb: async (dbPath) => readJsonDb(resolveDbPath(dbPath)),
    // Delegates to db.js which serializes writes per db path.
    writeDb: async (data, dbPath) => writeJsonDb(data, resolveDbPath(dbPath)),
    // Supports sync/async mutators; delegates to db.js serialized mutate lock.
    mutateDb: async (mutator, dbPath) => mutateJsonDb(mutator, resolveDbPath(dbPath)),
    nextSequenceId,
    resolveDbPath,
    resolveUploadsDir,
    backupDatabaseFile,
    getTodayIso,
    EXPENSE_CATEGORIES,
  }

  assertStoreInterface(store, { requireEnabled: true })
  return Object.freeze(store)
}

let singleton = null

export function getJsonStore() {
  if (!singleton) singleton = createJsonStore()
  return singleton
}
