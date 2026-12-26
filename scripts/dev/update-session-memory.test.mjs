import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { buildMarkdown, MAX_SHARED_NON_WHITESPACE_CHARS, sessionMemoryStatus, validateSessionMemory } from "./update-session-memory.mjs";

const VALID_MEMORY = buildMarkdown(
  {
    Done: ["One completed item"],
    "In Progress": ["One active item"],
    Next: ["One next item"],
    Risks: ["None."],
  },
  new Date("2026-09-08T12:00:00Z"),
);

test("builds and validates the canonical four-section format", () => {
  const result = validateSessionMemory(VALID_MEMORY);
  assert.equal(result.valid, true);
  assert.deepEqual(result.state.Next, ["One next item"]);
  assert.equal(result.date, "2026-09-08");
});

test("reports old valid memory as stale without invalidating it", () => {
  const result = sessionMemoryStatus(VALID_MEMORY, new Date("2026-09-30T12:00:00Z"));
  assert.equal(result.valid, true);
  assert.equal(result.stale, true);
  assert.equal(result.ageDays, 22);
});

test("rejects legacy or manually shaped memory as invalid", () => {
  const result = validateSessionMemory("# Latest Session\n\n## Snapshot\n- legacy\n");
  assert.equal(result.valid, false);
  assert.match(result.errors.join("; "), /updated date|expected section/);
});

function runClose(root, ...args) {
  return spawnSync(process.execPath, [resolve("scripts/dev/update-session-memory.mjs"), ...args], { cwd: root, encoding: "utf8" });
}

test("default session close writes only the ignored local note", () => {
  const root = mkdtempSync(join(tmpdir(), "session-close-local-"));
  try {
    const sharedPath = join(root, "documentation/sessions/history/latest-session.md");
    mkdirSync(join(root, "documentation/sessions/history"), { recursive: true });
    const shared = "shared bytes stay untouched\n";
    writeFileSync(sharedPath, shared);
    const result = runClose(root, "--done", "Published the independent lot", "--next", "Review relevant CI");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(sharedPath, "utf8"), shared);
    assert.match(readFileSync(join(root, ".local/session-close/latest-session.md"), "utf8"), /Published the independent lot/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("shared close compacts an over-budget file and writes a valid bounded result", () => {
  const root = mkdtempSync(join(tmpdir(), "session-close-shared-"));
  try {
    const sharedPath = join(root, "documentation/sessions/history/latest-session.md");
    mkdirSync(join(root, "documentation/sessions/history"), { recursive: true });
    const overBudget = ["# Latest Session", "", "Updated: 2026-01-01", "", ...["Done", "In Progress", "Next", "Risks"].flatMap((section) => [`## ${section}`, ...Array.from({ length: 10 }, (_, index) => `- ${section} old item ${index} ${"x".repeat(200)}`), ""])].join("\n");
    writeFileSync(sharedPath, overBudget);
    const result = runClose(root, "--shared", "--done", "Current shared close");
    assert.equal(result.status, 0, result.stderr);
    const content = readFileSync(sharedPath, "utf8");
    const parsed = validateSessionMemory(content);
    assert.equal(parsed.valid, true, parsed.errors.join("; "));
    assert.ok(Object.values(parsed.state).every((items) => items.length <= 8));
    assert.ok([...content].filter((character) => !/\s/u.test(character)).length <= MAX_SHARED_NON_WHITESPACE_CHARS);
    assert.equal(parsed.state.Done[0], "Current shared close");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
