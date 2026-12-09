import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { getSelectedDataBackend, normalizeDataBackend, getDataStore, getRuntimeDataStore, SUPABASE_BACKEND } from './store/index.js'
import { assertStoreInterface, getStoreInterfaceSpec } from './store/contract.js'
import { getJsonStore } from './store/jsonStore.js'

test('backend selection defaults to json', () => {
  assert.equal(normalizeDataBackend(undefined), 'json')
  assert.equal(normalizeDataBackend(''), 'json')
  assert.equal(getSelectedDataBackend('json'), 'json')
})

test('backend selection accepts supabase explicitly (selection only; not enabled)', () => {
  assert.equal(normalizeDataBackend('supabase'), 'supabase')
  assert.equal(normalizeDataBackend(' SUPABASE '), 'supabase')
})

test('backend selection rejects unknown backend', () => {
  assert.throws(() => normalizeDataBackend('postgres'), /Unsupported KSR_DATA_BACKEND/)
})

test('json store is returned by default and satisfies interface', async () => {
  const store = getDataStore({ backend: 'json' })
  assert.equal(store.backend, 'json')
  assert.equal(store.capabilities.enabled, true)
  assert.deepEqual(getStoreInterfaceSpec().asyncMethods, ['ensureDb', 'readDb', 'writeDb', 'mutateDb'])
  assertStoreInterface(store, { requireEnabled: true })
  assert.equal(typeof store.readDb, 'function')
})

test('json adapter preserves existing db behavior (ensure/read/mutate/write/sequence)', async () => {
  const store = getJsonStore()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksr-store-json-'))
  const dbPath = path.join(dir, 'db.json')

  await store.ensureDb(dbPath)
  const db = await store.readDb(dbPath)
  assert.equal(Array.isArray(db.clients), true)
  assert.equal(Array.isArray(db.payments), true)

  const before = db.auditLogs.length
  const out = await store.mutateDb((live) => {
    live.auditLogs.unshift({
      logId: store.nextSequenceId(live.auditLogs, 'logId', 'AUD'),
      action: 'STORE_INTERFACE_TEST',
      actorId: 'TEST',
      actorRole: 'owner',
      actorName: 'Test',
      employeeId: null,
      clientIds: [],
      details: 'json adapter mutate',
      status: 'Allowed',
      timestamp: new Date().toISOString(),
    })
    return live.auditLogs[0].logId
  }, dbPath)
  assert.match(out, /^AUD-/)

  const after = await store.readDb(dbPath)
  assert.equal(after.auditLogs.length, before + 1)
  assert.equal(after.auditLogs[0].action, 'STORE_INTERFACE_TEST')

  // explicit write path still works
  after.reminderSettings.updatedBy = 'TEST'
  await store.writeDb(after, dbPath)
  const reread = await store.readDb(dbPath)
  assert.equal(reread.reminderSettings.updatedBy, 'TEST')
})

test('supabase store remains inactive and throws for live db operations', async () => {
  const store = getDataStore({ backend: 'supabase' })
  assert.equal(store.backend, 'supabase')
  assert.equal(store.capabilities.enabled, false)
  assertStoreInterface(store, { requireEnabled: false })
  await assert.rejects(() => store.readDb(), /not enabled/i)
  await assert.rejects(() => store.writeDb({}), /not enabled/i)
  await assert.rejects(() => store.mutateDb(() => {}), /not enabled/i)
  await assert.rejects(() => store.ensureDb(), /not enabled/i)
})

test('runtime store is hard-pinned to JSON even if env selects supabase', async () => {
  const prev = process.env.KSR_DATA_BACKEND
  process.env.KSR_DATA_BACKEND = SUPABASE_BACKEND
  try {
    const store = getRuntimeDataStore()
    assert.equal(store.backend, 'json')
    assert.equal(store.capabilities.enabled, true)
  } finally {
    if (prev === undefined) delete process.env.KSR_DATA_BACKEND
    else process.env.KSR_DATA_BACKEND = prev
  }
})
