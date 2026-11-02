import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  // The app compiles JSX through Next's SWC pipeline; the test runner needs the same
  // automatic runtime told to it explicitly, or component tests fail on a bare
  // "React is not defined".
  esbuild: { jsx: "automatic", jsxImportSource: "react" },
  test: {
    environment: "happy-dom",
    // Vitest executes the test modules and React callbacks. DOM-inserted scripts
    // and remote resources are unnecessary here; retain Happy DOM 21's defaults.
    // This is not a sandbox or a blanket block on explicit fetch calls.
    environmentOptions: {
      happyDOM: { settings: {
        enableJavaScriptEvaluation: false,
        enableCSSFileLoading: false,
        enableIframePageLoading: false,
        enableImageFileLoading: false,
      } },
    },
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // The integration tier has its own config: node environment, real database.
    exclude: ["**/node_modules/**", "src/**/*.integration.test.ts"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
