import type {
  ActionModerationPayload,
  AppendModerationAuditOnce,
  ModerationSupabaseClient,
} from "./route.shared";

export async function moderateActionCollaboration(params: {
  supabase: ModerationSupabaseClient;
  payload: ActionModerationPayload;
  operationId: string;
  actorUserId: string;
  reason: string | null;
  appendAuditOnce: AppendModerationAuditOnce;
}): Promise<Response> {
  const { supabase, payload, operationId, actorUserId, reason, appendAuditOnce } = params;
  const collaborationOperation = payload.collaborationOperation;
  if (!collaborationOperation) return Response.json({ error: "Opération de collaboration manquante." }, { status: 400 });
  const operationIdUuid = crypto.randomUUID();
  const auditOperation = collaborationOperation === "confirm"
    ? "confirm_cleanmymap_collaboration"
    : "revoke_cleanmymap_collaboration";
  const result = await supabase.rpc("moderate_action_cleanmymap_collaboration", {
    p_action_id: payload.id,
    p_operation_id: operationIdUuid,
    p_actor_clerk_id: actorUserId,
    p_operation: collaborationOperation,
    p_reason: reason ?? "",
  });
  if (result.error) {
    const notFound = result.error.code === "P0002";
    await appendAuditOnce({
      operationId,
      at: new Date().toISOString(),
      actorUserId,
      operationType: "moderation",
      outcome: "error",
      targetId: payload.id,
      details: { operation: auditOperation, code: notFound ? "not_found" : "collaboration_moderation_failed", reason: reason ?? "" },
    });
    return Response.json({ error: notFound ? "Action introuvable." : "Opération de collaboration refusée.", code: notFound ? "not_found" : "collaboration_moderation_failed", operationId }, { status: notFound ? 404 : 409 });
  }
  await appendAuditOnce({
    operationId,
    at: new Date().toISOString(),
    actorUserId,
    operationType: "moderation",
    outcome: "success",
    targetId: payload.id,
    details: { operation: auditOperation, reason: reason ?? "", operationIdUuid },
  });
  return Response.json({ status: "moderated", entityType: "action", id: payload.id, collaborationOperation });
}
