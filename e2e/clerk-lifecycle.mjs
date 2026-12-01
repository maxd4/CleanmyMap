import { createHash, randomUUID } from "node:crypto";
import path from "node:path";

export const CLERK_LIFECYCLE = Object.freeze({
  TEMPORARY: "TEMPORARY",
  PERSISTENT_DEVELOPMENT: "PERSISTENT_DEVELOPMENT",
});

export const TEMPORARY_OWNER = "cleanmymap-playwright";
const TEMPORARY_EMAIL_PATTERN = /^cmm-e2e-[0-9a-z-]+\+clerk_test@/i;

export function resolveClerkLifecycle({ configuredEmail, requestedLifecycle } = {}) {
  const email = configuredEmail?.trim() ?? "";
  const requested = requestedLifecycle?.trim() || "";

  if (requested && !Object.values(CLERK_LIFECYCLE).includes(requested)) {
    throw new Error("CMM_E2E_CLERK_LIFECYCLE must be TEMPORARY or PERSISTENT_DEVELOPMENT.");
  }
  if (requested === CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT && !email) {
    throw new Error("PERSISTENT_DEVELOPMENT requires the existing E2E_CLERK_USER_EMAIL contract.");
  }
  if (requested === CLERK_LIFECYCLE.TEMPORARY && email) {
    throw new Error("TEMPORARY must not reuse the persistent E2E_CLERK_USER_EMAIL contract.");
  }

  return requested || (email ? CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT : CLERK_LIFECYCLE.TEMPORARY);
}

export function buildTemporaryEmail(runId = Date.now().toString(36)) {
  // Campaign IDs include the Playwright execution ID and UUID. Keep the
  // address unique per campaign while staying below RFC email local-part limits.
  const campaignKey = createHash("sha256").update(String(runId)).digest("hex").slice(0, 32);
  return `cmm-e2e-${campaignKey}+clerk_test@example.com`;
}

export function buildTemporaryRunId({ now = Date.now(), entropy = randomUUID() } = {}) {
  return `${now.toString(36)}-${entropy}`;
}

export function buildClerkCampaignId(executionId, entropy) {
  const base = String(executionId ?? "").trim().replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const hash = createHash("sha256").update(base).digest("hex");
  const stableEntropy = entropy ?? `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
  if (!base || !/^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/.test(base) || !/^[0-9a-f-]{36}$/i.test(stableEntropy)) {
    throw new Error("A unique, safe Playwright execution identity is required for Clerk artifacts.");
  }
  return `${base}-clerk-${stableEntropy}`;
}

export function resolveClerkExecutionId(env = process.env, { processId = process.pid, entropy = randomUUID() } = {}) {
  const provided = env.CMM_PLAYWRIGHT_EXECUTION_ID?.trim();
  const executionId = provided || (env.GITHUB_RUN_ID
    ? `gh-${env.GITHUB_RUN_ID}-a${env.GITHUB_RUN_ATTEMPT || "1"}`
    : `local-${processId}-${entropy}`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(executionId)) {
    throw new Error("Playwright execution identity must use safe identifier characters.");
  }
  return executionId;
}

export function resolveClerkRunArtifacts(campaignId = process.env.CMM_E2E_CLERK_CAMPAIGN_ID, cwd = process.cwd()) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,180}$/.test(String(campaignId ?? ""))) {
    throw new Error("A unique Playwright campaign identity is required for Clerk artifacts.");
  }
  const directory = path.join(cwd, "artifacts", "playwright", "clerk", "runs", campaignId);
  return {
    directory,
    authState: `${directory}/user.json`,
    managedUser: `${directory}/managed-user.json`,
    managedMember: `${directory}/enterprise-organization-member.json`,
    runtimeUser: `${directory}/runtime-user.json`,
  };
}

export function createTemporaryMetadata({ userId, runId, campaignId }) {
  if (!userId || !runId || !campaignId) throw new Error("Temporary Clerk metadata requires a user id, run id and campaign id.");
  return {
    version: 2,
    owner: TEMPORARY_OWNER,
    lifecycle: CLERK_LIFECYCLE.TEMPORARY,
    userId,
    runId,
    campaignId,
  };
}

export function buildE2EPublicMetadata(existingMetadata = {}, lifecycle, claimTemporaryOwnership = false, runId = "", campaignId = "") {
  return {
    ...existingMetadata,
    cleanmymapE2E: true,
    cleanmymapLifecycle: lifecycle,
    ...(claimTemporaryOwnership && lifecycle === CLERK_LIFECYCLE.TEMPORARY
      ? { cleanmymapOwner: TEMPORARY_OWNER, cleanmymapRunId: runId, cleanmymapCampaignId: campaignId }
      : {}),
  };
}

export function parseManagedUserMetadata(raw) {
  try {
    const candidate = JSON.parse(raw);
    if (
      candidate?.version !== 2 ||
      candidate.owner !== TEMPORARY_OWNER ||
      candidate.lifecycle !== CLERK_LIFECYCLE.TEMPORARY ||
      typeof candidate.userId !== "string" ||
      candidate.userId.length === 0 ||
      typeof candidate.runId !== "string" ||
      candidate.runId.length === 0 ||
      typeof candidate.campaignId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9-]{0,180}$/.test(candidate.campaignId)
    ) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

export function isOwnedTemporaryUser(metadata, user, { expectedRunId = "", expectedCampaignId = "" } = {}) {
  if (!metadata || !user) return false;
  if (!expectedRunId || !expectedCampaignId || metadata.runId !== expectedRunId || metadata.campaignId !== expectedCampaignId
    || metadata.userId !== user.id || metadata.lifecycle !== CLERK_LIFECYCLE.TEMPORARY) return false;

  const publicMetadata = user.publicMetadata ?? {};
  const isHarnessUser =
    publicMetadata.cleanmymapE2E === true &&
    publicMetadata.cleanmymapOwner === TEMPORARY_OWNER &&
    publicMetadata.cleanmymapLifecycle === CLERK_LIFECYCLE.TEMPORARY &&
    publicMetadata.cleanmymapRunId === expectedRunId &&
    publicMetadata.cleanmymapCampaignId === expectedCampaignId;
  const hasTemporaryEmail = (user.emailAddresses ?? []).some((entry) =>
    TEMPORARY_EMAIL_PATTERN.test(entry.emailAddress ?? ""),
  );
  return isHarnessUser && hasTemporaryEmail;
}

export function assertClerkDevelopmentEnvironment(env = process.env) {
  const secretKey = env.CLERK_SECRET_KEY?.trim() ?? "";
  const publishableKey = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? "";
  if (!secretKey || !publishableKey) {
    throw new Error("Clerk Development credentials are required for the official Playwright harness.");
  }
  if (!secretKey.startsWith("sk_test_") || !publishableKey.startsWith("pk_test_")) {
    throw new Error("Only Clerk Development credentials are accepted by the official Playwright harness.");
  }
  if (/\r|\n/.test(secretKey) || /\r|\n/.test(publishableKey)) {
    throw new Error("Clerk credentials must be single-line values.");
  }
}
