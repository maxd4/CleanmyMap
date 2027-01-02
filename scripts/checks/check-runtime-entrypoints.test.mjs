import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { inspectRuntimeEntrypoints } from "./check-runtime-entrypoints.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("./check-runtime-entrypoints.mjs", import.meta.url));

function makeFixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-entrypoints-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (relativePath, content) => {
    const absolutePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
    fs.writeFileSync(absolutePath, content, "utf8");
  };
  write("apps/web/vercel.json", JSON.stringify({ crons: options.crons ?? [{ path: "/api/cron/maintenance", schedule: "20 3 * * *" }] }));
  write("apps/web/src/app/api/cron/maintenance/route.ts", options.cronSource ?? "export async function GET(request: Request) { if (!isCronSecretConfigured() || !hasValidCronAuth(request)) return unauthorized(); }\n");
  write("apps/web/src/app/api/webhooks/fixture/route.ts", options.webhookSource ?? "export async function POST(request: Request) { await enforceServerRateLimit(request); if (!env.FIXTURE_WEBHOOK_SECRET) return unauthorized(); const body = await readBoundedRequestBody(request, 16384); return verifyWebhookSignature(body); }\n");
  write("apps/web/src/lib/env.ts", options.envSource ?? "const envSchema = z.object({ FIXTURE_WEBHOOK_SECRET: z.string().optional() });\n");
  write("apps/web/.env.local.example", options.envExample ?? "FIXTURE_WEBHOOK_SECRET=\n");
  return { root, write };
}

test("accepts a nominal fixture with scheduled cron and protected bounded webhook", (t) => {
  const fixture = makeFixture(t);
  const report = inspectRuntimeEntrypoints(fixture.root);

  assert.equal(report.status, "pass");
  assert.deepEqual(report.findings, []);
  assert.equal(report.entries.length, 2);
});

test("detects a Vercel cron entry with no matching route", (t) => {
  const fixture = makeFixture(t, { crons: [{ path: "/api/cron/missing", schedule: "0 0 * * *" }] });
  const report = inspectRuntimeEntrypoints(fixture.root);

  assert.ok(report.findings.some((finding) => finding.rule === "VERCEL_CRON_ORPHAN"));
});

test("detects an unguarded cron route and signals an unscheduled route", (t) => {
  const fixture = makeFixture(t, { crons: [], cronSource: "export async function GET() { return Response.json({ ok: true }); }\n" });
  const report = inspectRuntimeEntrypoints(fixture.root);

  assert.ok(report.findings.some((finding) => finding.rule === "CRON_GUARD_MISSING"));
  assert.ok(report.findings.some((finding) => finding.rule === "CRON_ROUTE_UNSCHEDULED"));
});

test("detects webhook authentication and body-boundary omissions", (t) => {
  const fixture = makeFixture(t, { webhookSource: "export async function POST(request: Request) { return Response.json(await request.text()); }\n" });
  const report = inspectRuntimeEntrypoints(fixture.root);

  assert.ok(report.findings.some((finding) => finding.rule === "WEBHOOK_AUTH_MISSING"));
  assert.ok(report.findings.some((finding) => finding.rule === "WEBHOOK_BODY_UNBOUNDED"));
  assert.ok(report.findings.some((finding) => finding.rule === "WEBHOOK_RATE_LIMIT_MISSING"));
});

test("detects environment keys absent from the source contract or example", (t) => {
  const fixture = makeFixture(t, {
    webhookSource: "export async function POST(request: Request) { await enforceServerRateLimit(request); return verifyWebhookSignature(await readBoundedRequestBody(request), env.MISSING_WEBHOOK_SECRET); }\n",
  });
  const report = inspectRuntimeEntrypoints(fixture.root);

  assert.ok(report.findings.some((finding) => finding.rule === "ENV_CONTRACT_MISSING"));
  assert.ok(report.findings.some((finding) => finding.rule === "ENV_EXAMPLE_MISSING"));
  assert.ok(report.findings.every((finding) => !finding.message.includes("fixture-secret")));
});

test("keeps output deterministic and reports current Stripe body/rate-limit gaps", () => {
  const first = inspectRuntimeEntrypoints();
  const second = inspectRuntimeEntrypoints();

  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.ok(first.findings.some((finding) => finding.route.endsWith("api/stripe/webhook/route.ts") && finding.rule === "WEBHOOK_BODY_UNBOUNDED"));
  assert.ok(first.findings.some((finding) => finding.route.endsWith("api/stripe/webhook/route.ts") && finding.rule === "WEBHOOK_RATE_LIMIT_MISSING"));
});

test("supports deterministic --json=<path> output without printing secret values", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-entrypoints-cli-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const jsonPath = path.join(root, "nested", "report.json");
  const result = spawnSync(process.execPath, [SCRIPT_PATH, `--json=${jsonPath}`], {
    cwd: path.resolve(path.dirname(SCRIPT_PATH), "../.."),
    encoding: "utf8",
  });

  assert.equal(result.status, 1);
  assert.match(result.stdout, /RUNTIME_ENTRYPOINTS FAIL/u);
  const report = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  assert.equal(report.status, "fail");
  assert.ok(report.findings.length > 0);
  assert.doesNotMatch(JSON.stringify(report), /sk_live_|whsec_[A-Za-z0-9]+|SENTRY_WEBHOOK_SECRET=.+/u);
});
