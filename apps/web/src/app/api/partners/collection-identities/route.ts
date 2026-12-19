import { NextResponse } from "next/server";
import { z } from "zod";
import { withServerRateLimit } from "@/lib/rate-limit/server";
import { resolveCollectionDirectoryIdentities } from "@/lib/actions/participation/collection-directory.server";

// Justification force-dynamic: accepted directory links can change between requests.
export const dynamic = "force-dynamic";
const idsSchema = z.array(z.string().trim().min(1).max(255)).max(21);

// Cache/no-store justification: directory publication state must be read freshly for each allocation.
const directoryHeaders = { "Cache-Control": "no-store" };
async function resolveIdentities(request: Request) {
  const ids = idsSchema.safeParse(new URL(request.url).searchParams.getAll("organizerId"));
  if (!ids.success) return NextResponse.json({ error: "invalid_organizers" }, { status: 400 });
  try {
    const identities = await resolveCollectionDirectoryIdentities([...new Set(ids.data)]);
    return NextResponse.json({ identities }, { headers: directoryHeaders });
  } catch {
    return NextResponse.json({ error: "directory_unavailable" }, { status: 503, headers: directoryHeaders });
  }
}

export async function GET(request: Request) {
  return withServerRateLimit(request, { limit: 60, window: 60 }, () => resolveIdentities(request));
}
