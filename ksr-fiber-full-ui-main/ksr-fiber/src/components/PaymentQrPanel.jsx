import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Eye, ImagePlus, QrCode, RefreshCw, Save, Trash2, Upload, ZoomIn } from 'lucide-react'
import { apiFetch, downloadAuthenticatedFile, fetchAuthenticatedImageUrl } from '../api/client.js'
import { Badge, Modal } from './ui.jsx'

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
const MAX_BYTES = 5 * 1024 * 1024

function formatBytes(bytes) {
  if (!bytes) return '0 KB'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function useAuthQrImage(imageUrl) {
  const [src, setSrc] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!imageUrl) {
      setSrc('')
      return undefined
    }
    let active = true
    let objectUrl = ''
    setLoading(true)
    fetchAuthenticatedImageUrl(imageUrl)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url)
          return
        }
        objectUrl = url
        setSrc(url)
      })
      .catch(() => {
        if (active) setSrc('')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [imageUrl])

  return { src, loading }
}

export function AdminPaymentQrManager({ qr: initialQr = null, onUpdated }) {
  const fileInputRef = useRef(null)
  const [qr, setQr] = useState(initialQr)
  const [instructions, setInstructions] = useState(initialQr?.instructions || '')
  const [upiId, setUpiId] = useState(initialQr?.upiId || 'ksrfiber@upi')
  const [merchantMobile, setMerchantMobile] = useState(initialQr?.merchantMobile || '')

  const [selectedFile, setSelectedFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const syncQrState = useCallback((nextQr) => {
    setQr(nextQr)
    setInstructions(nextQr?.instructions || '')
    setUpiId(nextQr?.upiId || 'ksrfiber@upi')
    setMerchantMobile(nextQr?.merchantMobile || '')
  }, [])

  useEffect(() => {
    if (initialQr) syncQrState(initialQr)
  }, [initialQr, syncQrState])

  useEffect(() => {
    if (!initialQr) {
      apiFetch('/api/admin/payment-qr')
        .then((res) => syncQrState(res.qr))
        .catch(() => {})
    }
  }, [initialQr, syncQrState])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const { src: liveImageSrc, loading: imageLoading } = useAuthQrImage(qr?.hasQr ? qr.imageUrl : '')

  const handleFileChange = (e) => {
    setFeedback(null)
    const file = e.target.files?.[0]
    if (!file) return

    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      setFeedback({ type: 'error', text: 'Invalid file format. Please upload a PNG, JPG, JPEG, or WEBP image.' })
      e.target.value = ''
      return
    }
    if (file.size > MAX_BYTES) {
      setFeedback({ type: 'error', text: 'File is too large. Maximum allowed QR image size is 5 MB.' })
      e.target.value = ''
      return
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setSelectedFile(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  const clearPendingFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setSelectedFile(null)
    setPreviewUrl('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleSavePublish = async (e) => {
    e.preventDefault()
    setFeedback(null)
    if (!selectedFile && !qr?.hasQr) {
      setFeedback({ type: 'error', text: 'Please select a QR code image (PNG, JPG, JPEG, or WEBP) before publishing.' })
      return
    }

    setSaving(true)
    try {
      const formData = new FormData()
      if (selectedFile) formData.append('file', selectedFile)
      formData.append('instructions', instructions)
      formData.append('upiId', upiId)
      formData.append('merchantMobile', merchantMobile)

      const res = await apiFetch('/api/admin/payment-qr', {
        method: selectedFile ? 'POST' : 'PUT',
        body: formData,
      })
      clearPendingFile()
      syncQrState(res.qr)
      if (onUpdated) await onUpdated(res.qr)
      setFeedback({
        type: 'success',
        text: selectedFile
          ? 'Payment QR Code published! It is now visible to all clients on their dashboard.'
          : 'Payment instructions and UPI details updated.',
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteQr = async () => {
    setDeleting(true)
    setFeedback(null)
    try {
      const res = await apiFetch('/api/admin/payment-qr', { method: 'DELETE' })
      clearPendingFile()
      syncQrState(res.qr)
      setConfirmDelete(false)
      if (onUpdated) await onUpdated(res.qr)
      setFeedback({ type: 'success', text: 'Payment QR Code deleted.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setDeleting(false)
    }
  }

  const displayedSrc = previewUrl || liveImageSrc

  return (
    <section className="card flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-accent" />
            <h3 className="font-headline text-base font-semibold">Payment QR Code Management</h3>
          </div>
          <p className="text-[11px] text-ink2">
            Upload, preview, replace, or delete the official payment QR code shown in every Client Dashboard (PNG, JPG, JPEG, WEBP • max 5 MB)
          </p>
        </div>
        <Badge tone={qr?.hasQr ? 'success' : 'warning'}>
          {qr?.hasQr ? 'Published to Clients' : 'No QR Published'}
        </Badge>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-danger/30 bg-danger-bg text-danger-fg'
              : 'border-success/30 bg-success-bg text-success-fg'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => setFeedback(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="flex flex-col items-center gap-3 rounded-lg border border-line bg-canvas p-5 lg:col-span-5">
          <div className="flex w-full items-center justify-between text-xs font-semibold text-ink2">
            <span>{previewUrl ? 'New QR Preview (Unsaved)' : 'Current Published QR Code'}</span>
            {previewUrl && <Badge tone="warning">Preview</Badge>}
          </div>

          <div className="flex h-60 w-60 items-center justify-center overflow-hidden rounded-lg border border-line bg-white p-3 shadow-sm">
            {displayedSrc ? (
              <img
                src={displayedSrc}
                alt="KSR FIBER Payment QR Code"
                className="max-h-full max-w-full object-contain"
              />
            ) : imageLoading ? (
              <span className="text-xs text-ink2">Loading QR image...</span>
            ) : (
              <div className="flex flex-col items-center gap-2 text-center text-ink2">
                <QrCode className="h-10 w-10 text-muted" />
                <span className="text-xs">No QR code uploaded yet</span>
              </div>
            )}
          </div>

          {selectedFile ? (
            <div className="flex w-full flex-col items-center gap-2 text-center">
              <span className="text-xs text-ink2">
                Selected: <strong className="text-ink">{selectedFile.name}</strong> ({formatBytes(selectedFile.size)})
              </span>
              <button type="button" className="btn-outline px-3 py-1 text-xs" onClick={clearPendingFile}>
                Cancel New Image
              </button>
            </div>
          ) : qr?.hasQr ? (
            <div className="flex flex-col items-center gap-1 text-center text-[11px] text-ink2">
              <span>
                {qr.originalFilename} • {qr.ext?.toUpperCase()} • {formatBytes(qr.sizeBytes)}
              </span>
              {qr.updatedAt && (
                <span>Updated {new Date(qr.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="btn-outline px-3 py-1.5 text-xs"
              onClick={() => fileInputRef.current?.click()}
            >
              {qr?.hasQr ? <RefreshCw className="h-3.5 w-3.5" /> : <ImagePlus className="h-3.5 w-3.5" />}
              {qr?.hasQr ? 'Replace QR Code' : 'Upload QR Code'}
            </button>
            {qr?.hasQr && (
              <button
                type="button"
                className="btn-outline px-3 py-1.5 text-xs text-danger"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />Delete QR
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSavePublish} className="flex flex-col justify-between gap-4 lg:col-span-7">
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Official UPI ID</span>
                <input
                  type="text"
                  className="input px-3.5"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="ksrfiber@upi"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Merchant / GPay Number (Optional)</span>
                <input
                  type="tel"
                  className="input px-3.5"
                  value={merchantMobile}
                  onChange={(e) => setMerchantMobile(e.target.value)}
                  placeholder="e.g. 98400 10000"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">Payment Instructions / Description</span>
              <textarea
                rows={4}
                className="input px-3.5 py-2"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="e.g. Scan this QR code using Google Pay, PhonePe, or Paytm. After paying, enter your 12-digit UPI Transaction Reference ID below for verification."
              />
              <span className="text-[11px] text-ink2">
                Displayed directly beside the QR code on every Client Dashboard.
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
            {qr?.hasQr && liveImageSrc && !selectedFile && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => downloadAuthenticatedFile('/api/payment-qr/image?download=1', qr.downloadFilename)}
              >
                <Download className="h-4 w-4" />Download Current QR
              </button>
            )}
            <button type="submit" className="btn-primary" disabled={saving}>
              {selectedFile ? <Upload className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              {saving ? 'Publishing...' : selectedFile ? 'Save & Publish QR Code' : 'Save & Publish'}
            </button>
          </div>
        </form>
      </div>

      {confirmDelete && (
        <Modal title="Delete Payment QR Code" onClose={() => setConfirmDelete(false)}>
          <p className="mb-4 text-sm text-ink2">
            Are you sure you want to delete the published Payment QR Code? Clients will no longer see a QR code in their Scan &amp; Pay section until you upload a new one.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button
              type="button"
              className="btn-primary bg-danger hover:bg-danger/90"
              onClick={handleDeleteQr}
              disabled={deleting}
            >
              {deleting ? 'Deleting...' : 'Delete QR Code'}
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}

export function ClientScanAndPay({ qr }) {
  const [previewOpen, setPreviewOpen] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')

  const { src: qrImageSrc, loading: qrLoading } = useAuthQrImage(qr?.hasQr ? qr.imageUrl : '')

  const handleDownload = async () => {
    if (!qr?.hasQr) return
    setDownloading(true)
    setDownloadError('')
    try {
      await downloadAuthenticatedFile(
        '/api/payment-qr/image?download=1',
        qr.downloadFilename || `KSR-FIBER-Payment-QR.${qr.ext || 'png'}`
      )
    } catch (err) {
      setDownloadError(err.message)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <section className="card flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
        <div>
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-accent" />
            <h3 className="font-headline text-base font-semibold">Scan &amp; Pay</h3>
          </div>
          <p className="text-[11px] text-ink2">
            Scan the official KSR FIBER QR code with any UPI app or download it to pay from your gallery
          </p>
        </div>
        {qr?.upiId && (
          <span className="rounded-md border border-line bg-canvas px-2.5 py-1 font-mono text-xs font-semibold text-ink">
            UPI: {qr.upiId}
          </span>
        )}
      </div>

      {downloadError && (
        <p className="rounded border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger-fg" role="alert">
          {downloadError}
        </p>
      )}

      {qr?.hasQr ? (
        <div className="grid items-center gap-6 md:grid-cols-12">
          <div className="flex flex-col items-center gap-3 md:col-span-5">
            <button
              type="button"
              onClick={() => qrImageSrc && setPreviewOpen(true)}
              className="group relative flex h-64 w-64 max-w-full items-center justify-center overflow-hidden rounded-xl border border-line bg-white p-3 shadow-sm transition-shadow hover:border-accent hover:shadow-md"
              aria-label="Open larger QR code preview"
            >
              {qrImageSrc ? (
                <>
                  <img
                    src={qrImageSrc}
                    alt="KSR FIBER Official Payment QR Code"
                    className="max-h-full max-w-full object-contain"
                  />
                  <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-navy/85 px-2.5 py-1 text-[11px] font-medium text-white opacity-90 transition-opacity group-hover:opacity-100">
                    <ZoomIn className="h-3 w-3" />Tap to enlarge
                  </span>
                </>
              ) : qrLoading ? (
                <span className="text-xs text-ink2">Loading QR Code...</span>
              ) : (
                <span className="text-xs text-ink2">Unable to load QR preview</span>
              )}
            </button>

            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className="btn-primary"
                onClick={handleDownload}
                disabled={downloading || !qrImageSrc}
              >
                <Download className="h-4 w-4" />
                {downloading ? 'Downloading...' : 'Download QR Code'}
              </button>
              {qrImageSrc && (
                <button type="button" className="btn-outline" onClick={() => setPreviewOpen(true)}>
                  <Eye className="h-4 w-4" />Large View
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 md:col-span-7">
            <div className="rounded-lg border border-line bg-canvas p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-ink2">Payment Instructions</div>
              <p className="mt-1.5 whitespace-pre-line text-sm text-ink">
                {qr.instructions || 'Scan this QR code using Google Pay, PhonePe, Paytm, or any UPI app. After completing the payment, submit your UPI Transaction Reference ID below for verification.'}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-canvas px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-ink2">Official UPI ID</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-ink">{qr.upiId || 'ksrfiber@upi'}</div>
              </div>
              {qr.merchantMobile && (
                <div className="rounded-lg border border-line bg-canvas px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold text-ink2">Merchant Mobile</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-ink">{qr.merchantMobile}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line bg-canvas px-4 py-8 text-center">
          <QrCode className="h-8 w-8 text-muted" />
          <div className="text-sm font-medium text-ink">Payment QR Code is not uploaded yet</div>
          <p className="max-w-md text-xs text-ink2">
            You can still pay using the official KSR FIBER UPI ID <span className="font-mono font-semibold text-ink">{qr?.upiId || 'ksrfiber@upi'}</span> and submit your transaction reference below.
          </p>
        </div>
      )}

      {previewOpen && qrImageSrc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy/70 p-4"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="card flex w-full max-w-md flex-col items-center gap-4 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex w-full items-center justify-between border-b border-line pb-3">
              <div>
                <h3 className="font-headline text-lg font-semibold">KSR FIBER — Scan &amp; Pay</h3>
                <p className="text-xs text-ink2">UPI ID: {qr.upiId || 'ksrfiber@upi'}</p>
              </div>
              <button type="button" className="btn-outline px-3 py-1 text-xs" onClick={() => setPreviewOpen(false)}>
                Close
              </button>
            </div>
            <div className="flex max-h-[60vh] w-full items-center justify-center rounded-xl border border-line bg-white p-4">
              <img
                src={qrImageSrc}
                alt="KSR FIBER Large Payment QR Code"
                className="max-h-[52vh] w-auto max-w-full object-contain"
              />
            </div>
            {qr.instructions && (
              <p className="w-full rounded-lg border border-line bg-canvas p-3 text-xs text-ink2">
                {qr.instructions}
              </p>
            )}
            <button
              type="button"
              className="btn-primary w-full"
              onClick={handleDownload}
              disabled={downloading}
            >
              <Download className="h-4 w-4" />
              {downloading ? 'Downloading...' : 'Download QR Code'}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
