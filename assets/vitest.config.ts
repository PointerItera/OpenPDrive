import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: ["./src/component/Viewers/MarkdownEditor/testSetup.ts"],
    include: [
      "tests/login-config.test.js",
      "tests/checkin.test.tsx",
      "tests/shop-prices.test.tsx",
      "src/component/Viewers/MarkdownEditor/**/*.test.{ts,tsx}",
      "src/component/Viewers/ModelViewer/**/*.test.{ts,tsx}",
    ],
    testTimeout: 10000,
  },
});
