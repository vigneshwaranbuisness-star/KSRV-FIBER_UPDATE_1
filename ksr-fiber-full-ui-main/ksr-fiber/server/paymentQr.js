import fs from 'node:fs'
import path from 'node:path'
import { resolveUploadsDir } from './db.js'

export const MAX_QR_BYTES = 5 * 1024 * 1024 // 5 MB

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp'])

export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' }
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' }
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp' }
  }

  return null
}

export function validateQrUpload({ buffer, mimeType = '', originalFilename = '' }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { error: 'QR code image file is empty or missing.' }
  }
  if (buffer.length > MAX_QR_BYTES) {
    return { error: 'QR code image exceeds the maximum size limit of 5 MB.' }
  }

  const normalizedMime = String(mimeType || '').trim().toLowerCase()
  if (normalizedMime && !ALLOWED_MIMES.has(normalizedMime)) {
    return { error: 'Unsupported image type. Allowed formats: PNG, JPG, JPEG, WEBP.' }
  }

  const detected = detectImageType(buffer)
  if (!detected) {
    return { error: 'Invalid or corrupted image file. Allowed formats: PNG, JPG, JPEG, WEBP.' }
  }

  if (normalizedMime) {
    const mimeCanonical = normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime
    if (mimeCanonical !== detected.mimeType) {
      return { error: 'Image file content does not match its declared file type.' }
    }
  }

  const lowerName = String(originalFilename || '').toLowerCase()
  const ext = detected.mimeType === 'image/jpeg' && lowerName.endsWith('.jpeg') ? 'jpeg' : detected.ext

  return {
    mimeType: detected.mimeType,
    ext,
    sizeBytes: buffer.length,
    originalFilename: path.basename(String(originalFilename || `qr.${ext}`)).slice(0, 120),
  }
}

export function parseMultipartBuffer(rawBuffer, contentType = '') {
  const match = String(contentType).match(/boundary=(?:"([^"]+)"|([^;\s]+))/i)
  if (!match) return null
  const boundary = match[1] || match[2]
  const boundaryBuf = Buffer.from(`--${boundary}`)

  const fields = {}
  const files = {}

  let pos = rawBuffer.indexOf(boundaryBuf)
  while (pos !== -1) {
    const nextPos = rawBuffer.indexOf(boundaryBuf, pos + boundaryBuf.length)
    if (nextPos === -1) break

    let part = rawBuffer.subarray(pos + boundaryBuf.length, nextPos)
    // Trim leading CRLF
    if (part[0] === 0x0d && part[1] === 0x0a) part = part.subarray(2)
    // Trim trailing CRLF
    if (part.length >= 2 && part[part.length - 2] === 0x0d && part[part.length - 1] === 0x0a) {
      part = part.subarray(0, part.length - 2)
    }

    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'))
    if (headerEnd === -1) {
      pos = nextPos
      continue
    }

    const headerStr = part.subarray(0, headerEnd).toString('utf8')
    const bodyBuf = part.subarray(headerEnd + 4)

    const nameMatch = headerStr.match(/name="([^"]+)"/i)
    const filenameMatch = headerStr.match(/filename="([^"]*)"/i)
    const typeMatch = headerStr.match(/Content-Type:\s*([^\r\n]+)/i)

    if (nameMatch) {
      const fieldName = nameMatch[1]
      if (filenameMatch) {
        files[fieldName] = {
          filename: filenameMatch[1],
          mimeType: typeMatch ? typeMatch[1].trim() : '',
          buffer: bodyBuf,
        }
      } else {
        fields[fieldName] = bodyBuf.toString('utf8')
      }
    }
    pos = nextPos
  }

  return { fields, files }
}

export function saveQrImageFile(buffer, ext, dbPath) {
  const uploadsDir = resolveUploadsDir(dbPath)
  const storedFilename = `payment-qr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const targetPath = path.join(uploadsDir, path.basename(storedFilename))
  fs.writeFileSync(targetPath, buffer)
  return storedFilename
}

export function deleteQrImageFile(storedFilename, dbPath) {
  if (!storedFilename) return
  const uploadsDir = resolveUploadsDir(dbPath)
  const targetPath = path.join(uploadsDir, path.basename(storedFilename))
  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath)
    } catch {
      // Ignore cleanup errors on locked files
    }
  }
}

export function readQrImageFile(storedFilename, dbPath) {
  if (!storedFilename) return null
  const uploadsDir = resolveUploadsDir(dbPath)
  const targetPath = path.join(uploadsDir, path.basename(storedFilename))
  if (!fs.existsSync(targetPath)) return null
  return fs.readFileSync(targetPath)
}

export function sanitizePublicPaymentQr(qr) {
  if (!qr || !qr.storedFilename) {
    return {
      hasQr: false,
      id: null,
      imageUrl: null,
      downloadFilename: null,
      mimeType: null,
      ext: null,
      sizeBytes: 0,
      originalFilename: '',
      instructions: qr?.instructions || '',
      upiId: qr?.upiId || 'ksrfiber@upi',
      merchantMobile: qr?.merchantMobile || '',
      uploadedAt: null,
      updatedAt: qr?.updatedAt || null,
    }
  }
  return {
    hasQr: true,
    id: qr.id,
    imageUrl: qr.imageUrl,
    downloadFilename: qr.downloadFilename || `KSR-FIBER-Payment-QR.${qr.ext || 'png'}`,
    mimeType: qr.mimeType,
    ext: qr.ext,
    sizeBytes: Number(qr.sizeBytes || 0),
    originalFilename: qr.originalFilename || '',
    instructions: qr.instructions || '',
    upiId: qr.upiId || 'ksrfiber@upi',
    merchantMobile: qr.merchantMobile || '',
    uploadedAt: qr.uploadedAt,
    updatedAt: qr.updatedAt,
  }
}
