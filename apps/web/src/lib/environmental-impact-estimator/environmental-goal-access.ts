import { z } from "zod";

export const goalScope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("personal") }).strict(),
  z.object({ kind: z.literal("organization"), id: z.string().uuid() }).strict(),
]);
export type GoalScope = z.infer<typeof goalScope>;
export class GoalError extends Error {
  constructor(public readonly status: number) { super("Environmental goal unavailable"); }
}
export function goalDatabaseFailure(error: { code?: string; message?: string }) {
  if (error.code === "42501") return new GoalError(403);
  if (error.code === "22023") return new GoalError(400);
  if (error.code === "PT409" || (error.code === "23505" &&
    ["request_reused", "plan_already_adopted"].includes(error.message ?? ""))) return new GoalError(409);
  return new GoalError(503);
}
