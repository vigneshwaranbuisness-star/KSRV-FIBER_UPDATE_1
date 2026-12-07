import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { handleApiRequest } from './api.js'
import { readDb, resolveUploadsDir } from './db.js'
import { TEST_PASSWORDS, createTempDbPath, seedTestPasswords } from './test-helpers.mjs'

function makeSamplePng() {
  // Valid PNG header + IHDR chunk bytes
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
  ])
}

function makeSampleJpeg() {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
    0x00, 0x48, 0x00, 0x00, 0xff, 0xd9,
  ])
}

function buildMultipartBody(boundary, fields, fileField) {
  const parts = []
  for (const [k, v] of Object.entries(fields || {})) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8')
    )
  }
  if (fileField) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${fileField.name}"; filename="${fileField.filename}"\r\nContent-Type: ${fileField.mimeType}\r\n\r\n`,
        'utf8'
      )
    )
    parts.push(fileField.buffer)
    parts.push(Buffer.from('\r\n', 'utf8'))
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'))
  return Buffer.concat(parts)
}

async function callApiRaw(dbPath, { method = 'GET', url, token, jsonBody, rawBody, contentType } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = {}
  if (token) req.headers.authorization = `Bearer ${token}`
  if (contentType) req.headers['content-type'] = contentType

  let statusCode = 200
  const headers = {}
  const resChunks = []
  const res = {
    set statusCode(code) { statusCode = code },
    get statusCode() { return statusCode },
    setHeader(k, v) { headers[k.toLowerCase()] = v },
    end(chunk) {
      if (chunk) resChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    },
  }

  const pending = handleApiRequest(req, res, { dbPath })
  if (rawBody !== undefined) {
    req.emit('data', rawBody)
  } else if (jsonBody !== undefined) {
    req.headers['content-type'] = 'application/json'
    req.emit('data', Buffer.from(JSON.stringify(jsonBody)))
  }
  req.emit('end')
  await pending

  const outBuf = Buffer.concat(resChunks)
  const isJson = String(headers['content-type'] || '').includes('application/json')
  return {
    status: statusCode,
    headers,
    buffer: outBuf,
    data: isJson && outBuf.length ? JSON.parse(outBuf.toString('utf8')) : null,
  }
}

