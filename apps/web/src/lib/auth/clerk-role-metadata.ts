import type { Role } from "@/lib/domain-language";
import { resolveActiveRole } from "@/lib/profiles";

type ClerkPublicMetadata = Record<string, unknown> | null | undefined;

export function buildClerkRolePublicMetadata(
  metadata: ClerkPublicMetadata,
  role: Role,
): Record<string, unknown> {
  const existing = metadata ?? {};
  const currentActiveRole =
    typeof existing.activeRole === "string"
      ? existing.activeRole
      : typeof existing.activeProfile === "string"
        ? existing.activeProfile
        : null;

  return {
    ...existing,
    role,
    profile: role,
    activeRole: resolveActiveRole({ metadataActiveRole: currentActiveRole, grantedRole: role }),
  };
}
