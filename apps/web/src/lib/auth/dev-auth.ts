import type { GrantedRole } from "../domain-language";

function parseLocalhostAuthority(value: string | null | undefined): string | null {
  if (!value || value.length > 64 || /[\s,\u0000-\u001f\u007f/@\\?#]/.test(value)) return null;
  const candidate = value.trim().toLowerCase();
  const match = /^(localhost|127\.0\.0\.1|\[::1\])(?::([1-9]\d{0,4}))?$/.exec(candidate);
  if (!match) return null;
  const port = match[2] ? Number(match[2]) : null;
  if (port !== null && port > 65535) return null;
  return match[1];
}

const DEV_AUTH_BYPASS_ROLES = [
  "benevole",
  "coordinateur",
  "scientifique",
  "entreprise",
  "elu",
  "admin",
  "max",
] as const satisfies readonly GrantedRole[];

function readEnvFlag(name: string): boolean {
  return process.env[name] === "1" || process.env[name] === "true";
}

export function isDevAuthBypassForced(): boolean {
  return readEnvFlag("CMM_DEV_AUTH_BYPASS");
}

function isGitHubCodespaces(): boolean {
  return readEnvFlag("CODESPACES");
}

function readEnvValue(name: string, fallback: string): string {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

export function isLocalhostHost(hostname: string | null | undefined, bindAddress = false): boolean {
  return (bindAddress && hostname?.trim().toLowerCase() === "::1") || parseLocalhostAuthority(hostname) !== null;
}

export function isDevAuthBypassEnabled(hostname: string | null | undefined, forwardedHost?: string | null): boolean {
  const vercelEnvironment = process.env.VERCEL_ENV?.trim().toLowerCase();
  if (process.env.NODE_ENV !== "development" || vercelEnvironment === "production") {
    return false;
  }

  // Codespaces is an interactive Clerk Development environment, never a
  // synthetic identity surface, even when a launcher leaks the local flag.
  if (isGitHubCodespaces()) {
    return false;
  }

  if (!isLocalhostHost(hostname) || !isLocalhostHost(process.env.HOSTNAME, true)) {
    return false;
  }
  if (forwardedHost !== undefined && forwardedHost !== null && parseLocalhostAuthority(forwardedHost) !== parseLocalhostAuthority(hostname)) return false;

  if (readEnvFlag("CMM_DISABLE_DEV_AUTH_BYPASS")) {
    return false;
  }

  // Human localhost sessions use real Clerk. Codex launchers opt in explicitly.
  return isDevAuthBypassForced();
}

export function shouldUseDevAuthBypass(params: {
  hostname: string | null | undefined;
  forwardedHost?: string | null;
  clerkUserId: string | null | undefined;
}): boolean {
  if (!isDevAuthBypassEnabled(params.hostname, params.forwardedHost)) {
    return false;
  }

  if (isDevAuthBypassForced()) {
    return true;
  }

  return !params.clerkUserId;
}

export function getDevAuthBypassRole(): GrantedRole {
  const role = readEnvValue("CMM_DEV_AUTH_BYPASS_ROLE", "benevole");
  return DEV_AUTH_BYPASS_ROLES.includes(role as GrantedRole) ? (role as GrantedRole) : "benevole";
}

export function getDevAuthBypassUserId(): string {
  return readEnvValue("CMM_DEV_AUTH_BYPASS_USER_ID", "dev-localhost");
}

export function getDevAuthBypassDisplayName(): string {
  return readEnvValue("CMM_DEV_AUTH_BYPASS_DISPLAY_NAME", "Local preview");
}

export function getDevAuthBypassUsername(): string {
  return readEnvValue("CMM_DEV_AUTH_BYPASS_USERNAME", "local-preview");
}
