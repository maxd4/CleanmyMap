import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { gitExecutable } from "../../../scripts/ci/git-executable.mjs";
import { readFileNoFollow, resolvePathWithinRoot } from "../../../scripts/ci/safe-paths.mjs";

export const CAPTURE_TOOL_NAME = "capture-pages.mjs";
const SHA40 = /^[a-f0-9]{40}$/iu;
const SHA64 = /^[a-f0-9]{64}$/iu;
const BUILD_ID = /^[A-Za-z0-9._-]{1,128}$/u;

export function isRuntimeAttestationValid(run, expectedCandidateTreeSha) {
  const attestation = run?.runtimeAttestation;
  return attestation?.runtimeAttested === true
    && SHA40.test(run?.runtimeSha ?? "")
    && run.runtimeSha === run.checkoutSha
    && run.checkoutSha === run.repositorySha
    && attestation.runtimeSha === run.runtimeSha
    && attestation.checkoutSha === run.checkoutSha
    && SHA40.test(attestation.candidateTreeSha ?? "")
    && attestation.candidateTreeSha === expectedCandidateTreeSha
    && attestation.candidateAttestationMethod === "materialized-git-tree-v1"
    && BUILD_ID.test(attestation.buildId ?? "")
    && SHA64.test(attestation.buildManifestSha256 ?? "");
}

export function isRuntimeAttestationSidecarValid(run, provenance, expectedCandidateTreeSha) {
  const attestation = run?.runtimeAttestation;
  return isRuntimeAttestationValid(run, expectedCandidateTreeSha)
    && provenance?.repositoryCommit === run.repositorySha
    && provenance?.checkoutSha === run.checkoutSha
    && provenance?.runtimeSha === run.runtimeSha
    && provenance?.runtimeCandidateTreeSha === attestation.candidateTreeSha
    && provenance?.runtimeAttestationMethod === attestation.candidateAttestationMethod
    && provenance?.runtimeBuildId === attestation.buildId
    && provenance?.runtimeBuildManifestSha256 === attestation.buildManifestSha256;
}

export function createCaptureRuntimeSidecarEvidence(run) {
  const attestation = run?.runtimeAttestation;
  if (!isRuntimeAttestationValid(run, attestation?.candidateTreeSha)) {
    throw new Error("Cannot write capture provenance without a complete runtime attestation.");
  }
  return {
    repositoryCommit: run.repositorySha,
    checkoutSha: run.checkoutSha,
    runtimeSha: run.runtimeSha,
    runtimeCandidateTreeSha: attestation.candidateTreeSha,
    runtimeAttestationMethod: attestation.candidateAttestationMethod,
    runtimeBuildId: attestation.buildId,
    runtimeBuildManifestSha256: attestation.buildManifestSha256,
  };
}

export function isCaptureToolEvidenceValid(provenance, expectedRunnerSha) {
  const tool = typeof provenance?.captureTool === "string"
    ? path.posix.basename(provenance.captureTool.replaceAll("\\", "/"))
    : "";
  return tool === CAPTURE_TOOL_NAME && provenance?.captureToolSha256 === expectedRunnerSha;
}

export async function hashCaptureSource(repositoryRoot, relativeSource, {
  sourceRoot = repositoryRoot,
  expectedRuntimeSha = null,
} = {}) {
  if (typeof relativeSource !== "string" || !relativeSource) return null;
  try {
    const repositoryPath = relativeSource.replaceAll("\\", "/").replace(/^\.\//u, "");
    if (!repositoryPath || path.posix.isAbsolute(repositoryPath) || repositoryPath.split("/").includes("..")) return null;
    const sourcePath = resolvePathWithinRoot(sourceRoot, repositoryPath);
    const { bytes } = await readFileNoFollow(sourcePath, { maxBytes: Number.MAX_SAFE_INTEGER, label: "capture runtime source" });
    if (expectedRuntimeSha !== null) {
      if (!SHA40.test(expectedRuntimeSha)) return null;
      const expectedBlob = execFileSync(gitExecutable(), ["rev-parse", "--verify", `${expectedRuntimeSha}:${repositoryPath}`], {
        cwd: repositoryRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      const actualBlob = execFileSync(gitExecutable(), ["hash-object", "--stdin"], {
        cwd: repositoryRoot,
        input: bytes,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "ignore"],
      }).trim();
      if (!expectedBlob || actualBlob !== expectedBlob) return null;
    }
    return createHash("sha256").update(bytes).digest("hex");
  } catch {
    return null;
  }
}

export async function hashCaptureRuntimeSource(repositoryRoot, runtimeSource, options = {}) {
  return hashCaptureSource(repositoryRoot, runtimeSource, options);
}

export function isRuntimeSourceEvidenceValid(provenance, expectedPath, expectedSha256) {
  return typeof expectedPath === "string"
    && provenance?.runtimeSource === expectedPath
    && typeof expectedSha256 === "string"
    && /^[a-f0-9]{64}$/iu.test(expectedSha256)
    && provenance?.runtimeSourceSha256 === expectedSha256;
}

export async function inspectCaptureImageTechnicalEvidence(imageBytes, provenance, viewportName) {
  try {
    const metadata = await sharp(imageBytes, { failOn: "error" }).metadata();
    const width = viewportName === "desktop" ? 1440 : viewportName === "mobile" ? 390 : 0;
    const height = viewportName === "desktop" ? 960 : viewportName === "mobile" ? 844 : 0;
    const checks = {
      webp: metadata.format === "webp",
      imageWidth: metadata.width === width,
      imageHeight: metadata.height === provenance?.viewport?.capturedPixelHeight && metadata.height >= height,
      viewport: provenance?.viewport?.name === viewportName && provenance.viewport.width === width
        && provenance.viewport.height === height && provenance.viewport.zoomPercent === 100
        && provenance.viewport.capturedPixelWidth === metadata.width
        && provenance.viewport.capturedPixelHeight === metadata.height,
      renderFlags: provenance?.lossless === true && provenance?.fullPage === true,
    };
    return { valid: Object.values(checks).every(Boolean), checks, metadata };
  } catch {
    return { valid: false, checks: { webp: false, imageWidth: false, imageHeight: false, viewport: false, renderFlags: false }, metadata: null };
  }
}
