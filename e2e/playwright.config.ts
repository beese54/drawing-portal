import { defineConfig, devices } from '@playwright/test';

// The app under test is the PRODUCTION image built from the repo-root Dockerfile,
// where FastAPI serves the built frontend and the API on one port — the same
// artefact GovPaaS runs. Start it first (see README.md); this config does not.
// Never point BASE_URL at GovPaaS: these tests are for a disposable local copy.
// Port 8090, not 8000: the dev stack (docker-compose.yml) and other local
// projects commonly hold 8000, and a test run against the wrong app is worse
// than one that fails to connect.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:8090';

export default defineConfig({
  testDir: './tests',
  // A drawing lives only in browser memory, so each test gets a fresh page and
  // tests can't leak state into each other. One worker keeps the single local
  // container from being the bottleneck and keeps failures easy to read.
  fullyParallel: false,
  workers: 1,
  // No retries: a test that only passes on a second try is a flake to fix, not hide.
  retries: 0,
  // Fail a CI run that accidentally commits test.only.
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    // The canvas sizes itself to the window, so pin the window for repeatable clicks.
    viewport: { width: 1600, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 900 } } }],
});
