"use client";

import { useEffect, useState } from "react";
import { GoalAdoption } from "./environmental-goal-workspace";

type Organization = { id: string; name: string; canManage?: boolean };
type Share = { declaration_id: string; organization_id: string };
type Row = { declaration_id: string; snapshot: { physicalTotals: {
  facilityEnergyKwh: number | null; operationalKgCo2e: number | null; totalWaterLiters: number | null;
} } };

/** Organization snapshots are fetched only after an explicit selection and reauthorized on every read. */
export function PersonalAiOrganizationHistory({ isFrench }: { isFrench: boolean }) {
  const t = (fr: string, en: string) => isFrench ? fr : en;
  const [open, setOpen] = useState(false);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selected, setSelected] = useState("");
  const [shares, setShares] = useState<Share[]>([]);
  const [revoking, setRevoking] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      const org = new URLSearchParams(window.location.search).get("aiOrganization");
      if (active && org && /^[0-9a-f-]{36}$/i.test(org)) { setSelected(org); setOpen(true); }
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetch("/api/personal-ai/scoped", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { organizations: Organization[] };
      if (active) setOrganizations(data.organizations);
    }).catch(() => { if (active) setError(isFrench ? "Organisations indisponibles." : "Organizations unavailable."); });
    return () => { active = false; };
  }, [open, isFrench]);
  useEffect(() => {
    if (!open || !selected) return;
    let active = true;
    void fetch("/api/personal-ai/scoped?organization=" + encodeURIComponent(selected), { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { items: Row[] };
      if (active) setRows(data.items);
    }).catch(() => { if (active) setError(isFrench ? "Accès au bilan indisponible." : "Report access unavailable."); });
    return () => { active = false; };
  }, [open, selected, isFrench]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetch("/api/personal-ai/scoped?mine=1", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { shares: Share[] };
      if (active) setShares(data.shares);
    }).catch(() => { if (active) setError(isFrench ? "Partages indisponibles." : "Shares unavailable."); });
    return () => { active = false; };
  }, [open, isFrench]);

  async function revoke(share: Share) {
    const key = share.declaration_id + share.organization_id;
    if (revoking) return;
    setRevoking(key); setError("");
    try {
      const response = await fetch("/api/personal-ai/scoped", { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ declarationId: share.declaration_id, organizationId: share.organization_id }) });
      const data = await response.json() as { revoked: boolean };
      if (!response.ok || !data.revoked) throw new Error();
      setShares(current => current.filter(item => item !== share));
      window.dispatchEvent(new Event("personal-ai-declarations-updated"));
      setRows(current => current?.filter(row => row.declaration_id !== share.declaration_id) ?? null);
    } catch { setError(t("Révocation indisponible.", "Revocation unavailable.")); }
    finally { setRevoking(""); }
  }

  const format = (value: number | null) => value === null ? "NA" : new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US", { maximumSignificantDigits: 5 }).format(value);
  return <details className="mt-4 rounded-lg border p-3" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{t("Bilans d’entreprise autorisés", "Authorized company reports")}</summary>
    {open && <div className="mt-3 space-y-3">
      <label>{t("Entreprise", "Company")} <select value={selected} onChange={event => { setRows(null); setError(""); setSelected(event.target.value); }} className="rounded border p-2 dark:bg-slate-800">
        <option value="">{t("Choisir", "Choose")}</option>{organizations.filter(org => org.canManage).map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
      </select></label>
      {error && <p role="alert">{error}</p>}
      {shares.length > 0 && <div className="space-y-2"><h3 className="font-semibold">{t("Mes partages", "My shares")}</h3>
        <p className="text-sm">{t("Retirer le dernier partage conserve le bilan dans votre espace privé.", "Removing the last share keeps the report in your private space.")}</p>
        <ul>{shares.map(share => {
          const key = share.declaration_id + share.organization_id;
          return <li key={key} className="flex flex-wrap items-center gap-2 text-sm">
            <span>{organizations.find(org => org.id === share.organization_id)?.name ?? share.organization_id.slice(0, 8)} · {share.declaration_id.slice(0, 8)}</span>
            <button type="button" className="underline" disabled={Boolean(revoking)} onClick={() => void revoke(share)}>{t("Retirer le partage", "Revoke share")}</button>
          </li>;
        })}</ul></div>}
      {rows && <ul className="space-y-2">{rows.length === 0 && <li>{t("Aucun bilan partagé.", "No shared reports.")}</li>}
        {rows.map(row => <li key={row.declaration_id} id={"organization-ai-" + row.declaration_id} className="rounded border p-2">
          {format(row.snapshot.physicalTotals.facilityEnergyKwh)} kWh · {format(row.snapshot.physicalTotals.operationalKgCo2e)} kg CO₂e · {format(row.snapshot.physicalTotals.totalWaterLiters)} L
          {selected && <GoalAdoption scope={{ kind: "organization", id: selected }} locale={isFrench ? "fr" : "en"}
            source={{ kind: "declaration", id: row.declaration_id, version: null }} />}
        </li>)}</ul>}
    </div>}
  </details>;
}
