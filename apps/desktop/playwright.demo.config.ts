import { defineConfig, devices } from '@playwright/test';

// The browser demo (E64.5): the demo build (`vite build --mode demo`) served under a
// sub-path, `/demo/`, as the website serves it, in the three engines a visitor may use.
const viewport = { width: 1280, height: 800 };

export default defineConfig({
  testDir: 'e2e-demo',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:4174/demo/', viewport },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport } },
  ],
  webServer: {
    command:
      'pnpm build:demo && node ../../scripts/demo/serve.mjs dist-demo --base /demo/ --port 4174',
    url: 'http://127.0.0.1:4174/demo/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
