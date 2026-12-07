import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { ensureDb } from './server/db.js'
import { handleApiRequest } from './server/api.js'
import { startReminderScheduler } from './server/reminderScheduler.js'

function ksrApiPlugin() {
  ensureDb()
  startReminderScheduler()
  const attach = (middlewares) => {
    middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/api')) return next()
      handleApiRequest(req, res).then((handled) => {
        if (!handled) next()
      }).catch(next)
    })
  }
  return {
    name: 'ksr-api-middleware',
    configureServer(server) {
      attach(server.middlewares)
    },
    configurePreviewServer(server) {
      attach(server.middlewares)
    },
  }
}

export default defineConfig({
  plugins: [react(), ksrApiPlugin()],
})
