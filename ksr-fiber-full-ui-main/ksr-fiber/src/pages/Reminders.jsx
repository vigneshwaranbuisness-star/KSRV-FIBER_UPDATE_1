import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, Play, Save, ArrowLeft, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import { apiFetch } from '../api/client.js'
import { Field, Grid, Head, Section, Stats, Status, Table, inr, mono } from '../components/kit.jsx'
import { Badge } from '../components/ui.jsx'

function formatTs(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return iso
  }
}

export default function Reminders() {
  const [settings, setSettings] = useState(null)
  const [channelsStatus, setChannelsStatus] = useState({})
  const [logs, setLogs] = useState([])
  const [pendingClients, setPendingClients] = useState([])
  const [afterDueInput, setAfterDueInput] = useState('3, 7')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const loadReminders = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiFetch('/api/admin/reminders')
      setSettings(data.settings)
      setChannelsStatus(data.channelsStatus || {})
      setLogs(data.logs || [])
      setPendingClients(data.pendingClients || [])
      const days = data.settings?.schedules?.afterDueDays || [3, 7]
      setAfterDueInput(days.join(', '))
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadReminders()
  }, [loadReminders])

  const toggleSchedule = (key) => {
    setSettings((prev) => ({
      ...prev,
      schedules: { ...prev.schedules, [key]: !prev.schedules[key] },
    }))
  }

  const updateChannel = (channelKey, patch) => {
    setSettings((prev) => ({
      ...prev,
      channels: {
        ...prev.channels,
        [channelKey]: { ...prev.channels[channelKey], ...patch },
      },
    }))
  }

  const updateTemplate = (key, value) => {
    setSettings((prev) => ({
      ...prev,
      templates: { ...prev.templates, [key]: value },
    }))
  }

  const handleSave = async () => {
    setSaving(true)
    setFeedback(null)
    try {
      const parsedDays = afterDueInput
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isFinite(n) && n > 0)

      const payload = {
        ...settings,
        schedules: {
          ...settings.schedules,
          afterDueDays: parsedDays.length ? parsedDays : [3, 7],
        },
      }
      const res = await apiFetch('/api/admin/reminders/settings', {
        method: 'PUT',
        body: payload,
      })
      setSettings(res.settings)
      setChannelsStatus(res.channelsStatus || {})
      setFeedback({ type: 'success', text: 'Reminder schedules, channel configuration, and templates saved.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  const handleRunNow = async () => {
    setRunning(true)
    setFeedback(null)
    try {
      const res = await apiFetch('/api/admin/reminders/run', { method: 'POST', body: {} })
      setLogs(res.logs || [])
      setFeedback({
        type: res.failed > 0 && res.sent === 0 ? 'error' : 'success',
        text: res.note || `Reminder check completed: ${res.sent} sent, ${res.failed} failed, ${res.skipped} skipped.`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    } finally {
      setRunning(false)
    }
  }

  const enabledCount = settings ? Object.values(settings.channels || {}).filter((c) => c.enabled).length : 0
  const sentCount = logs.filter((l) => l.status === 'Sent').length
  const failedCount = logs.filter((l) => l.status === 'Failed').length

  return (
    <>
      <Head title="Automatic Due Reminder System" sub="Schedule automated bill reminders across WhatsApp, SMS, and Email">
        <Link to="/owner/notifications" className="btn-outline"><ArrowLeft className="h-4 w-4" />Notifications</Link>
        <button type="button" className="btn-outline" onClick={handleRunNow} disabled={running || loading}>
          <Play className="h-4 w-4" />
          {running ? 'Running...' : 'Run Reminder Check'}
        </button>
        <button type="button" className="btn-primary" onClick={handleSave} disabled={saving || loading}>
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </Head>

      <Stats
        items={[
          { label: 'Pending Bill Clients', value: pendingClients.length, sub: 'Eligible for due reminders' },
          { label: 'Enabled Channels', value: `${enabledCount} / 3`, sub: 'WhatsApp • SMS • Email' },
          { label: 'Sent Reminders', value: sentCount, sub: 'Verified provider deliveries' },
          { label: 'Failed / Unconnected', value: failedCount, sub: 'Logged delivery failures' },
        ]}
      />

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
          <button className="text-xs font-semibold underline" onClick={() => setFeedback(null)}>Dismiss</button>
        </div>
      )}

      {loading || !settings ? (
        <div className="card p-6 text-sm text-ink2">Loading reminder configuration...</div>
      ) : (
        <>
          <Section title="Notification Channels & Provider Integration">
            <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning-bg px-3.5 py-2.5 text-xs text-warning-fg">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                External messages are dispatched only when valid provider webhook/API credentials are connected. Unconfigured channels are marked <strong>Not Connected</strong> and never simulate fake message delivery.
              </span>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              {[
                { key: 'whatsapp', label: 'WhatsApp', extraLabel: 'Business Account / Phone ID', extraField: 'accountLabel' },
                { key: 'sms', label: 'SMS', extraLabel: 'DLT / Sender ID', extraField: 'senderId' },
                { key: 'email', label: 'Email', extraLabel: 'From Email Address', extraField: 'fromEmail' },
              ].map(({ key, label, extraLabel, extraField }) => {
                const ch = settings.channels[key]
                const status = channelsStatus[key] || {}
                return (
                  <div key={key} className="flex flex-col gap-3 rounded-lg border border-line bg-canvas/50 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-headline text-sm font-semibold">{label}</div>
                        <div className="text-[11px] text-ink2">{ch.provider}</div>
                      </div>
                      <Badge tone={status.connected ? 'success' : 'warning'}>
                        {status.connected ? 'Connected' : 'Not Connected'}
                      </Badge>
                    </div>

                    <label className="flex cursor-pointer items-center justify-between rounded border border-line bg-white px-3 py-2 text-xs font-semibold">
                      <span>Enable {label} Reminders</span>
                      <input
                        type="checkbox"
                        className="rounded border-line text-accent focus:ring-accent"
                        checked={Boolean(ch.enabled)}
                        onChange={(e) => updateChannel(key, { enabled: e.target.checked })}
                      />
                    </label>

                    <Field
                      label="Provider Webhook / API Endpoint"
                      placeholder="https://api.provider.example/send"
                      value={ch.webhookUrl || ''}
                      onChange={(e) => updateChannel(key, { webhookUrl: e.target.value })}
                    />
                    <Field
                      label={extraLabel}
                      value={ch[extraField] || ''}
                      onChange={(e) => updateChannel(key, { [extraField]: e.target.value })}
                    />
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-ink2">
                      <input
                        type="checkbox"
                        className="rounded border-line text-accent focus:ring-accent"
                        checked={Boolean(ch.hasCredentials)}
                        onChange={(e) => updateChannel(key, { hasCredentials: e.target.checked })}
                      />
                      API credentials verified on gateway
                    </label>
                  </div>
                )
              })}
            </div>
          </Section>

          <Section title="Reminder Schedule & Message Templates">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { key: 'daysBefore7', label: '7 Days Before Due' },
                { key: 'daysBefore3', label: '3 Days Before Due' },
                { key: 'daysBefore1', label: '1 Day Before Due' },
                { key: 'onDueDate', label: 'On Due Date' },
                { key: 'afterDueEnabled', label: 'After Due Date' },
              ].map((s) => (
                <label key={s.key} className="flex cursor-pointer items-center gap-2.5 rounded border border-line bg-canvas px-3 py-2.5 text-xs font-semibold">
                  <input
                    type="checkbox"
                    className="rounded border-line text-accent focus:ring-accent"
                    checked={Boolean(settings.schedules[s.key])}
                    onChange={() => toggleSchedule(s.key)}
                  />
                  {s.label}
                </label>
              ))}
            </div>

            <div className="max-w-sm">
              <Field
                label="After Due Date Intervals (days, comma-separated)"
                value={afterDueInput}
                onChange={(e) => setAfterDueInput(e.target.value)}
                placeholder="3, 7"
              />
            </div>

            <Grid>
              <Field
                label="Upcoming Due Template ({{name}}, {{crf}}, {{amount}}, {{dueDate}}, {{plan}})"
                type="textarea"
                value={settings.templates.upcoming}
                onChange={(e) => updateTemplate('upcoming', e.target.value)}
              />
              <Field
                label="Due Today Template"
                type="textarea"
                value={settings.templates.dueToday}
                onChange={(e) => updateTemplate('dueToday', e.target.value)}
              />
            </Grid>
            <Field
              label="Overdue Notice Template"
              type="textarea"
              value={settings.templates.overdue}
              onChange={(e) => updateTemplate('overdue', e.target.value)}
            />
          </Section>

          <Section title="Pending Bill Customers (Auto-stopped once verified paid)">
            <Table
              rows={pendingClients}
              cols={[
                { label: 'CRF Number', r: (r) => <span className={mono}>{r.crf}</span> },
                { label: 'Client Name', k: 'name' },
                { label: 'BOX Number', r: (r) => <span className={mono}>{r.boxNumber || r.stb}</span> },
                { label: 'Mobile', k: 'mobile' },
                { label: 'TV Plan', k: 'plan' },
                { label: 'Due Date', r: (r) => <span className={mono}>{r.dueDate || '—'}</span> },
                { label: 'Pending Due', r: (r) => <span className="font-semibold tabular-nums">{inr(r.due)}</span> },
                { label: 'Status', r: (r) => <Status v={r.status} /> },
              ]}
            />
          </Section>

          <Section title="Reminder Delivery History">
            {logs.length === 0 ? (
              <div className="flex items-center gap-2 py-4 text-sm text-ink2">
                <BellRing className="h-4 w-4 text-accent" />
                No reminder deliveries recorded yet. Enable a channel and run a reminder check or wait for the scheduled sweep.
              </div>
            ) : (
              <Table
                rows={logs}
                cols={[
                  { label: 'Log ID', r: (r) => <span className={mono}>{r.logId}</span> },
                  { label: 'Client', r: (r) => <><div className="font-medium">{r.clientName}</div><div className={`text-xs text-ink2 ${mono}`}>{r.crf}</div></> },
                  { label: 'Channel', r: (r) => <span className="uppercase">{r.channel}</span> },
                  { label: 'Stage', k: 'stageLabel' },
                  { label: 'Due Amount', r: (r) => inr(r.amount) },
                  {
                    label: 'Status',
                    r: (r) => (
                      <Badge tone={r.status === 'Sent' ? 'success' : 'danger'}>
                        <span className="inline-flex items-center gap-1">
                          {r.status === 'Sent' ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                          {r.status}
                        </span>
                      </Badge>
                    ),
                  },
                  { label: 'Details', k: 'reason' },
                  { label: 'Timestamp', r: (r) => <span className="text-xs text-ink2">{formatTs(r.sentAt)}</span> },
                ]}
              />
            )}
          </Section>
        </>
      )}
    </>
  )
}
