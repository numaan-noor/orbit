import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 5173);

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: { args: ["--disable-logging"] },
  },
  webServer: {
    // Launch Vite directly via Node to avoid Windows corepack/pnpm child-process teardown hangs.
    command: `node apps/web/node_modules/vite/bin/vite.js apps/web --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
  },
});
