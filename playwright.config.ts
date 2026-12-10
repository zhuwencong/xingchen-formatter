import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.XINGCHEN_TEST_PORT || 5174)

export default defineConfig({
  testDir: './tests/browser',
  timeout: 60000,
  expect: { timeout: 12000 },
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } }],
  webServer: { command: 'node scripts/serve.mjs', url: `http://localhost:${port}/__xingchen_health`, env: { XINGCHEN_PORT: String(port) }, reuseExistingServer: false, timeout: 20000 },
})
