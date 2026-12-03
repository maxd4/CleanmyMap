import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { verifyDynamicCandidateMaterialization } from "../../../scripts/ci/validation-evidence.mjs";

const SHA = /^[a-f0-9]{40}$/iu;
const BUILD_ID = /^[A-Za-z0-9._-]{1,128}$/u;

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function attestCaptureRuntime({
  repositoryRoot,
  baseUrl,
  environment = process.env,
  fetchImpl = fetch,
  verifyCandidate = verifyDynamicCandidateMaterialization,
  getCheckoutSha = (root) => execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
} = {}) {
  const root = path.resolve(repositoryRoot ?? process.cwd());
  const candidateRoot = String(environment.CMM_DYNAMIC_CANDIDATE_ROOT ?? "").trim();
  const canonicalRoot = String(environment.CMM_CANONICAL_REPO_ROOT ?? "").trim();
  const candidateSha = String(environment.CMM_DYNAMIC_CANDIDATE_SHA ?? "").trim().toLowerCase();
  if (environment.CMM_VALIDATION_SCOPE !== "DYNAMIC_CANDIDATE" || !canonicalRoot || !candidateRoot || !SHA.test(candidateSha)) {
    throw new Error("CAPTURE_RUNTIME_UNATTESTED: documentary captures require a verified DYNAMIC_CANDIDATE proof.");
  }
  if (path.resolve(candidateRoot) !== root) throw new Error("CAPTURE_RUNTIME_ROOT_MISMATCH: runner is not executing from the attested candidate tree.");
  const proof = verifyCandidate({ repositoryRoot: path.resolve(canonicalRoot), candidateRoot: root, candidateSha });
  if (!proof?.verified || proof.candidateSha?.toLowerCase() !== candidateSha) {
    throw new Error(`CAPTURE_RUNTIME_CANDIDATE_PROOF_FAILED: ${proof?.reason ?? "candidate identity mismatch"}.`);
  }
  const checkoutSha = String(getCheckoutSha(root)).trim().toLowerCase();
  if (!SHA.test(checkoutSha) || checkoutSha !== candidateSha) throw new Error("CAPTURE_RUNTIME_CHECKOUT_SHA_MISMATCH: candidate proof and checkout SHA differ.");

  const buildId = (await fs.readFile(path.join(root, "apps/web/.next/BUILD_ID"), "utf8")).trim();
  if (!BUILD_ID.test(buildId)) throw new Error("CAPTURE_RUNTIME_BUILD_ID_INVALID: candidate build ID is missing or malformed.");
  const localManifest = await fs.readFile(path.join(root, "apps/web/.next/static", buildId, "_buildManifest.js"));
  const localManifestSha256 = digest(localManifest);
  const manifestUrl = new URL(`/_next/static/${buildId}/_buildManifest.js`, baseUrl);
  const response = await fetchImpl(manifestUrl, { redirect: "manual", cache: "no-store" });
  if (response.status !== 200 || response.url && response.url !== manifestUrl.toString()) {
    throw new Error(`CAPTURE_RUNTIME_BUILD_NOT_SERVED: expected the attested Next.js build manifest (HTTP 200), received ${response.status}.`);
  }
  const servedManifestSha256 = digest(Buffer.from(await response.arrayBuffer()));
  if (servedManifestSha256 !== localManifestSha256) throw new Error("CAPTURE_RUNTIME_BUILD_MISMATCH: the server does not serve the attested candidate build.");

  return {
    checkoutSha,
    runtimeSha: candidateSha,
    candidateTreeSha: proof.candidateTreeSha,
    candidateAttestationMethod: proof.method,
    buildId,
    buildManifestSha256: localManifestSha256,
    runtimeAttested: true,
  };
}
