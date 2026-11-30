import assert from "node:assert/strict";
import test from "node:test";

import { buildWorkerBenchmarkVitestArguments } from "./benchmark-vitest-workers.mjs";

test("worker benchmark uses a compact canonical related selection instead of 854 command-line paths", () => {
  const args = buildWorkerBenchmarkVitestArguments({
    affectedFiles: ["apps/web/src/lib/env.ts", "apps/web/src/components/account/panel.tsx"],
    workers: 4,
    outputFile: "../../artifacts/validation/report.json",
  });
  assert.equal(args[1], "related");
  assert.deepEqual(args.slice(2, 4), ["src/lib/env.ts", "src/components/account/panel.tsx"]);
  assert.ok(args.includes("--maxWorkers=4"));
  assert.ok(args.join(" ").length < 500);
  assert.throws(() => buildWorkerBenchmarkVitestArguments({ affectedFiles: ["apps/web/src/../secrets.ts"], workers: 4, outputFile: "report.json" }), /runtime files/);
});
