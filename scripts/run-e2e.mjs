import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

const rootDir = path.resolve(import.meta.dirname, "..");

function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not determine an available localhost port.")));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

function probeServer(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode !== undefined && res.statusCode < 500);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probeServer(url)) return;
    await delay(250);
  }
  throw new Error(`Timed out waiting for Vite server at ${url}`);
}

function stopVite(viteProcess) {
  if (!viteProcess || viteProcess.pid === undefined || viteProcess.killed) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/T", "/F", "/PID", String(viteProcess.pid)], { stdio: "ignore" });
    return;
  }
  viteProcess.kill("SIGTERM");
}

const port = Number(process.env.PLAYWRIGHT_PORT ?? (await getAvailablePort()));
const viteEntry = path.resolve(rootDir, "apps/web/node_modules/vite/bin/vite.js");
const playwrightCli = path.resolve(rootDir, "node_modules/@playwright/test/cli.js");
const baseUrl = `http://127.0.0.1:${port}/`;

const vite = spawn(
  process.execPath,
  [viteEntry, "apps/web", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { cwd: rootDir, stdio: "ignore" },
);

let exitCode = 1;
try {
  await waitForServer(baseUrl);
  const env = { ...process.env, PLAYWRIGHT_PORT: String(port) };
  delete env.CI;
  const result = spawnSync(
    process.execPath,
    [playwrightCli, "test", "--reporter=line", ...process.argv.slice(2)],
    { cwd: rootDir, env, stdio: "inherit" },
  );
  exitCode = result.status ?? 1;
} finally {
  stopVite(vite);
}

process.exit(exitCode);
