import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Build emits source tests into dist; Vitest 4 no longer excludes it by default.
    // Keep normal source/test discovery without running compiled copies a second time.
    exclude: [...configDefaults.exclude, "**/dist/**"],
  },
});
