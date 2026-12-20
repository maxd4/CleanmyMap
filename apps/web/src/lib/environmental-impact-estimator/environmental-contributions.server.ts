import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { contributionInput, contributionRow, contributionSnapshot } from "./environmental-contribution-contract";
import { goalScope, goalDatabaseFailure, type GoalScope } from "./environmental-goal-access";

const id = z.string().uuid();
const version = z.number().int().positive();
const reason = z.string().trim().min(1).max(500);
export const contributionCommand = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), scope: goalScope, requestId: id, snapshot: contributionInput,
    sourceReference: z.string().trim().min(1).max(200).optional(), reason }).strict(),
  z.object({ operation: z.literal("revise"), scope: goalScope, requestId: id, id, expected: version, snapshot: contributionInput, reason }).strict(),
  z.object({ operation: z.literal("cancel"), scope: goalScope, requestId: id, id, expected: version, reason }).strict(),
  z.object({ operation: z.literal("assign"), scope: goalScope, requestId: id, id, expected: version, goalId: id, goalVersion: version, reason }).strict(),
  z.object({ operation: z.literal("unassign"), scope: goalScope, requestId: id, id, expected: version, reason }).strict(),
  z.object({ operation: z.literal("transfer"), scope: goalScope, requestId: id, id, expected: version, destination: goalScope, reason }).strict(),
]);
function scopeKey(scope: GoalScope, actor: string) { return scope.kind === "personal" ? actor : scope.id; }
export async function readEnvironmentalContributions(scope: GoalScope, actor: string) {
  const { data, error } = await getSupabaseServerClient(true).rpc("read_environmental_contributions", {
    k: scope.kind, owner_id: scopeKey(scope, actor), actor,
  });
  if (error) throw goalDatabaseFailure(error);
  return z.array(contributionRow).max(1000).parse(data);
}
export async function readContributionHistory(scope: GoalScope, actor: string, contributionId: string) {
  const { data, error } = await getSupabaseServerClient(true).rpc("read_environmental_contribution_history", {
    k: scope.kind, owner_id: scopeKey(scope, actor), actor, p_id: contributionId,
  });
  if (error) throw goalDatabaseFailure(error);
  return z.array(z.object({ version, at: z.string(), goalId: id.nullable(), goalVersion: version.nullable(),
    value: z.object({ status: z.string() }).passthrough() })).max(1000).parse(data);
}
export async function writeEnvironmentalContribution(actor: string, input: z.infer<typeof contributionCommand>) {
  const { scope, requestId, ...rest } = input;
  const command: Record<string, unknown> = { ...rest };
  if ("snapshot" in input) command.snapshot = contributionSnapshot(input.snapshot);
  if ("sourceReference" in input && input.sourceReference) {
    command.sourceKey = createHash("sha256").update(input.sourceReference.normalize("NFKC").trim().toLowerCase()).digest("hex");
    delete command.sourceReference;
  }
  if (input.operation === "transfer") {
    command.destinationKind = input.destination.kind;
    command.destinationKey = scopeKey(input.destination, actor);
    delete command.destination;
  }
  const { data, error } = await getSupabaseServerClient(true).rpc("write_environmental_contribution", {
    k: scope.kind, owner_id: scopeKey(scope, actor), actor, request_id: requestId, command,
  });
  if (error) throw goalDatabaseFailure(error);
  return id.parse(data);
}
