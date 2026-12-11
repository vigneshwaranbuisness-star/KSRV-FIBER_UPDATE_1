import { getTodayIso, nextSequenceId } from './runtimeDb.js'
import { appendAuditLog } from './accessControl.js'
import { getRuntimeDataStore } from './store/index.js'

function diffDays(targetIso, todayIso) {
  const t = Date.parse(`${targetIso}T00:00:00Z`)
  const n = Date.parse(`${todayIso}T00:00:00Z`)
  if (Number.isNaN(t) || Number.isNaN(n)) return null
  return Math.round((t - n) / 86400000)
}

export function evaluateDueStage(dueDateStr, todayStr, schedules) {
  const delta = diffDays(dueDateStr, todayStr)
  if (delta === null) return null
  if (delta === 7 && schedules?.daysBefore7) return { stage: '7_days_before', label: '7 Days Before Due', templateKey: 'upcoming' }
  if (delta === 3 && schedules?.daysBefore3) return { stage: '3_days_before', label: '3 Days Before Due', templateKey: 'upcoming' }
  if (delta === 1 && schedules?.daysBefore1) return { stage: '1_day_before', label: '1 Day Before Due', templateKey: 'upcoming' }
  if (delta === 0 && schedules?.onDueDate) return { stage: 'on_due_date', label: 'On Due Date', templateKey: 'dueToday' }
  if (delta < 0 && schedules?.afterDueEnabled) {
    const overdueDays = Math.abs(delta)
    const configured = Array.isArray(schedules.afterDueDays) ? schedules.afterDueDays.map(Number) : [3, 7]
    if (configured.includes(overdueDays) || overdueDays >= Math.min(...configured, 1)) {
      return { stage: `overdue_${overdueDays}d`, label: `${overdueDays} Days Overdue`, templateKey: 'overdue' }
    }
  }
  return null
}

export function getChannelStatus(db, channelKey) {
  const cfg = db.reminderSettings?.channels?.[channelKey] || {}
  const envUrlMap = {
    whatsapp: process.env.KSR_WHATSAPP_WEBHOOK_URL,
    sms: process.env.KSR_SMS_WEBHOOK_URL,
    email: process.env.KSR_EMAIL_WEBHOOK_URL,
  }
  const webhookUrl = String(envUrlMap[channelKey] || cfg.webhookUrl || '').trim()
  const connected = Boolean(webhookUrl && cfg.hasCredentials) || Boolean(envUrlMap[channelKey])
  return {
    key: channelKey,
    enabled: Boolean(cfg.enabled),
    connected,
    provider: cfg.provider || channelKey.toUpperCase(),
    webhookUrl: webhookUrl ? 'Configured' : '',
    accountLabel: cfg.accountLabel || cfg.senderId || cfg.fromEmail || '',
    hasCredentials: Boolean(cfg.hasCredentials || envUrlMap[channelKey]),
  }
}

function renderTemplate(template, client) {
  return String(template || '')
    .replaceAll('{{name}}', client.name)
    .replaceAll('{{crf}}', client.crf)
    .replaceAll('{{amount}}', String(client.due))
    .replaceAll('{{dueDate}}', client.dueDate || 'N/A')
    .replaceAll('{{plan}}', client.plan || '')
}

async function dispatchRealProvider(webhookUrl, payload) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    if (!response.ok) {
      return { ok: false, reason: `Provider HTTP ${response.status}` }
    }
    return { ok: true, reason: 'Delivered via configured provider' }
  } catch (err) {
    return { ok: false, reason: err.message || 'Provider connection error' }
  } finally {
    clearTimeout(timer)
  }
}

