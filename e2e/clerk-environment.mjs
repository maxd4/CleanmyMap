import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const CLERK_KEY_NAMES = ["CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"];

function parseEnvAssignment(line) {
  let candidate = line.trimStart();
  if (candidate.startsWith("export ")) candidate = candidate.slice("export ".length);
  const separator = candidate.indexOf("=");
  if (separator <= 0) return null;
  const key = candidate.slice(0, separator).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;
  let value = candidate.slice(separator + 1).trim();
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    value = value.slice(1, -1);
  }
  return { key, value };
}

function resolveEnvironmentFile({ workingDirectory, environment }) {
  const candidateRoot = path.resolve(workingDirectory);
  const candidateFile = path.join(candidateRoot, "apps", "web", ".env.local");
  if (existsSync(candidateFile)) return { file: candidateFile, source: "candidate" };

  if (environment.CMM_VALIDATION_SCOPE === "DYNAMIC_CANDIDATE") {
    const declaredCandidateRoot = environment.CMM_DYNAMIC_CANDIDATE_ROOT;
    const canonicalRoot = environment.CMM_CANONICAL_REPO_ROOT;
    if (!declaredCandidateRoot || path.resolve(declaredCandidateRoot) !== candidateRoot || !canonicalRoot) {
      throw new Error("CLERK_ENV_CANDIDATE_IDENTITY_INVALID: canonical environment fallback requires the verified candidate root.");
    }
    const canonicalFile = path.join(path.resolve(canonicalRoot), "apps", "web", ".env.local");
    if (existsSync(canonicalFile)) return { file: canonicalFile, source: "canonical-fallback" };
  }

  const inheritedClerkKeys = CLERK_KEY_NAMES.filter((name) => Boolean(environment[name]?.trim()));
  if (inheritedClerkKeys.length === CLERK_KEY_NAMES.length) {
    return { file: null, source: "inherited" };
  }
  throw new Error("CLERK_ENV_FILE_MISSING: apps/web/.env.local is unavailable to this Playwright process.");
}

export function loadWebEnvironment({ workingDirectory = process.cwd(), environment = process.env } = {}) {
  const resolved = resolveEnvironmentFile({ workingDirectory, environment });
  const assignments = new Map();
  if (resolved.file) {
    for (const line of readFileSync(resolved.file, "utf8").split(/\r?\n/)) {
      const assignment = parseEnvAssignment(line);
      if (assignment) assignments.set(assignment.key, assignment.value);
    }
  }

  const inheritedClerkKeys = CLERK_KEY_NAMES.filter((name) => Boolean(environment[name]?.trim()));
  if (inheritedClerkKeys.length === 1) {
    throw new Error("CLERK_CREDENTIAL_SOURCE_MISMATCH: inherited Clerk keys must be supplied as a pair.");
  }
  if (inheritedClerkKeys.length === 0) {
    const hasFilePair = CLERK_KEY_NAMES.every((name) => Boolean(assignments.get(name)?.trim()));
    if (!hasFilePair) throw new Error("CLERK_CREDENTIAL_PAIR_MISSING: the selected environment source has no complete Clerk key pair.");
    for (const name of CLERK_KEY_NAMES) environment[name] = assignments.get(name);
  }

  for (const [key, value] of assignments) {
    if (key === "E2E_CLERK_USER_EMAIL" && environment.CMM_E2E_CLERK_LIFECYCLE === "TEMPORARY") continue;
    if (CLERK_KEY_NAMES.includes(key) || environment[key]) continue;
    environment[key] = value;
  }

  const clerkKeySource = inheritedClerkKeys.length === CLERK_KEY_NAMES.length
    ? environment.CMM_CLERK_KEY_SOURCE ?? "inherited"
    : "file";
  environment.CMM_CLERK_ENV_FILE_SOURCE = resolved.source;
  environment.CMM_CLERK_KEY_SOURCE = clerkKeySource;

  return {
    envFileSource: resolved.source,
    clerkKeySource,
    envFileLoaded: Boolean(resolved.file),
  };
}
