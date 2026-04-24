import { defineConfig } from "vitest/config";
import path from "node:path";
import os from "node:os";

export default defineConfig({
  test: {
    setupFiles: ["./src/test-setup.ts"],
    isolate: true,
    pool: "forks",
    testTimeout: 60000,
    hookTimeout: 30000,
    teardownTimeout: 10000,
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/history/**",
      "**/logs/**",
      "**/ltm/**"
    ]
  },
});
