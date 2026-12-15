"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { z } from "zod";

const engagementList = z.object({ engagements: z.array(z.object({
  id: z.string().uuid(), organizationName: z.string().nullable(), active: z.boolean(), open: z.boolean(), public: z.boolean(),
})) });

/** Private recipient view, never mounted in the public directory. */
export function MyEnvironmentalEngagements({ locale }: { locale: "fr" | "en" }) {
  const { isLoaded, userId } = useAuth();
  return isLoaded && userId ? <MyEngagementList key={userId} locale={locale} /> : null;
}

function MyEngagementList({ locale }: { locale: "fr" | "en" }) {
  const [rows, setRows] = useState<z.infer<typeof engagementList>["engagements"]>([]);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/organizations/environmental-reports?view=engagements", { cache: "no-store", signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { if (!controller.signal.aborted) { setRows(engagementList.parse(data).engagements); setError(false); } })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [revision]);
  async function change(id: string, active: boolean) {
    if (pending) return;
    setPending(id);
    try {
      const response = await fetch("/api/organizations/environmental-reports", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "engagement", reportId: id, active }) });
      if (!response.ok) throw Error();
      setRows([]);
      setRevision(v => v + 1);
    } catch { setRows([]); setError(true); }
    finally { setPending(null); }
  }
  return <section className="space-y-3">
    <h2 className="font-bold">{locale === "fr" ? "Mes engagements environnementaux" : "My environmental commitments"}</h2>
    {error && <div role="alert"><p>{locale === "fr" ? "Engagements indisponibles." : "Commitments unavailable."}</p>
      <button onClick={() => { setError(false); setRevision(v => v + 1); }}>
        {locale === "fr" ? "Réessayer" : "Retry"}</button></div>}
    {rows.map(row => <div key={row.id} className="rounded border p-3">
      <h3>{row.organizationName ?? (locale === "fr" ? "Organisation" : "Organization")}</h3>
      <p className="text-sm">{locale === "fr" ? "Référence du bilan" : "Report reference"} · {row.id}</p>
      {(row.active || row.open) && <button disabled={pending !== null} onClick={() => void change(row.id, !row.active)}>
        {row.active ? (locale === "fr" ? "Quitter cet engagement" : "Leave this commitment")
          : (locale === "fr" ? "Rejoindre cet engagement" : "Join this commitment")}</button>}
    </div>)}
  </section>;
}
