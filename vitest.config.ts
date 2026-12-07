import path from "node:path";
import { defineConfig } from "vitest/config";

// Smoke tests (tests/smoke) hit live services. They are excluded from the
// default run and `bun run check`; set VITEST_SMOKE=1 to run only them.
const smoke = process.env.VITEST_SMOKE === "1";

const alias = { "@": path.resolve(__dirname, "src") };
const smokeGlob = "tests/smoke/**";

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          testTimeout: 30000,
          environment: "node",
          include: smoke ? [`${smokeGlob}/*.smoke.test.ts`] : ["**/*.test.ts"],
          exclude: smoke
            ? ["node_modules/**"]
            : ["node_modules/**", ".agents/**", ".tmp/**", "target/**", "programs/**", smokeGlob],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "components",
          testTimeout: 30000,
          environment: "jsdom",
          include: smoke ? [] : ["**/*.test.tsx"],
          exclude: ["node_modules/**", ".agents/**", ".tmp/**", "target/**", "programs/**", smokeGlob],
        },
      },
    ],
  },
});
