import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/tests/**/*.test.ts", "tests/**/*.test.ts"],
    // Tests that import the built packages or start the CLI took close to Vitest's default 5 s on
    // a busy machine and failed now and then. The limit is only for hung tests, so it can be long.
    testTimeout: 30_000,
    globalSetup: ["tests/global-setup.ts"],
    coverage: { provider: "v8", include: ["packages/*/src/**"] },
  },
});
