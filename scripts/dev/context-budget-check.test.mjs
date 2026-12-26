import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateContentBudget, measureContent, RULES, checkContentBudgets } from "./context-budget-check.mjs";

test("text volume is unchanged when the same instructions are rewrapped", () => {
  const wrapped = "one two\nthree four\nfive";
  const compact = "one two three four five";
  const wrappedMeasure = measureContent(wrapped);
  const compactMeasure = measureContent(compact);

  assert.notEqual(wrappedMeasure.lines, compactMeasure.lines);
  assert.equal(wrappedMeasure.nonWhitespaceChars, compactMeasure.nonWhitespaceChars);
});

test("line regrouping cannot hide a text-volume budget failure", () => {
  const wrapped = "one two\nthree four\nfive";
  const compact = "one two three four five";
  const rule = { maxLines: 1, maxNonWhitespaceChars: 18 };
  const wrappedResult = evaluateContentBudget(wrapped, rule);
  const compactResult = evaluateContentBudget(compact, rule);

  assert.equal(compactResult.linesOk, true);
  assert.equal(wrappedResult.nonWhitespaceChars, compactResult.nonWhitespaceChars);
  assert.equal(wrappedResult.ok, false);
  assert.equal(compactResult.ok, false);
  assert.equal(compactResult.textOk, false);
});

test("both limits include the exact text-volume boundary and handle CRLF", () => {
  const result = evaluateContentBudget("alpha\r\nbeta\r\n", {
    maxLines: 2,
    maxNonWhitespaceChars: 9,
  });

  assert.deepEqual(result, {
    bytes: Buffer.byteLength("alpha\r\nbeta\r\n", "utf8"),
    lines: 2,
    nonWhitespaceChars: 9,
    bytesOk: true,
    linesOk: true,
    textOk: true,
    ok: true,
  });
});

test("UTF-8 byte budget reports the measured size and exact limit", () => {
  const content = "é".repeat(7);
  const result = evaluateContentBudget(content, { maxBytes: 13 });
  assert.equal(result.bytes, 14);
  assert.equal(result.bytesOk, false);
  assert.equal(result.ok, false);
});

test("the three durable context files still fail their own size limits", () => {
  const root = mkdtempSync(join(tmpdir(), "context-budget-"));
  try {
    const requiredRules = RULES.filter(({ path }) => [
      "AGENTS.md",
      "documentation/sessions/project_context.md",
      "documentation/sessions/context/economie_token_prompt_template.md",
    ].includes(path));
    for (const target of requiredRules) {
      for (const violation of ["text", "lines"]) {
        for (const rule of requiredRules) {
          const path = join(root, rule.path);
          mkdirSync(join(path, ".."), { recursive: true });
          writeFileSync(path, "ok\n");
        }
        const path = join(root, target.path);
        const content = violation === "text"
          ? `${"x".repeat(target.maxNonWhitespaceChars + 1)}\n`
          : Array.from({ length: target.maxLines + 1 }, () => "x").join("\n");
        writeFileSync(path, content);
        const result = checkContentBudgets(root).find(({ path: checked }) => checked === target.path);
        assert.equal(result.ok, false, `${target.path} unexpectedly passed its ${violation} limit`);
        assert.equal(result[violation === "text" ? "textOk" : "linesOk"], false);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("individual skill overages identify the path, byte size, and limit", () => {
  const root = mkdtempSync(join(tmpdir(), "context-budget-skill-"));
  const skillPath = join(root, ".agents", "skills", "oversized", "SKILL.md");
  try {
    mkdirSync(join(skillPath, ".."), { recursive: true });
    writeFileSync(skillPath, "x".repeat(12_001));
    const result = checkContentBudgets(root).find(({ path }) => path === ".agents/skills/oversized/SKILL.md");
    assert.equal(result.ok, false);
    assert.equal(result.bytes, 12_001);
    assert.equal(result.maxBytes, 12_000);
    assert.match(result.message, /12001\/12000 bytes/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("aggregate skill budget catches total growth while individual skills fit", () => {
  const root = mkdtempSync(join(tmpdir(), "context-budget-skills-total-"));
  try {
    for (let index = 0; index < 10; index += 1) {
      const skillPath = join(root, ".agents", "skills", `skill-${index}`, "SKILL.md");
      mkdirSync(join(skillPath, ".."), { recursive: true });
      writeFileSync(skillPath, "x".repeat(11_000));
    }
    const results = checkContentBudgets(root);
    assert.ok(results.filter(({ path }) => /^\.agents\/skills\/skill-\d+\/SKILL\.md$/.test(path)).every(({ ok }) => ok));
    const aggregate = results.find(({ path }) => path === ".agents/skills/*/SKILL.md (total)");
    assert.equal(aggregate.ok, false);
    assert.equal(aggregate.bytes, 110_000);
    assert.equal(aggregate.maxBytes, 100_000);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
