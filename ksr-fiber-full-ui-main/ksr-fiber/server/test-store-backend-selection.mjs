import test from 'node:test'
import assert from 'node:assert/strict'
import { getSelectedDataBackend, normalizeDataBackend, getDataStore } from './store/index.js'

test('backend selection defaults to json', () => {
  assert.equal(normalizeDataBackend(undefined), 'json')
  assert.equal(normalizeDataBackend(''), 'json')
  assert.equal(getSelectedDataBackend('json'), 'json')
})

test('backend selection accepts supabase explicitly', () => {
  assert.equal(normalizeDataBackend('supabase'), 'supabase')
  assert.equal(normalizeDataBackend(' SUPABASE '), 'supabase')
})

test('backend selection rejects unknown backend', () => {
  assert.throws(() => normalizeDataBackend('postgres'), /Unsupported KSR_DATA_BACKEND/)
})

test('json store is returned by default', async () => {
  const store = getDataStore({ backend: 'json' })
  assert.equal(store.backend, 'json')
  assert.equal(typeof store.readDb, 'function')
})
