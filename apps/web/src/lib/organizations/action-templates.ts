import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { canManageAction } from "@/lib/actions/permissions";
import { buildActionDuplicatePrefill, sanitizeActionTemplateConfig, type ActionTemplateConfig } from "@/lib/actions/action-duplication";
import { loadCanonicalActionOrganizerIdsForAction } from "@/lib/actions/participation/organizers";
import { loadActionById } from "@/lib/actions/store";
import { getCurrentUserIdentity } from "@/lib/authz";
import { listOrganizations } from "./service";

export type ActionTemplate = {
  id: string;
  organization_id: string;
  name: string;
  configuration: ActionTemplateConfig;
  created_by_clerk_id: string;
  updated_by_clerk_id: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

export class ActionTemplateServiceError extends Error {
  constructor(public readonly status: 403 | 404 | 409 | 503) {
    super("Action template operation unavailable");
  }
}

const templateRowSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  name: z.string(),
  configuration: z.unknown(),
  created_by_clerk_id: z.string(),
  updated_by_clerk_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  archived_at: z.string().nullable(),
});
const templateQueryResultSchema = z.object({
  data: z.unknown(),
  error: z.object({ code: z.string().optional() }).passthrough().nullable(),
});

async function executeTemplateQuery(query: unknown) {
  const raw: unknown = await (query as PromiseLike<unknown>);
  return templateQueryResultSchema.parse(raw);
}

function mapTemplate(value: unknown): ActionTemplate {
  try {
    const row = templateRowSchema.parse(value);
    return { ...row, configuration: sanitizeActionTemplateConfig(row.configuration) };
  } catch {
    throw new ActionTemplateServiceError(503);
  }
}

async function requireOrganizationManager(actor: string, organizationId: string) {
  const memberships = await listOrganizations(actor);
  const membership = memberships.find((entry) => entry.organization_id === organizationId && entry.state === "active");
  if (!membership || (membership.member_role !== "owner" && membership.member_role !== "manager")) {
    throw new ActionTemplateServiceError(403);
  }
}

async function loadTemplate(actor: string, organizationId: string, templateId: string, includeArchived = false) {
  await requireOrganizationManager(actor, organizationId);
  const result = await executeTemplateQuery(
    includeArchived
      ? getSupabaseServerClient(true).from("action_templates").select("*")
        .eq("organization_id", organizationId).eq("id", templateId).maybeSingle()
      : getSupabaseServerClient(true).from("action_templates").select("*")
        .eq("organization_id", organizationId).eq("id", templateId).is("archived_at", null).maybeSingle(),
  );
  const { data, error } = result;
  if (error) throw new ActionTemplateServiceError(503);
  if (!data) throw new ActionTemplateServiceError(404);
  return mapTemplate(data);
}

export async function listActionTemplates(actor: string, organizationId: string) {
  await requireOrganizationManager(actor, organizationId);
  const result = await executeTemplateQuery(getSupabaseServerClient(true).from("action_templates").select("*")
    .eq("organization_id", organizationId).is("archived_at", null).order("updated_at", { ascending: false }).limit(100));
  const { data, error } = result;
  if (error) throw new ActionTemplateServiceError(503);
  const rows = z.array(z.unknown()).nullable().parse(data);
  return (rows ?? []).map(mapTemplate);
}

async function createTemplate(actor: string, organizationId: string, name: string, configuration: ActionTemplateConfig) {
  await requireOrganizationManager(actor, organizationId);
  const payload = {
    organization_id: organizationId,
    name: name.trim(),
    configuration: sanitizeActionTemplateConfig(configuration),
    created_by_clerk_id: actor,
    updated_by_clerk_id: actor,
  };
  const { data, error } = await executeTemplateQuery(getSupabaseServerClient(true).from("action_templates").insert(payload).select("*").single());
  if (error) throw new ActionTemplateServiceError(error.code === "23514" || error.code === "23503" ? 409 : 503);
  return mapTemplate(data);
}

