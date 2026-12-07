import { defineConfig, devices } from '@playwright/test';

/**
 * E2E chạy trên stack thật (docker compose: Nginx + API + PostgreSQL), mặc định http://localhost:8080.
 * Cần SEED_DEMO_ACCOUNTS=1 (tài khoản to1..) — xem docs/TEST_REPORT.md.
 * CHROMIUM_PATH: dùng Chromium có sẵn trên máy thay vì tải về.
 */
const executablePath = process.env.CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: '.',
  globalSetup: './settings-setup.ts',
  globalTeardown: './settings-teardown.ts',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1, // dùng chung database + giới hạn tần suất đăng nhập
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: '../../playwright-report', open: 'never' }]],
  outputDir: '../../test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    locale: 'vi-VN',
    timezoneId: 'Asia/Phnom_Penh',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'desktop', testIgnore: /mobile\.spec/, use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'mobile', testMatch: /mobile\.spec/, use: { ...devices['Pixel 7'], launchOptions: { executablePath } } },
  ],
});
