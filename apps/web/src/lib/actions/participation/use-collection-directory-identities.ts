"use client";
import { useEffect, useState } from "react";
import { collectionOrganizerIds } from "./collection-structures";
import type { ActionOrganizationalRelations } from "../preparation-contract";

export function useCollectionDirectoryIdentities(primary: string | null | undefined, relations: ActionOrganizationalRelations | null | undefined) {
  const key = JSON.stringify(collectionOrganizerIds(primary, relations));
  const [result, setResult] = useState<{ key: string; identities: Record<string, string>; failed: boolean } | null>(null);
  useEffect(() => {
    const ids: string[] = JSON.parse(key);
    if (!ids.length) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    ids.forEach((id) => params.append("organizerId", id));
    void fetch(`/api/partners/collection-identities?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Directory unavailable");
        const body: unknown = await response.json();
        if (!body || typeof body !== "object" || !("identities" in body) ||
          !body.identities || typeof body.identities !== "object" || Array.isArray(body.identities)) throw new Error("Invalid directory");
        const identities = Object.fromEntries(Object.entries(body.identities).filter(
          (entry): entry is [string, string] => ids.includes(entry[0]) && typeof entry[1] === "string" && entry[1].length > 0,
        ));
        if (!controller.signal.aborted) setResult({ key, identities, failed: false });
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ key, identities: {}, failed: true });
      });
    return () => controller.abort();
  }, [key]);
  const empty = key === "[]";
  const current = result?.key === key ? result : null;
  return { identities: current?.identities ?? {}, ready: empty || Boolean(current && !current.failed), failed: Boolean(current?.failed) };
}
