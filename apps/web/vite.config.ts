/// <reference types="vitest/config" />
import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const localWebEnv = path.resolve(import.meta.dirname, ".env.local");
const rootRepoEnv = path.resolve(import.meta.dirname, "../../.env.local");

export default defineConfig(({ mode }) => ({
  // Support repo-root .env.local outside unit tests when apps/web/.env.local is not present.
  envDir:
    mode !== "test" && !fs.existsSync(localWebEnv) && fs.existsSync(rootRepoEnv)
      ? path.resolve(import.meta.dirname, "../..")
      : import.meta.dirname,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "supabase", test: /node_modules[\\/]@supabase[\\/]/, priority: 30 },
            { name: "tanstack", test: /node_modules[\\/]@tanstack[\\/]/, priority: 25 },
            {
              name: "react-vendor",
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
              priority: 20,
            },
            { name: "vendor", test: /node_modules/, priority: 10 },
          ],
        },
      },
    },
  },
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/test/setup.ts"] },
}));
