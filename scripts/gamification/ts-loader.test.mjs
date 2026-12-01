import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { load } from "./ts-loader.mjs";

test("transforms TypeScript parameter properties for the reconciliation runner", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cmm-gamification-loader-"));
  const file = path.join(directory, "fixture.ts");
  try {
    await writeFile(file, `export class DomainError extends Error {
  constructor(public readonly code: number) { super("denied"); }
}`);
    const loaded = await load(pathToFileURL(file).href, {}, async () => {
      throw new Error("TypeScript fixture must be handled by the local loader");
    });
    const moduleUrl = `data:text/javascript;base64,${Buffer.from(loaded.source).toString("base64")}`;
    const fixture = await import(moduleUrl);
    const error = new fixture.DomainError(403);
    assert.equal(error.message, "denied");
    assert.equal(error.code, 403);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("loads imported JSON as a native module for the reconciliation runner", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cmm-gamification-json-"));
  const file = path.join(directory, "roles.json");
  try {
    await writeFile(file, JSON.stringify({ admin: "admin", benevole: "benevole" }));
    const loaded = await load(pathToFileURL(file).href, {}, async () => {
      throw new Error("JSON fixture must be handled by the local loader");
    });
    const moduleUrl = `data:text/javascript;base64,${Buffer.from(loaded.source).toString("base64")}`;
    const fixture = await import(moduleUrl);
    assert.deepEqual(fixture.default, { admin: "admin", benevole: "benevole" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
