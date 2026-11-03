import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.dirname(fileURLToPath(import.meta.url)) } },
  // Tests send approved messages right away (no "Undo" pause), unless a test sets it.
  test: { environment: "node", include: ["tests/**/*.test.ts"], env: { NABLOKI_UNDO_MS: "0" } },
});