export async function runReminderSweep(db, { todayStr = getTodayIso(), triggeredBy = 'scheduler', adminUser = null } = {}) {
  const settings = db.reminderSettings
  const enabledChannels = ['whatsapp', 'sms', 'email'].filter((k) => settings?.channels?.[k]?.enabled)
  const results = []
  const currentMonthPrefix = todayStr.slice(0, 7)

  if (!enabledChannels.length) {
    return { evaluated: 0, sent: 0, failed: 0, skipped: 0, results: [], note: 'No reminder channels are enabled.' }
  }

  let sent = 0
  let failed = 0
  let skipped = 0

  for (const client of db.clients) {
    if (client?.status === 'Archived') {
      skipped += 1
      continue
    }
    if (Number(client.due || 0) <= 0) {
      skipped += 1
      continue
    }
    // Stop reminders once a verified full payment exists for the current billing month
    const hasVerifiedPaidThisMonth = db.payments.some(
      (p) => p.crf === client.crf && p.verificationStatus === 'Verified' && p.status === 'Paid' && String(p.isoDate || '').startsWith(currentMonthPrefix)
    )
    if (hasVerifiedPaidThisMonth) {
      skipped += 1
      continue
    }

    const match = evaluateDueStage(client.dueDate, todayStr, settings.schedules)
    if (!match) continue

    const messagePreview = renderTemplate(settings.templates?.[match.templateKey], client)

    for (const channel of enabledChannels) {
      // Prevent duplicate reminders for the same client + stage + dueDate + channel
      const alreadySent = db.reminderLogs.some(
        (l) =>
          l.crf === client.crf &&
          l.stage === match.stage &&
          l.dueDate === client.dueDate &&
          l.channel === channel &&
          l.status === 'Sent'
      )
      if (alreadySent) {
        skipped += 1
        continue
      }

      const channelInfo = getChannelStatus(db, channel)
      const envUrlMap = {
        whatsapp: process.env.KSR_WHATSAPP_WEBHOOK_URL,
        sms: process.env.KSR_SMS_WEBHOOK_URL,
        email: process.env.KSR_EMAIL_WEBHOOK_URL,
      }
      const webhookUrl = String(envUrlMap[channel] || settings.channels[channel]?.webhookUrl || '').trim()

      let delivery
      if (!channelInfo.connected || !webhookUrl) {
        delivery = {
          ok: false,
          reason: `${channelInfo.provider} is not connected (external API credentials unavailable)`,
        }
      } else {
        delivery = await dispatchRealProvider(webhookUrl, {
          channel,
          to: channel === 'email' ? client.email : client.mobile,
          crf: client.crf,
          name: client.name,
          amount: client.due,
          dueDate: client.dueDate,
          stage: match.stage,
          message: messagePreview,
        })
      }

      const logEntry = {
        logId: nextSequenceId(db.reminderLogs, 'logId', 'RMD'),
        crf: client.crf,
        clientName: client.name,
        channel,
        stage: match.stage,
        stageLabel: match.label,
        dueDate: client.dueDate,
        amount: client.due,
        status: delivery.ok ? 'Sent' : 'Failed',
        reason: delivery.reason,
        messagePreview,
        triggeredBy,
        sentAt: new Date().toISOString(),
      }
      db.reminderLogs.unshift(logEntry)
      results.push(logEntry)
      if (delivery.ok) sent += 1
      else failed += 1
    }
  }

  if (results.length || triggeredBy === 'manual') {
    appendAuditLog(db, {
      action: 'RUN_DUE_REMINDERS',
      actorId: adminUser?.userId || 'SYSTEM_SCHEDULER',
      actorRole: adminUser?.role || 'system',
      actorName: adminUser?.name || 'Reminder Scheduler',
      employeeId: null,
      clientIds: results.map((r) => r.crf),
      details: `Reminder sweep (${triggeredBy}): ${sent} sent, ${failed} failed, ${skipped} skipped`,
      status: failed > 0 && sent === 0 ? 'Blocked' : 'Allowed',
    })
  }

  return { evaluated: results.length, sent, failed, skipped, results }
}

let schedulerStarted = false
export function startReminderScheduler({ dbPath, intervalMs = 60 * 60 * 1000 } = {}) {
  if (schedulerStarted) return
  schedulerStarted = true
  const store = getRuntimeDataStore()
  const timer = setInterval(() => {
    Promise.resolve().then(async () => {
      await store.mutateDb(async (db) => {
        await runReminderSweep(db, { triggeredBy: 'scheduler' })
      }, dbPath)
    }).catch(() => {
      // Scheduler keeps running across transient errors
    })
  }, intervalMs)
  if (typeof timer.unref === 'function') timer.unref()
}
