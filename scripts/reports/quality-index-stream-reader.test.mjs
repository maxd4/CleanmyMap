import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";

import { buildCoverageZoneCatalog } from "./coverage-zone-catalog.mjs";
import { generateQualityFileIndex } from "./quality-file-index.mjs";
import { writeJsonInChunks } from "./quality-index-output.mjs";
import { readQualityIndexForZones, readQualityIndexInput } from "./quality-index-stream-reader.mjs";
import { createAuditPaths } from "../audits/quality-audit-storage.mjs";

function verifyZipFullIntegrity(zipBuffer, expectedDir) {
  const eocdOffset = zipBuffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocdOffset >= 0, "EOCD signature missing");
  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cursor = zipBuffer.readUInt32LE(eocdOffset + 16);
  const extractedNames = [];

  for (let index = 0; index < entryCount; index += 1) {
    assert.equal(zipBuffer.readUInt32LE(cursor), 0x02014b50);
    const expectedCrc = zipBuffer.readUInt32LE(cursor + 16);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLength = zipBuffer.readUInt16LE(cursor + 28);
    const extraLength = zipBuffer.readUInt16LE(cursor + 30);
    const commentLength = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");

    assert.equal(zipBuffer.readUInt32LE(localHeaderOffset), 0x04034b50);
    const localNameLength = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const inflated = zlib.inflateRawSync(zipBuffer.subarray(dataStart, dataStart + compressedSize));
    assert.equal(inflated.length, uncompressedSize, `size mismatch for ${name}`);
    assert.equal(zlib.crc32(inflated) >>> 0, expectedCrc, `CRC32 mismatch for ${name}`);
    assert.equal(Buffer.compare(inflated, fs.readFileSync(path.join(expectedDir, name))), 0, `byte mismatch for ${name}`);

    extractedNames.push(name);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return extractedNames;
}

