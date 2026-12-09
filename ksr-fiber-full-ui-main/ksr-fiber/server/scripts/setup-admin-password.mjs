#!/usr/bin/env node
/**
 * One-time Admin password bootstrap for KSR FIBER.
 *
 * Usage:
 *   set KSR_ADMIN_BOOTSTRAP_PASSWORD=YourStrongPass1!
 *   node server/scripts/setup-admin-password.mjs
 *
 * Or:
 *   node server/scripts/setup-admin-password.mjs --password "YourStrongPass1!"
 *
 * Optional:
 *   --username ksr.owner
 *   --db path/to/db.json
 *
 * Does not print the password. Refuses to overwrite an existing usable hash
 * unless --force is supplied.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyPasswordHashToRecord } from '../auth.js'
import { ensureDb, mutateDb, resolveDbPath } from '../db.js'
import { hashPassword, hasUsablePasswordHash, validatePassword } from '../password.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function parseArgs(argv) {
  const out = { force: false, username: 'ksr.owner', password: '', db: '' }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--force') out.force = true
    else if (arg === '--username') out.username = argv[++i]
    else if (arg === '--password') out.password = argv[++i]
    else if (arg === '--db') out.db = argv[++i]
  }
  return out
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const password = args.password || process.env.KSR_ADMIN_BOOTSTRAP_PASSWORD || ''
  if (!password) {
    console.error('Missing password. Set KSR_ADMIN_BOOTSTRAP_PASSWORD or pass --password.')
    process.exit(1)
  }

  const validation = validatePassword(password, { username: args.username })
  if (!validation.ok) {
    console.error(validation.error)
    process.exit(1)
  }

  const dbPath = resolveDbPath(args.db || process.env.KSR_DB_PATH || undefined)
  ensureDb(dbPath)

  const passwordHash = await hashPassword(password)
  const result = await mutateDb((db) => {
    const admin = (db.admins || []).find((a) => String(a.username).toLowerCase() === String(args.username).toLowerCase())
    if (!admin) return { error: `Admin username "${args.username}" not found.` }
    if (hasUsablePasswordHash(admin.passwordHash) && !args.force) {
      return { error: 'Admin already has a password hash. Re-run with --force to rotate.' }
    }
    applyPasswordHashToRecord(admin, passwordHash)
    db.authMeta = {
      ...(db.authMeta || {}),
      bootstrapCompletedAt: new Date().toISOString(),
    }
    return { ok: true, adminId: admin.id, username: admin.username }
  }, dbPath)

  if (result.error) {
    console.error(result.error)
    process.exit(1)
  }

  console.log(`Admin password initialized for ${result.username} (${result.adminId}).`)
  console.log(`Database: ${path.resolve(dbPath)}`)
  console.log('Clear KSR_ADMIN_BOOTSTRAP_PASSWORD from the environment after setup.')
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
