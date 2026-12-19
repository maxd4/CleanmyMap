import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { collectionDirectoryIdentities } from "./collection-structures";

/** The accepted directory bridge is authoritative; names never establish identity. */
export async function resolveCollectionDirectoryIdentities(ids: string[]) {
  if (!ids.length) return {};
  const { data, error, count } = await getSupabaseServerClient(true)
    .from("partner_annuaire_entries")
    .select("id,public_data", { count: "exact" })
    .eq("publication_status", "accepted")
    .in("public_data->>organizerDirectoryId", ids)
    .order("id", { ascending: true })
    .limit(1000);
  if (error || count === null || count > 1000 || !data || count !== data.length) throw new Error("Collection directory unavailable");
  return collectionDirectoryIdentities(data.flatMap((row) => {
    const publicData: unknown = row.public_data;
    if (typeof row.id !== "string" || !publicData || typeof publicData !== "object" || Array.isArray(publicData)) return [];
    return [{ id: row.id, organizerDirectoryId: (publicData as Record<string, unknown>).organizerDirectoryId }];
  }));
}
