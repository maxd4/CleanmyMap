import { NextResponse } from "next/server";
import { z } from "zod";
import { withServerRateLimit } from "@/lib/rate-limit/server";
import { resolveCollectionDirectoryIdentities } from "@/lib/actions/participation/collection-directory.server";

export const dynamic = "force-dynamic";
const idsSchema = z.array(z.string().trim().min(1).max(255)).max(21);

async function resolveIdentities(request: Request) {
  const ids = idsSchema.safeParse(new URL(request.url).searchParams.getAll("organizerId"));
  if (!ids.success) return NextResponse.json({ error: "invalid_organizers" }, { status: 400 });
  try {
    const identities = await resolveCollectionDirectoryIdentities([...new Set(ids.data)]);
    return NextResponse.json({ identities }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "directory_unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(request: Request) {
  return withServerRateLimit(request, { limit: 60, window: 60 }, () => resolveIdentities(request));
}
