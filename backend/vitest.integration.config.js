import { defineConfig } from 'vitest/config'

// Tes integrasi memakai PostgreSQL ASLI (bukan mock). Butuh TEST_DATABASE_URL, mis.
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gc_test npm run test:integration
// Database di-RESET setiap kali dijalankan: JANGAN diarahkan ke database produksi.
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.js'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      OTP_DISABLED: 'false',
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/gc_test',
      JWT_SECRET: 'tes-integrasi-jwt-secret-yang-panjang-1234567890',
      CORS_ORIGIN: 'http://localhost:5173',
    },
  },
})
