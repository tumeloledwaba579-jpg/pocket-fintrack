import { defineConfig } from "vitest/config";
import tsConfigPaths from "vite-tsconfig-paths";
import viteReact from "@vitejs/plugin-react";

// Deliberately NOT a copy of vite.config.ts: the Cloudflare and TanStack Start
// plugins boot a Workers runtime and crash the test runner
// ("depsOptimizer is required in dev mode"). Tests only need path aliases + JSX.
export default defineConfig({
  plugins: [tsConfigPaths(), viteReact()],
  test: { environment: "jsdom", globals: false },
});
