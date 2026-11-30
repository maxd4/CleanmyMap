import { readFileSync } from "node:fs";
import path from "node:path";
import { CLERK_LIFECYCLE } from "./clerk-lifecycle.mjs";

export const CLERK_WORKER_IDENTITY_FILE = path.join("artifacts", "playwright", "clerk", "runtime-user.json");

export function parseClerkWorkerIdentity(raw, { configuredEmail = "", configuredUserId = "" } = {}) {
  let candidate;
  try {
    candidate = JSON.parse(raw);
  } catch {
    throw new Error("The Clerk worker identity file is invalid JSON.");
  }
  if (candidate?.schemaVersion !== 1 || typeof candidate.userId !== "string" || !candidate.userId
    || typeof candidate.email !== "string" || !/^\S+@\S+\.\S+$/u.test(candidate.email)
    || !Object.values(CLERK_LIFECYCLE).includes(candidate.lifecycle)) {
    throw new Error("The Clerk worker identity file has an invalid schema.");
  }
  if (configuredEmail && configuredEmail !== candidate.email) {
    throw new Error("The Clerk worker identity email does not match the configured E2E_CLERK_USER_EMAIL.");
  }
  if (configuredUserId && configuredUserId !== candidate.userId) {
    throw new Error("The Clerk worker identity id does not match the configured E2E_CLERK_USER_ID.");
  }
  return { userId: candidate.userId, email: candidate.email, lifecycle: candidate.lifecycle };
}

export function readClerkWorkerIdentity({ env = process.env, cwd = process.cwd() } = {}) {
  const identityPath = path.join(cwd, CLERK_WORKER_IDENTITY_FILE);
  let raw;
  try {
    raw = readFileSync(identityPath, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    const email = env.E2E_CLERK_USER_EMAIL?.trim() ?? "";
    const userId = env.E2E_CLERK_USER_ID?.trim() ?? "";
    return email || userId
      ? { email, userId, lifecycle: email ? CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT : CLERK_LIFECYCLE.TEMPORARY }
      : null;
  }
  return parseClerkWorkerIdentity(raw, {
    configuredEmail: env.E2E_CLERK_USER_EMAIL?.trim() ?? "",
    configuredUserId: env.E2E_CLERK_USER_ID?.trim() ?? "",
  });
}
