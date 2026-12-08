import { ensureDb as ensureJsonDb, readDb as readJsonDb, writeDb as writeJsonDb, mutateDb as mutateJsonDb, nextSequenceId, resolveDbPath, resolveUploadsDir, backupDatabaseFile, getTodayIso, EXPENSE_CATEGORIES } from '../db.js'

export const JSON_BACKEND = 'json'

export function getJsonStore() {
  return {
    backend: JSON_BACKEND,
    ensureDb: async (dbPath) => ensureJsonDb(resolveDbPath(dbPath)),
    readDb: async (dbPath) => readJsonDb(resolveDbPath(dbPath)),
    writeDb: async (data, dbPath) => writeJsonDb(data, resolveDbPath(dbPath)),
    mutateDb: async (mutator, dbPath) => mutateJsonDb(mutator, resolveDbPath(dbPath)),
    nextSequenceId,
    resolveDbPath,
    resolveUploadsDir,
    backupDatabaseFile,
    getTodayIso,
    EXPENSE_CATEGORIES,
  }
}
