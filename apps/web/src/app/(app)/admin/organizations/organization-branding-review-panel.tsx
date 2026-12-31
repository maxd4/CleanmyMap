"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
type Application = {
  brandingId: string;
  organizationName: string;
  version: number;
  status: string;
  websiteHttps: string | null;
  logoPreviewDataUrl: string | null;
};
export function OrganizationBrandingReviewPanel({ locale }: { locale: "fr" | "en" }) {
  const en = locale === "en";
  const [rows, setRows] = useState<Application[]>([]);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  async function refresh() {
    const response = await fetch("/api/admin/organizations/branding", { cache: "no-store" });
    if (!response.ok) throw new Error("Queue unavailable");
    const body = await response.json() as { applications: Application[] };
    setRows(body.applications);
  }
  useEffect(() => {
    let active = true;
    void fetch("/api/admin/organizations/branding", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("Queue unavailable");
      return await response.json() as { applications: Application[] };
    }).then((body) => { if (active) setRows(body.applications); })
      .catch(() => { if (active) setError(en ? "Queue unavailable." : "File de validation indisponible."); });
    return () => { active = false; };
  }, [en]);
  async function decide(brandingId: string, action: "validate" | "revoke") {
    try {
      const response = await fetch("/api/admin/organizations/branding", { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "validate" ? { action, brandingId } : { action, brandingId, reason }) });
      if (!response.ok) throw new Error("Review request failed");
      await refresh();
    } catch { setError(en ? "Decision failed." : "Décision impossible."); }
  }
  return <section className="cmm-card space-y-3 p-4">
    <h2 className="text-xl font-bold">{en ? "Organization branding" : "Branding des structures"}</h2>
    {rows.length === 0 ? <p>{en ? "No branding submission to review." : "Aucun branding à valider."}</p> : rows.map((row) => (
      <article key={row.brandingId} className="flex flex-wrap items-center gap-3 border-t py-3">
        {row.logoPreviewDataUrl ? <Image unoptimized src={row.logoPreviewDataUrl}
          alt={en ? `${row.organizationName} logo preview` : `Aperçu du logo de ${row.organizationName}`}
          width={96} height={72} className="max-h-18 max-w-24 object-contain" /> : <p>{en ? "Logo missing" : "Logo manquant"}</p>}
        <div className="min-w-40 flex-1">
          <h3 className="font-semibold">{row.organizationName} · v{row.version}</h3>
          {row.websiteHttps ? <a href={row.websiteHttps} target="_blank" rel="noreferrer">{row.websiteHttps}</a> : null}
        </div>
        {row.status === "draft" ? <button type="button" onClick={() => void decide(row.brandingId, "validate")}>{en ? "Approve" : "Valider"}</button> : null}
        {row.status === "active" ? <div className="flex items-end gap-2">
          <label>{en ? "Reason" : "Motif"}
            <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} required />
          </label>
          <button type="button" disabled={reason.trim().length < 3} onClick={() => void decide(row.brandingId, "revoke")}>{en ? "Revoke" : "Révoquer"}</button>
        </div> : null}
      </article>
    ))}
    {error ? <p role="alert">{error}</p> : null}
  </section>;
}
