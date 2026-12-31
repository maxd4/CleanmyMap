import { NextResponse } from "next/server";

export const runtime = "nodejs";

/** Old one-step clients cannot create a durable request without a session-bound challenge. */
export async function POST() {
  return NextResponse.json({
    error: "Ce parcours a été remplacé par la confirmation à plusieurs étapes.",
    confirmationRequired: true,
// Justification: keep this private response out of shared cache.
  }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
