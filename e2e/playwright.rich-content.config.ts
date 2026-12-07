import { defineConfig } from "@playwright/test";
import path from "path";

const repoRoot = path.resolve(__dirname, "..");

export default defineConfig({
  testDir: "./tests",
  testMatch: /rich-content-e2e\.spec\.ts/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 60 * 1000,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3099",
    channel: "chrome",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node e2e/support/isolated-e2e-api.mjs",
      cwd: repoRoot,
      url: "http://127.0.0.1:4099/api/health",
      reuseExistingServer: false,
      timeout: 30 * 1000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: "pnpm --filter ./frontend exec next dev -p 3099 -H 127.0.0.1",
      cwd: repoRoot,
      url: "http://127.0.0.1:3099",
      reuseExistingServer: false,
      timeout: 180 * 1000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        NEXT_DIST_DIR: ".next-e2e",
        API_URL: "http://127.0.0.1:4099/api/v1",
        NEXT_PUBLIC_API_URL: "http://127.0.0.1:4099/api/v1",
      },
    },
  ],
});
