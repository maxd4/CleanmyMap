import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

const RESERVED_PUBLIC_HANDLES = new Set([
  "admin", "api", "auth", "cleanmymap", "support", "system", "user",
]);

const updateHandleSchema = z.object({
  handle: z.string()
    .min(3, "Trop court (min 3 car.)")
    .max(30, "Trop long (max 30 car.)")
    .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, "Format de pseudonyme invalide")
    .refine((handle) => !RESERVED_PUBLIC_HANDLES.has(handle), "Ce pseudonyme est réservé"),
}).strict();

const handleMutationRowSchema = z.object({
  status: z.enum(["initialized", "unchanged", "updated"]),
  current_handle: z.string(),
  previous_handle: z.string().nullable(),
  previous_handle_expires_at: z.string().nullable(),
  handle_changed_at: z.string().nullable(),
  next_change_at: z.string().nullable(),
});

type HandleMutationRow = z.infer<typeof handleMutationRowSchema>;
type HandleMutationError = { code?: string; message?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMutationError(value: unknown): HandleMutationError | null {
  if (!isRecord(value)) return null;
  return {
    ...(typeof value["code"] === "string" ? { code: value["code"] } : {}),
    ...(typeof value["message"] === "string" ? { message: value["message"] } : {}),
  };
}

function parseMutationRow(value: unknown): HandleMutationRow | null {
  const parsed = z.union([
    handleMutationRowSchema,
    z.array(handleMutationRowSchema).length(1),
  ]).safeParse(value);
  if (!parsed.success) return null;
  return Array.isArray(parsed.data) ? parsed.data[0] ?? null : parsed.data;
}

function mutationErrorResponse(error: { code?: string; message?: string }) {
  const message = error.message ?? "";
  if (error.code === "PTH01" || message.includes("HANDLE_INVALID")) {
    return NextResponse.json({ code: "HANDLE_INVALID", error: "Format de pseudonyme invalide ou pseudonyme réservé." }, { status: 422 });
  }
  if (error.code === "PTH02" || message.includes("HANDLE_UNAVAILABLE")) {
    return NextResponse.json({ code: "HANDLE_UNAVAILABLE", error: "Ce pseudonyme est déjà utilisé ou temporairement réservé." }, { status: 409 });
  }
  if (error.code === "PTH03" || message.includes("HANDLE_CHANGE_TOO_SOON")) {
    return NextResponse.json({ code: "HANDLE_CHANGE_TOO_SOON", error: "Le délai de modification n’est pas écoulé." }, { status: 409 });
  }
  if (error.code === "PTH04" || message.includes("ACCOUNT_ERASURE_FROZEN")) {
    return NextResponse.json({ code: "ACCOUNT_ERASURE_FROZEN", error: "Le compte est en cours de suppression." }, { status: 409 });
  }
  if (error.code === "PTH05" || message.includes("PROFILE_NOT_FOUND")) {
    return NextResponse.json({ code: "PROFILE_NOT_FOUND", error: "Profil introuvable." }, { status: 404 });
  }
  console.error("[ProfileHandle] Handle mutation failed", { code: error.code ?? "unknown" });
  return NextResponse.json({ code: "HANDLE_UPDATE_UNAVAILABLE", error: "La modification du pseudonyme est indisponible." }, { status: 503 });
}

export async function PATCH(request: Request) {
  const { userId } = await auth();
  if (!userId) return unauthorizedJsonResponse();

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ code: "INVALID_JSON", error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = updateHandleSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({
      code: "HANDLE_INVALID",
      error: "Format de pseudonyme invalide ou pseudonyme réservé.",
      fields: parsed.error.flatten().fieldErrors,
    }, { status: 422 });
  }

  try {
    const rpcResponse: unknown = await getSupabaseAdminClient().rpc("change_profile_handle", {
      p_user_id: userId,
      p_handle: parsed.data.handle,
    });
    if (!isRecord(rpcResponse)) {
      return NextResponse.json({ code: "HANDLE_UPDATE_UNAVAILABLE", error: "La modification du pseudonyme est indisponible." }, { status: 503 });
    }
    const responseError = rpcResponse["error"];
    if (responseError !== null && responseError !== undefined) {
      return mutationErrorResponse(parseMutationError(responseError) ?? {});
    }

    const row = parseMutationRow(rpcResponse["data"]);
    if (!row) {
      return NextResponse.json({ code: "HANDLE_UPDATE_UNAVAILABLE", error: "La modification du pseudonyme est indisponible." }, { status: 503 });
    }

    return NextResponse.json({
      status: row.status,
      handle: row.current_handle,
      previousHandle: row.previous_handle,
      previousHandleExpiresAt: row.previous_handle_expires_at,
      handleChangedAt: row.handle_changed_at,
      nextChangeAt: row.next_change_at,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return mutationErrorResponse(parseMutationError(error) ?? {});
  }
}
