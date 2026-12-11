import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { env } from './config/env.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'
import authRoutes from './modules/auth/auth.routes.js'
import cashflowRoutes from './modules/cashflow/cashflow.routes.js'
import financeRoutes from './modules/finance/finance.routes.js'
import reservationRoutes from './modules/reservations/reservations.routes.js'
import staffRoutes from './modules/staff/staff.routes.js'

const app = express()

// Render/Koyeb meneruskan permintaan lewat satu proxy: req.ip harus IP pengguna (dipakai rate limit cek tiket)
if (env.nodeEnv === 'production') app.set('trust proxy', 1)

app.use(helmet())
app.use(
  cors({
    origin: env.corsOrigin.split(',').map((s) => s.trim()),
    credentials: true,
  }),
)
app.use(express.json({ limit: '1mb' }))

app.get('/api/v1/health', (_req, res) => {
  res.json({ success: true, data: { status: 'ok', service: 'gain-circle-backend' } })
})

app.use('/api/v1', authRoutes)
app.use('/api/v1', reservationRoutes)
app.use('/api/v1', staffRoutes)
app.use('/api/v1', financeRoutes)
app.use('/api/v1', cashflowRoutes)

app.use(notFoundHandler)
app.use(errorHandler)

export default app
