import { getRuntimeDataStore } from './store/index.js'

const store = getRuntimeDataStore()

export const EXPENSE_CATEGORIES = store.EXPENSE_CATEGORIES
export const getTodayIso = (...args) => store.getTodayIso(...args)
export const nextSequenceId = (...args) => store.nextSequenceId(...args)
export const resolveDbPath = (...args) => store.resolveDbPath(...args)
export const resolveUploadsDir = (...args) => store.resolveUploadsDir(...args)
export const backupDatabaseFile = (...args) => store.backupDatabaseFile(...args)

export async function ensureDb(dbPath) {
  return store.ensureDb(dbPath)
}

export async function readDb(dbPath) {
  return store.readDb(dbPath)
}

export async function writeDb(data, dbPath) {
  return store.writeDb(data, dbPath)
}

export async function mutateDb(mutator, dbPath) {
  return store.mutateDb(mutator, dbPath)
}
