import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyTypecheckDiagnostics,
  parseGitDirtyFiles,
  parseTypeScriptDiagnostics,
} from "./typecheck-lot.mjs";

test("parseTypeScriptDiagnostics handles parenthesized and colon formats on Windows and POSIX", () => {
  const output = [
    "src\\lib\\actions\\action-duplication.ts(104,13): error TS2451: Cannot redeclare block-scoped variable 'isOperationalRoute'.",
    "apps/web/src/lib/seo/indexability.ts:12:5 - error TS2322: Type 'number' is not assignable to type 'string'.",
    "Found 2 errors.",
  ].join("\n");

  const parsed = parseTypeScriptDiagnostics(output, "apps/web");
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].file, "apps/web/src/lib/actions/action-duplication.ts");
  assert.equal(parsed[0].code, "TS2451");
  assert.equal(parsed[0].line, 104);
  assert.equal(parsed[1].file, "apps/web/src/lib/seo/indexability.ts");
  assert.equal(parsed[1].code, "TS2322");
  assert.equal(parsed[1].column, 5);
});

test("parseGitDirtyFiles captures modified, untracked, and renamed paths", () => {
  const status = [
    " M apps/web/src/lib/actions/action-duplication.ts",
    "MM documentation/README.md",
    "?? apps/web/src/app/(app)/impressions/rapport/page.tsx",
    "R  apps/web/src/app/old.tsx -> apps/web/src/app/new.tsx",
  ].join("\n");

  const dirty = parseGitDirtyFiles(status);
  assert.ok(dirty.has("apps/web/src/lib/actions/action-duplication.ts"));
  assert.ok(dirty.has("documentation/README.md"));
  assert.ok(dirty.has("apps/web/src/app/(app)/impressions/rapport/page.tsx"));
  assert.ok(dirty.has("apps/web/src/app/old.tsx"));
  assert.ok(dirty.has("apps/web/src/app/new.tsx"));
});

test("classifyTypecheckDiagnostics passes with explicit warning when only foreign dirty files fail", () => {
  const diagnostics = parseTypeScriptDiagnostics(
    "src/lib/actions/action-duplication.ts(5,1): error TS2451: Duplicate identifier.",
    "apps/web",
  );
  const result = classifyTypecheckDiagnostics({
    exitCode: 2,
    diagnostics,
    lotFiles: ["apps/web/src/lib/spogomi/public-service.ts"],
    dirtyFiles: new Set(["apps/web/src/lib/actions/action-duplication.ts"]),
  });

  assert.equal(result.status, "PASS_WITH_FOREIGN_DIRTY");
  assert.equal(result.blocking.length, 0);
  assert.equal(result.foreignDirty.length, 1);
  assert.equal(result.foreignDirty[0].reason, "DIRTY_FOREIGN");
});

test("classifyTypecheckDiagnostics fails when an error is in a lot file or a clean consumer", () => {
  const diagnostics = parseTypeScriptDiagnostics([
    "src/lib/spogomi/public-service.ts(10,2): error TS2322: Bad type.",
    "src/lib/spogomi/consumer.ts(3,4): error TS2345: Bad arg.",
    "src/lib/actions/action-duplication.ts(5,1): error TS2451: Duplicate identifier.",
  ].join("\n"), "apps/web");

  const result = classifyTypecheckDiagnostics({
    exitCode: 2,
    diagnostics,
    lotFiles: ["apps/web/src/lib/spogomi/public-service.ts"],
    dirtyFiles: new Set(["apps/web/src/lib/actions/action-duplication.ts"]),
  });

  assert.equal(result.status, "FAIL");
  assert.equal(result.blocking.length, 2);
  assert.equal(result.blocking[0].reason, "IN_LOT");
  assert.equal(result.blocking[1].reason, "CLEAN_CONSUMER_OR_UNATTRIBUTED");
  assert.equal(result.foreignDirty.length, 1);
});

test("classifyTypecheckDiagnostics fails closed when tsc exits non-zero without parsed diagnostics", () => {
  const result = classifyTypecheckDiagnostics({
    exitCode: 1,
    diagnostics: [],
    lotFiles: ["apps/web/src/lib/spogomi/public-service.ts"],
    dirtyFiles: new Set(),
  });

  assert.equal(result.status, "FAIL");
  assert.equal(result.unparsedError, true);
});
