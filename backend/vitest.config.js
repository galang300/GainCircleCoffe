import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    exclude: ['tests/integration/**', 'node_modules/**'],
    // Uji selalu memakai alur OTP penuh, apa pun nilai OTP_DISABLED di .env lokal
    env: { OTP_DISABLED: 'false' },
  },
})
