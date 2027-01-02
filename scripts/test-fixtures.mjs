import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function createTemporaryTestDirectory(testContext, prefix) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  testContext.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}
