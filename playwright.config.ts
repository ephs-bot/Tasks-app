import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "test/e2e",
  testMatch: "*.e2e.ts",
  fullyParallel: true,
  timeout: 20_000,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, timezoneId: "America/New_York", locale: "en-US", launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
  // Needs a build first. Google and Claude are replaced by test/e2e/stand-ins.mjs.
  webServer: {
    command: `npx next start -H localhost -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    env: {
      NODE_OPTIONS: "--import ./test/e2e/stand-ins.mjs",
      STAND_IN_DIR: "test-results/stand-ins",
      GOOGLE_CLIENT_ID: "test",
      GOOGLE_CLIENT_SECRET: "test",
      SESSION_SECRET: "ab".repeat(32),
      APP_URL: `http://localhost:${PORT}`,
      ALLOWED_EMAIL: "e@example.com",
      ANTHROPIC_API_KEY: "test",
    },
  },
});
