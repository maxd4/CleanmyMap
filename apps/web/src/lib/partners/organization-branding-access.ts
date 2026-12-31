import "server-only";
import { requireAdminAccess } from "@/lib/authz";
import { listOrganizations } from "@/lib/organizations/service";

export async function resolveOrganizationBrandingAccess(actorUserId: string, organizationId: string) {
  const admin = await requireAdminAccess();
  if (admin.ok) return { allowed: true, isAdmin: true, isOwner: false } as const;
  const memberships = await listOrganizations(actorUserId);
  const isOwner = memberships.some((membership) => membership.organization_id === organizationId
    && membership.state === "active" && membership.member_role === "owner");
  return { allowed: isOwner, isAdmin: false, isOwner } as const;
}