test("readQualityIndexForZones lit par morceaux avec UTF-8 multi-octets et produit le même catalogue zones", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-index-stream-"));
  const indexPath = path.join(dir, "index.json");
  const sha = "a".repeat(40);
  const fullIndex = {
    schemaVersion: 2,
    kind: "quality-file-index",
    auditedHead: sha,
    provenance: "COMMITTED_SNAPSHOT",
    triage: { giant: "texte avec accolades { [ ] } et \"guillemets\" éà€", nested: [1, 2, 3] },
    audits: { maintainability: { state: "PRESENT", ignored: true } },
    architecture: {
      state: "PRESENT",
      gitSha: sha,
      provenance: { gitRef: sha, verified: true },
      graphSummary: { unresolvedInternalImports: 0 },
      domains: [{ domain: "components/actions", files: ["apps/web/src/components/actions/action.ts"] }],
      files: [{
        path: "apps/web/src/components/actions/action.ts",
        extraHeavyField: { skipped: true },
        relations: {
          dependencies: [{ from: "apps/web/src/components/actions/action.ts", to: "apps/web/src/lib/shared.ts", kind: "runtime", sourceKind: "runtime", crossDomain: true, line: 3 }],
          dependents: [{ from: "apps/web/src/components/actions/action.test.ts", to: "apps/web/src/components/actions/action.ts", kind: "static", sourceKind: "test", line: 2 }],
        },
      }],
    },
    files: [{
      path: "apps/web/src/components/actions/action.ts",
      metrics: {
        hotspots: { state: "PRESENT", items: [{ heavy: "ignored-{}-[]" }] },
        controlFlowStructure: { state: "PRESENT", items: [{ heavy: true }] },
        coverage: {
          state: "MEASURED",
          items: [{
            state: "MEASURED",
            metrics: {
              statements: { covered: 1, total: 2, pct: 50 },
              branches: { covered: 0, total: 1, pct: 0 },
              functions: { covered: 1, total: 1, pct: 100 },
              lines: { covered: 1, total: 2, pct: 50 },
            },
            uncoveredBranches: 1,
            uncoveredBranchLines: [10],
            provenance: { auditedSha: sha, evidenceState: "VERIFIED" },
          }],
        },
      },
      architecture: {
        relations: {
          dependencies: [{ from: "apps/web/src/components/actions/action.ts", to: "apps/web/src/lib/shared.ts", kind: "runtime", sourceKind: "runtime", crossDomain: true, line: 3 }],
          dependents: [{ from: "apps/web/src/components/actions/action.test.ts", to: "apps/web/src/components/actions/action.ts", kind: "static", sourceKind: "test", line: 2 }],
        },
      },
    }],
  };

  try {
    const chunks = [];
    writeJsonInChunks(fullIndex, (chunk) => chunks.push(chunk), { flushThreshold: 13 });
    fs.writeFileSync(indexPath, Buffer.concat(chunks));

    const streamed = readQualityIndexForZones(indexPath, { chunkBytes: 17 });
    assert.equal(streamed.triage, undefined);
    assert.equal(streamed.audits, undefined);
    assert.equal(streamed.files[0].metrics.hotspots, undefined);
    assert.deepEqual(
      buildCoverageZoneCatalog(streamed, { runtime: "web", zone: "web:components:actions" }),
      buildCoverageZoneCatalog(fullIndex, { runtime: "web", zone: "web:components:actions" }),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readQualityIndexForZones gère files/architecture null et rejette un JSON tronqué", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-index-stream-edge-"));
  try {
    const nullPath = path.join(dir, "nulls.json");
    fs.writeFileSync(nullPath, JSON.stringify({ kind: "quality-file-index", files: null, architecture: null }));
    const parsed = readQualityIndexForZones(nullPath, { chunkBytes: 8 });
    assert.equal(parsed.files, null);
    assert.equal(parsed.architecture, null);

    const brokenPath = path.join(dir, "broken.json");
    fs.writeFileSync(brokenPath, "{\"kind\":\"quality-file-index\",\"files\":[{\"path\":\"a.ts\"");
    assert.throws(() => readQualityIndexForZones(brokenPath, { chunkBytes: 8 }), /JSON invalide/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("chaîne complète génération, intégrité ZIP effective, lecture streaming et sélection de zone", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-index-e2e-"));
  const sha = "b".repeat(40);
  const runId = "chain-run";
  const targetFile = "apps/web/src/components/actions/sample.ts";
  try {
    const shaRoot = path.join(root, "artifacts", "quality-audits", sha);
    fs.mkdirSync(shaRoot, { recursive: true });
    const baseReports = {
      "dead-code": { status: "PASS", currentFindings: [], baseline: { findings: [] }, justifications: { justifications: [] }, comparison: { currentCount: 0, newFindings: [], historicalActionableFindings: [], keepJustifiedFindings: [], resolvedFindings: [], staleKeepJustifications: [] } },
      duplication: { status: "PASS", results: [{ scopeName: "runtime", metrics: { clones: 0, duplicatedLines: 0, duplicatedTokens: 0, newClones: 0 }, fingerprints: [], occurrences: [] }], justificationReport: { classifications: {}, classificationCounts: {} } },
      "top-heavy": { status: "PASS", rows: [{ file: targetFile, kind: "runtime", lines: 20, bytes: 400, generated: false }], baseline: { allowed: [], review: [] }, evaluation: { blockingFindings: [], reviewRatchetViolations: [] } },
      complexity: { status: "PASS", metrics: [], result: { failures: [], reviews: [], improvements: [], stale: [] } },
      cycles: { status: "SKIPPED_BY_POLICY", reason: "policy", cycleObjects: [], comparison: { added: [], stale: [] } },
    };
    const manifests = {};
    for (const [audit, report] of Object.entries(baseReports)) {
      const paths = createAuditPaths({ root, auditedHead: sha, audit, runId });
      const manifest = { schemaVersion: 1, audit, runId, auditedHead: sha, readProvenance: "COMMITTED_SNAPSHOT", status: report.status, attentionRequired: false, generatedAt: "2026-12-08T12:00:00.000Z" };
      manifests[audit] = manifest;
      fs.writeFileSync(paths.manifest, `${JSON.stringify(manifest)}\n`);
      fs.writeFileSync(paths.report, `${JSON.stringify(report)}\n`);
      fs.writeFileSync(paths.summary, `# ${audit}\n`);
    }
    const allPaths = createAuditPaths({ root, auditedHead: sha, audit: "all", runId });
    fs.writeFileSync(allPaths.manifest, `${JSON.stringify({ schemaVersion: 1, audit: "all", runId, auditedHead: sha, readProvenance: "COMMITTED_SNAPSHOT", status: "SKIPPED_BY_POLICY", attentionRequired: false, generatedAt: "2026-12-08T12:00:00.000Z" })}\n`);
    fs.writeFileSync(allPaths.report, `${JSON.stringify({ status: "SKIPPED_BY_POLICY", audits: Object.keys(baseReports).map((audit) => ({ audit, status: manifests[audit].status })) })}\n`);
    fs.writeFileSync(allPaths.summary, "# all\n");

    const architecture = {
      state: "PRESENT",
      gitSha: sha,
      provenance: { gitRef: sha, verified: true },
      graphSummary: { unresolvedInternalImports: 0 },
      domains: [{ domain: "components/actions", files: [targetFile] }],
      files: [{ path: targetFile, domain: "components/actions", layer: "ui", effectiveLayer: "ui", sourceKind: "runtime", metrics: { fanIn: { runtime: 0 }, fanOut: { runtime: 0 } }, findings: { crossDomainImports: { state: "NONE", items: [] }, layerCrossings: { state: "NONE", items: [] }, boundaryViolations: { state: "NONE", items: [] }, unresolvedInternal: { state: "NONE", items: [] } }, relations: { dependencies: [], dependents: [] } }],
      boundary: { state: "PRESENT", blocking: [], current: [] },
    };

    const generated = await generateQualityFileIndex({ root, auditedSha: sha, runId, mode: "ALL", includeBundle: true, architecture });
    const zipBuffer = fs.readFileSync(generated.paths.bundle);
    const zipEntries = verifyZipFullIntegrity(zipBuffer, shaRoot);
    assert.ok(zipEntries.includes(`quality-index--${runId}--index.json`));
    assert.ok(zipEntries.includes(`quality-index--${runId}--summary.md`));

    const streamedIndex = readQualityIndexInput(generated.paths.index, { streamThresholdBytes: 1 });
    const selected = buildCoverageZoneCatalog(streamedIndex, { runtime: "web", domain: "components", subdomain: "actions", zone: "web:components:actions" });
    assert.equal(selected.candidateSha, sha);
    assert.equal(selected.zones.length, 1);
    assert.equal(selected.zones[0].id, "web:components:actions");
    assert.equal(selected.zones[0].files[0].path, targetFile);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
