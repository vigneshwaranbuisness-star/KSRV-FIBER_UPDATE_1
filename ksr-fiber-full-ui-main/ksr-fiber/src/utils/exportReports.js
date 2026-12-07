import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

const COMPANY = 'KSR FIBER — Cable TV Operations'
const formatInrText = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`

function timestampLabel() {
  return new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
}

export function exportToExcel({ filename, title, subtitle = '', columns, rows, totalsRow = null }) {
  const sheetRows = [
    [COMPANY],
    [title],
    [subtitle || `Generated: ${timestampLabel()}`],
    [],
    columns.map((c) => c.header),
    ...rows.map((r) => columns.map((c) => (typeof c.accessor === 'function' ? c.accessor(r) : r[c.key] ?? ''))),
  ]
  if (totalsRow) {
    sheetRows.push(totalsRow)
  }

  const ws = XLSX.utils.aoa_to_sheet(sheetRows)
  ws['!cols'] = columns.map((c) => ({ wch: c.width || 18 }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Report')
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`)
}

export function exportToPdf({ filename, title, subtitle = '', columns, rows, summaryLines = [] }) {
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' })

  doc.setFillColor(20, 43, 74) // #142B4A navy
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 26, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(14)
  doc.text('KSR FIBER', 14, 11)
  doc.setFontSize(9)
  doc.text('Cable TV Business Management System', 14, 17)
  doc.text(`Generated: ${timestampLabel()}`, doc.internal.pageSize.getWidth() - 14, 17, { align: 'right' })

  doc.setTextColor(23, 36, 58)
  doc.setFontSize(13)
  doc.text(title, 14, 35)
  if (subtitle) {
    doc.setFontSize(9)
    doc.setTextColor(82, 96, 117)
    doc.text(subtitle, 14, 41)
  }

  autoTable(doc, {
    startY: subtitle ? 46 : 41,
    head: [columns.map((c) => c.header)],
    body: rows.map((r) =>
      columns.map((c) => {
        const val = typeof c.pdfAccessor === 'function'
          ? c.pdfAccessor(r)
          : typeof c.accessor === 'function'
            ? c.accessor(r)
            : r[c.key] ?? ''
        return String(val)
      })
    ),
    headStyles: { fillColor: [8, 102, 217], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [23, 36, 58] },
    alternateRowStyles: { fillColor: [245, 247, 252] },
    margin: { left: 14, right: 14 },
  })

  if (summaryLines.length) {
    let y = (doc.lastAutoTable?.finalY || 50) + 8
    doc.setFontSize(9.5)
    doc.setTextColor(23, 36, 58)
    for (const line of summaryLines) {
      doc.text(line, 14, y)
      y += 5.5
    }
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`)
}

export function downloadReceiptPdf(receipt) {
  const doc = new jsPDF({ orientation: 'portrait' })

  doc.setFillColor(20, 43, 74)
  doc.rect(0, 0, 210, 32, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(16)
  doc.text('KSR FIBER', 16, 14)
  doc.setFontSize(9.5)
  doc.text('Official Digital Payment Receipt • Cable TV Operations', 16, 22)
  doc.setFontSize(10)
  doc.text(receipt.receiptNumber || receipt.inv, 194, 15, { align: 'right' })
  doc.setFontSize(8.5)
  doc.text(`Status: ${receipt.paymentStatus}`, 194, 22, { align: 'right' })

  const rows = [
    ['Receipt Number', receipt.receiptNumber || '—'],
    ['Invoice Reference', receipt.inv || '—'],
    ['Customer Name', receipt.customerName || '—'],
    ['Customer ID (CRF)', receipt.crf || '—'],
    ['BOX Number', receipt.boxNumber || receipt.connectionNumber || '—'],
    ['TV Plan', receipt.plan || '—'],
    ['Billing Month', receipt.billingMonth || '—'],
    ['Payment Date', receipt.paymentDate || '—'],
    ['Payment Method', receipt.method || '—'],
    ['Transaction ID', receipt.transactionId || 'N/A'],
    ['Amount Paid', formatInrText(receipt.amountPaid)],
    ['Remaining Balance', formatInrText(receipt.remainingBalance)],
    ['Payment Status', receipt.paymentStatus || '—'],
    ['Verified By', receipt.verifiedBy || 'KSR FIBER Admin'],
  ]

  autoTable(doc, {
    startY: 42,
    head: [['Receipt Field', 'Details']],
    body: rows,
    headStyles: { fillColor: [8, 102, 217], textColor: 255, fontSize: 10 },
    bodyStyles: { fontSize: 9.5, textColor: [23, 36, 58] },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 70 } },
    alternateRowStyles: { fillColor: [245, 247, 252] },
    margin: { left: 16, right: 16 },
  })

  const finalY = (doc.lastAutoTable?.finalY || 170) + 12
  doc.setFontSize(8.5)
  doc.setTextColor(82, 96, 117)
  doc.text('This is a system-generated digital receipt issued after payment verification.', 16, finalY)
  doc.save(`${receipt.receiptNumber || receipt.inv}.pdf`)
}
