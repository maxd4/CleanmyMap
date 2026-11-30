import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import picomatch from "picomatch";

import { buildVitestArguments, escapeCoverageGlobPath } from "./targeted-web-coverage-command.mjs";

const matcherOptions = { contains: true, dot: true };

test("coverage include normalizes Windows and POSIX paths and selects one Next route file", () => {
  const root = path.resolve("apps/web");
  const posixFile = "src/app/(app)/rapports/[slug]/file+@!{draft}.tsx";
  const windowsFile = String.raw`src\app\(app)\rapports\[slug]\file+@!{draft}.tsx`;
  const posixPattern = escapeCoverageGlobPath(posixFile, root);
  const windowsPattern = escapeCoverageGlobPath(windowsFile, root);
  const expected = path.resolve(root, posixFile).replaceAll("\\", "/");
  const adjacentExtension = `${expected}x`;
  const repeatedUnderAnotherRoot = `/other/repository/${posixFile}`;

  assert.equal(windowsPattern, posixPattern);
  assert.equal(picomatch.isMatch(expected, posixPattern, matcherOptions), true);
  assert.equal(picomatch.isMatch(adjacentExtension, posixPattern, matcherOptions), false);
  assert.equal(picomatch.isMatch(repeatedUnderAnotherRoot, posixPattern, matcherOptions), false);
  const args = buildVitestArguments({ fullSuite: false, files: [windowsFile], coverageRoot: root });
  assert.equal(args.filter((argument) => argument.startsWith("--coverage.include=")).length, 1);
  assert.ok(args.includes("--coverage.reporter=json"), "the Istanbul detail report remains enabled");
  assert.throws(() => escapeCoverageGlobPath("../../outside.ts", root), /inside the Web project/);
});

test("coverage include treats glob metacharacters in a literal filename as data", () => {
  const root = path.resolve("apps/web");
  const file = "src/lib/literal*?[]{}!+@()^$|.tsx";
  const pattern = escapeCoverageGlobPath(file, root);
  const expected = path.resolve(root, file).replaceAll("\\", "/");

  assert.equal(picomatch.isMatch(expected, pattern, matcherOptions), true);
  assert.equal(picomatch.isMatch(`${expected}.map`, pattern, matcherOptions), false);
});