export function createBlankActionTemplate(actor: string, organizationId: string, name: string, configuration: unknown) {
  let safeConfiguration: ActionTemplateConfig;
  try { safeConfiguration = sanitizeActionTemplateConfig(configuration); }
  catch { throw new ActionTemplateServiceError(409); }
  return createTemplate(actor, organizationId, name, safeConfiguration);
}

export async function createActionTemplateFromAction(actor: string, organizationId: string, name: string, actionId: string) {
  await requireOrganizationManager(actor, organizationId);
  const client = getSupabaseServerClient(true);
  const [action, identity, organizers, link] = await Promise.all([
    loadActionById(client, actionId),
    getCurrentUserIdentity({ userId: actor }),
    loadCanonicalActionOrganizerIdsForAction(client, actionId),
    client.from("action_organizations").select("action_id").eq("organization_id", organizationId).eq("action_id", actionId).maybeSingle(),
  ]);
  if (!action || link.error || !link.data || action.status === "cancelled" || action.status === "rejected" || action.moderation_visibility === "hidden") {
    throw new ActionTemplateServiceError(404);
  }
  const permissionIdentity = identity ? { userId: actor, role: identity.role, activeRole: identity.activeRole } : null;
  if (!canManageAction(permissionIdentity, { createdByClerkId: action.created_by_clerk_id }, organizers)) {
    throw new ActionTemplateServiceError(403);
  }
  let configuration: ActionTemplateConfig;
  try { configuration = sanitizeActionTemplateConfig(buildActionDuplicatePrefill(action)); }
  catch { throw new ActionTemplateServiceError(409); }
  return createTemplate(actor, organizationId, name, configuration);
}

export async function updateActionTemplate(
  actor: string,
  organizationId: string,
  templateId: string,
  patch: { name?: string; configuration?: unknown },
) {
  await loadTemplate(actor, organizationId, templateId);
  let configuration: ActionTemplateConfig | undefined;
  if (patch.configuration !== undefined) {
    try { configuration = sanitizeActionTemplateConfig(patch.configuration); }
    catch { throw new ActionTemplateServiceError(409); }
  }
  const update = {
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(configuration !== undefined ? { configuration } : {}),
    updated_by_clerk_id: actor,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await executeTemplateQuery(getSupabaseServerClient(true).from("action_templates").update(update)
    .eq("organization_id", organizationId).eq("id", templateId).is("archived_at", null).select("*").maybeSingle());
  if (error) throw new ActionTemplateServiceError(error.code === "23514" ? 409 : 503);
  if (!data) throw new ActionTemplateServiceError(404);
  return mapTemplate(data);
}

export async function duplicateActionTemplate(actor: string, organizationId: string, templateId: string, name: string) {
  const template = await loadTemplate(actor, organizationId, templateId);
  return createTemplate(actor, organizationId, name, template.configuration);
}

export async function readActionTemplatePrefill(actor: string, organizationId: string, templateId: string) {
  const template = await loadTemplate(actor, organizationId, templateId);
  return structuredClone(template.configuration);
}

export async function archiveActionTemplate(actor: string, organizationId: string, templateId: string) {
  const existing = await loadTemplate(actor, organizationId, templateId, true);
  if (existing.archived_at) return existing;
  const archivedAt = new Date().toISOString();
  const result = await executeTemplateQuery(getSupabaseServerClient(true).from("action_templates").update({
    archived_at: archivedAt,
    updated_at: archivedAt,
    updated_by_clerk_id: actor,
  }).eq("organization_id", organizationId).eq("id", templateId).is("archived_at", null).select("*").maybeSingle());
  const { data, error } = result;
  if (error) throw new ActionTemplateServiceError(503);
  if (data) return mapTemplate(data);
  const current = await loadTemplate(actor, organizationId, templateId, true);
  if (current.archived_at) return current;
  throw new ActionTemplateServiceError(404);
}
