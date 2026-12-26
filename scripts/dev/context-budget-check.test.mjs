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
    lines: 2,
    nonWhitespaceChars: 9,
    linesOk: true,
    textOk: true,
    ok: true,
  });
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
