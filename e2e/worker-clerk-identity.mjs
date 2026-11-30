import { readFileSync } from "node:fs";
import { CLERK_LIFECYCLE, resolveClerkRunArtifacts } from "./clerk-lifecycle.mjs";

export function parseClerkWorkerIdentity(raw, {
  configuredEmail = "",
  configuredUserId = "",
  expectedCampaignId = "",
  expectedExecutionId = "",
} = {}) {
  let candidate;
  try {
    candidate = JSON.parse(raw);
  } catch {
    throw new Error("The Clerk worker identity file is invalid JSON.");
  }
  if (candidate?.schemaVersion !== 2 || typeof candidate.userId !== "string" || !candidate.userId
    || typeof candidate.email !== "string" || !/^\S+@\S+\.\S+$/u.test(candidate.email)
    || !Object.values(CLERK_LIFECYCLE).includes(candidate.lifecycle)
    || typeof candidate.runId !== "string" || !candidate.runId
    || typeof candidate.campaignId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9-]{0,180}$/.test(candidate.campaignId)
    || !candidate.executionId || typeof candidate.executionId !== "string") {
    throw new Error("The Clerk worker identity has an invalid schema.");
  }
  if (expectedCampaignId && expectedCampaignId !== candidate.campaignId) {
    throw new Error("The Clerk worker identity belongs to another or stale Playwright campaign.");
  }
  if (expectedExecutionId && expectedExecutionId !== candidate.executionId) {
    throw new Error("The Clerk worker identity belongs to another Playwright execution.");
  }
  if (configuredEmail && configuredEmail !== candidate.email) {
    throw new Error("The Clerk worker identity email does not match the configured E2E_CLERK_USER_EMAIL.");
  }
  if (configuredUserId && configuredUserId !== candidate.userId) {
    throw new Error("The Clerk worker identity id does not match the configured E2E_CLERK_USER_ID.");
  }
  return {
    userId: candidate.userId,
    email: candidate.email,
    lifecycle: candidate.lifecycle,
    runId: candidate.runId,
    campaignId: candidate.campaignId,
    executionId: candidate.executionId,
  };
}

export function readClerkWorkerIdentity({ env = process.env, cwd = process.cwd() } = {}) {
  const campaignId = env.CMM_E2E_CLERK_CAMPAIGN_ID?.trim() ?? "";
  if (!campaignId) throw new Error("The Playwright Clerk campaign identity is missing.");
  const identityPath = resolveClerkRunArtifacts(campaignId, cwd).runtimeUser;
  let raw;
  try {
    raw = readFileSync(identityPath, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    const email = env.E2E_CLERK_USER_EMAIL?.trim() ?? "";
    const userId = env.E2E_CLERK_USER_ID?.trim() ?? "";
    if (!email) return null;
    return {
      userId,
      email,
      lifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT,
      runId: "",
      campaignId,
      executionId: env.CMM_PLAYWRIGHT_EXECUTION_ID ?? "",
    };
  }
  return parseClerkWorkerIdentity(raw, {
    configuredEmail: env.E2E_CLERK_USER_EMAIL?.trim() ?? "",
    configuredUserId: env.E2E_CLERK_USER_ID?.trim() ?? "",
    expectedCampaignId: campaignId,
    expectedExecutionId: env.CMM_PLAYWRIGHT_EXECUTION_ID?.trim() ?? "",
  });
}
