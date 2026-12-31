import { NextResponse } from "next/server";

export function fundingDisabledResponse() {
  return NextResponse.json(
    { error: "Le financement en ligne est désactivé sur ce site." },
    { status: 410, headers: { "Cache-Control": "private, no-store" } },
  );
}