test('Payment QR Code Upload, Client View/Download, Replace, Delete & RBAC Security', async () => {
  const dbPath = createTempDbPath()
  await seedTestPasswords(dbPath)

  const ownerToken = (await callApiRaw(dbPath, { method: 'POST', url: '/api/auth/login', jsonBody: { username: 'ksr.owner', password: TEST_PASSWORDS.owner } })).data.token
  const empToken = (await callApiRaw(dbPath, { method: 'POST', url: '/api/auth/login', jsonBody: { username: 'emp.arun', password: TEST_PASSWORDS.employee } })).data.token
  const client1Token = (await callApiRaw(dbPath, { method: 'POST', url: '/api/auth/login', jsonBody: { username: 'CRF-2026-0412', password: TEST_PASSWORDS.client } })).data.token
  const client2Token = (await callApiRaw(dbPath, { method: 'POST', url: '/api/auth/login', jsonBody: { username: 'CRF-2026-0389', password: TEST_PASSWORDS.client } })).data.token

  // Unauthenticated access rejected
  const unauthQr = await callApiRaw(dbPath, { url: '/api/payment-qr' })
  assert.equal(unauthQr.status, 401)
  const unauthImg = await callApiRaw(dbPath, { url: '/api/payment-qr/image' })
  assert.equal(unauthImg.status, 401)

  // Security: Employee and Client cannot upload/modify/delete QR Code settings
  const samplePng = makeSamplePng()
  const boundary = '----KsrTestBoundary123'
  const empUpload = await callApiRaw(dbPath, {
    method: 'POST',
    url: '/api/admin/payment-qr',
    token: empToken,
    contentType: `multipart/form-data; boundary=${boundary}`,
    rawBody: buildMultipartBody(boundary, { instructions: 'Hack' }, { name: 'file', filename: 'qr.png', mimeType: 'image/png', buffer: samplePng }),
  })
  assert.equal(empUpload.status, 403)

  const clientUpload = await callApiRaw(dbPath, {
    method: 'POST',
    url: '/api/admin/payment-qr',
    token: client1Token,
    jsonBody: { fileBase64: samplePng.toString('base64'), mimeType: 'image/png', originalFilename: 'hack.png' },
  })
  assert.equal(clientUpload.status, 403)

  // Validation: Reject non-image / spoofed file
  const invalidUpload = await callApiRaw(dbPath, {
    method: 'POST',
    url: '/api/admin/payment-qr',
    token: ownerToken,
    contentType: `multipart/form-data; boundary=${boundary}`,
    rawBody: buildMultipartBody(
      boundary,
      { instructions: 'Invalid test' },
      { name: 'file', filename: 'evil.png', mimeType: 'image/png', buffer: Buffer.from('NOT_A_PNG_FILE') }
    ),
  })
  assert.equal(invalidUpload.status, 400)

  // 1. Admin uploads valid PNG QR Code via multipart/form-data
  const uploadRes = await callApiRaw(dbPath, {
    method: 'POST',
    url: '/api/admin/payment-qr',
    token: ownerToken,
    contentType: `multipart/form-data; boundary=${boundary}`,
    rawBody: buildMultipartBody(
      boundary,
      { instructions: 'Scan & pay with GPay/PhonePe and enter UTR below.', upiId: 'ksrfiber@okaxis' },
      { name: 'file', filename: 'ksr-office-qr.png', mimeType: 'image/png', buffer: samplePng }
    ),
  })
  assert.equal(uploadRes.status, 200)
  assert.equal(uploadRes.data.qr.hasQr, true)
  assert.equal(uploadRes.data.qr.downloadFilename, 'KSR-FIBER-Payment-QR.png')
  assert.equal(uploadRes.data.qr.instructions, 'Scan & pay with GPay/PhonePe and enter UTR below.')
  assert.equal(uploadRes.data.qr.upiId, 'ksrfiber@okaxis')

  const firstStoredFilename = readDb(dbPath).paymentQr.storedFilename
  assert.ok(fs.existsSync(path.join(resolveUploadsDir(dbPath), firstStoredFilename)))

  // 2. Uploaded QR appears on EVERY Client Dashboard
  const dash1 = await callApiRaw(dbPath, { url: '/api/client/dashboard', token: client1Token })
  const dash2 = await callApiRaw(dbPath, { url: '/api/client/dashboard', token: client2Token })
  assert.equal(dash1.status, 200)
  assert.equal(dash2.status, 200)
  assert.equal(dash1.data.paymentQr.hasQr, true)
  assert.equal(dash2.data.paymentQr.hasQr, true)
  assert.equal(dash1.data.paymentQr.instructions, 'Scan & pay with GPay/PhonePe and enter UTR below.')
  assert.equal(dash2.data.paymentQr.upiId, 'ksrfiber@okaxis')

  // 3 & 4. Client can view and download exact original image bytes
  const viewImg = await callApiRaw(dbPath, { url: '/api/payment-qr/image', token: client1Token })
  assert.equal(viewImg.status, 200)
  assert.equal(viewImg.headers['content-type'], 'image/png')
  assert.equal(Buffer.compare(viewImg.buffer, samplePng), 0)

  const dlImg = await callApiRaw(dbPath, { url: '/api/payment-qr/image?download=1', token: client2Token })
  assert.equal(dlImg.status, 200)
  assert.equal(dlImg.headers['content-disposition'], 'attachment; filename="KSR-FIBER-Payment-QR.png"')
  assert.equal(Buffer.compare(dlImg.buffer, samplePng), 0)

  // 5. Replacing QR Code updates all clients & cleans up old file
  const sampleJpeg = makeSampleJpeg()
  const replaceRes = await callApiRaw(dbPath, {
    method: 'POST',
    url: '/api/admin/payment-qr',
    token: ownerToken,
    contentType: `multipart/form-data; boundary=${boundary}`,
    rawBody: buildMultipartBody(
      boundary,
      { instructions: 'Updated QR for December billing.' },
      { name: 'file', filename: 'new-qr.jpeg', mimeType: 'image/jpeg', buffer: sampleJpeg }
    ),
  })
  assert.equal(replaceRes.status, 200)
  assert.equal(replaceRes.data.qr.downloadFilename, 'KSR-FIBER-Payment-QR.jpeg')
  assert.equal(replaceRes.data.qr.mimeType, 'image/jpeg')

  const secondStoredFilename = readDb(dbPath).paymentQr.storedFilename
  assert.notEqual(secondStoredFilename, firstStoredFilename)
  assert.equal(fs.existsSync(path.join(resolveUploadsDir(dbPath), firstStoredFilename)), false)
  assert.equal(fs.existsSync(path.join(resolveUploadsDir(dbPath), secondStoredFilename)), true)

  const dash1AfterReplace = await callApiRaw(dbPath, { url: '/api/client/dashboard', token: client1Token })
  assert.equal(dash1AfterReplace.data.paymentQr.downloadFilename, 'KSR-FIBER-Payment-QR.jpeg')
  assert.equal(dash1AfterReplace.data.paymentQr.instructions, 'Updated QR for December billing.')

  const dlUpdated = await callApiRaw(dbPath, { url: '/api/payment-qr/image?download=1', token: client1Token })
  assert.equal(dlUpdated.status, 200)
  assert.equal(Buffer.compare(dlUpdated.buffer, sampleJpeg), 0)

  // 6. Employee still cannot delete QR Code
  const empDelBlocked = await callApiRaw(dbPath, { method: 'DELETE', url: '/api/admin/payment-qr', token: empToken })
  assert.equal(empDelBlocked.status, 403)

  // 7. Admin deletes QR Code -> removes file and clears from Client Dashboards, existing clients/payments intact
  const delRes = await callApiRaw(dbPath, { method: 'DELETE', url: '/api/admin/payment-qr', token: ownerToken })
  assert.equal(delRes.status, 200)
  assert.equal(delRes.data.qr.hasQr, false)
  assert.equal(fs.existsSync(path.join(resolveUploadsDir(dbPath), secondStoredFilename)), false)

  const dashAfterDel = await callApiRaw(dbPath, { url: '/api/client/dashboard', token: client1Token })
  assert.equal(dashAfterDel.data.paymentQr.hasQr, false)
  assert.equal(readDb(dbPath).clients.length, 4)
  assert.equal(readDb(dbPath).payments.length, 5)
})
