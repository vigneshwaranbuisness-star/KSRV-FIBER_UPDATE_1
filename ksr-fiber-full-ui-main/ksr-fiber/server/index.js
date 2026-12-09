import http from 'node:http'
import { getRuntimeDataStore } from './store/index.js'
import { handleApiRequest } from './api.js'
import { startReminderScheduler } from './reminderScheduler.js'

const PORT = Number(process.env.PORT || 3001)
const store = getRuntimeDataStore()
await store.ensureDb()
startReminderScheduler()

const server = http.createServer(async (req, res) => {
  try {
    const handled = await handleApiRequest(req, res)
    if (!handled) {
      res.statusCode = 404
      res.end('Not Found')
    }
  } catch (err) {
    res.statusCode = 500
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: err.message || 'Internal server error' }))
  }
})

server.listen(PORT, () => {
  console.log(`KSR FIBER backend listening on http://localhost:${PORT}`)
})
