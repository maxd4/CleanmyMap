"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Organization = { id: string; name: string; canManage?: boolean };
type Share = { declaration_id: string; organization_id: string };
type Footprint = { status: string; carbonKg: number | null; waterLiters: number | null; periodStart: string | null; periodEnd: string | null };

/** Organization snapshots are fetched only after an explicit selection and reauthorized on every read. */
export function PersonalAiOrganizationHistory({ isFrench }: { isFrench: boolean }) {
  const t = (fr: string, en: string) => isFrench ? fr : en;
  const [open, setOpen] = useState(false);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selected, setSelected] = useState("");
  const [shares, setShares] = useState<Share[]>([]);
  const [revoking, setRevoking] = useState("");
  const [moving, setMoving] = useState("");
  const [destination, setDestination] = useState("");
  const [reason, setReason] = useState("");
  const [footprint, setFootprint] = useState<Footprint | null>(null);
  const [error, setError] = useState("");
  const [generation, setGeneration] = useState(0);
  const [suspended, setSuspended] = useState(false);
  const epoch = useRef(0);
  const invalidate = useCallback(() => {
    epoch.current += 1;
    setFootprint(null);
    setOrganizations([]);
    setShares([]);
    setError("");
    setGeneration(epoch.current);
  }, []);
  useEffect(() => {
    const revalidate = () => { invalidate(); setSuspended(false); };
    const visibility = () => {
      invalidate();
      setSuspended(document.visibilityState === "hidden");
    };
    window.addEventListener("focus", revalidate);
    window.addEventListener("pageshow", revalidate);
    window.addEventListener("personal-ai-declarations-updated", revalidate);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      epoch.current += 1;
      window.removeEventListener("focus", revalidate);
      window.removeEventListener("pageshow", revalidate);
      window.removeEventListener("personal-ai-declarations-updated", revalidate);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [invalidate]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      const org = new URLSearchParams(window.location.search).get("aiOrganization");
      if (active && org && /^[0-9a-f-]{36}$/i.test(org)) { setSelected(org); setOpen(true); }
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!open || suspended || revoking) return;
    let active = true;
    const requestEpoch = epoch.current;
    void fetch("/api/personal-ai/scoped", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { organizations: Organization[] };
      if (active && requestEpoch === epoch.current) setOrganizations(data.organizations);
    }).catch(() => { if (active && requestEpoch === epoch.current) setError(isFrench ? "Organisations indisponibles." : "Organizations unavailable."); });
    return () => { active = false; };
  }, [open, isFrench, generation, suspended, revoking]);
  useEffect(() => {
    if (!open || !selected || suspended || revoking) return;
    let active = true;
    const requestEpoch = epoch.current;
    void fetch("/api/personal-ai/scoped?organization=" + encodeURIComponent(selected), { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { footprint: Footprint };
      if (active && requestEpoch === epoch.current) setFootprint(data.footprint);
    }).catch(() => { if (active && requestEpoch === epoch.current) setError(isFrench ? "Accès au bilan indisponible." : "Report access unavailable."); });
    return () => { active = false; };
  }, [open, selected, isFrench, generation, suspended, revoking]);
  useEffect(() => {
    if (!open || suspended || revoking) return;
    let active = true;
    const requestEpoch = epoch.current;
    void fetch("/api/personal-ai/scoped?mine=1", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { shares: Share[] };
      if (active && requestEpoch === epoch.current) setShares(data.shares);
    }).catch(() => { if (active && requestEpoch === epoch.current) setError(isFrench ? "Partages indisponibles." : "Shares unavailable."); });
    return () => { active = false; };
  }, [open, isFrench, generation, suspended, revoking]);

  async function revoke(share: Share) {
    const key = share.declaration_id + share.organization_id;
    if (revoking) return;
    invalidate(); setRevoking(key);
    try {
      const response = await fetch("/api/personal-ai/scoped", { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ declarationId: share.declaration_id, organizationId: share.organization_id }) });
      const data = await response.json() as { revoked: boolean };
      if (!response.ok || !data.revoked) throw new Error();
      setSelected("");
      window.dispatchEvent(new Event("personal-ai-declarations-updated"));
      setFootprint(null);
    } catch { setError(t("Révocation indisponible.", "Revocation unavailable.")); }
    finally { setRevoking(""); }
  }

  async function move(share: Share) {
    if (revoking || !destination || !reason.trim()) return;
    invalidate(); setRevoking(share.declaration_id);
    try {
      const organizationId = destination === "personal" ? null : destination;
      const response = await fetch("/api/personal-ai/scoped", { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ declarationId: share.declaration_id, expectedOrganizationId: share.organization_id, organizationId, reason }) });
      if (!response.ok) throw new Error();
      setSelected("");
      setMoving(""); setDestination(""); setReason(""); setFootprint(null);
      window.dispatchEvent(new Event("personal-ai-declarations-updated"));
    } catch { setError(t("Réaffectation refusée ou indisponible.", "Reassignment refused or unavailable.")); }
    finally { setRevoking(""); }
  }

  const format = (value: number | null) => value === null ? "NA" : new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US", { maximumSignificantDigits: 5 }).format(value);
  return <details className="mt-4 rounded-lg border p-3" open={open} onToggle={event => {
    if (event.currentTarget.open !== open) { invalidate(); setOpen(event.currentTarget.open); }
  }}>
    <summary className="cursor-pointer font-semibold">{t("Bilans d’entreprise autorisés", "Authorized company reports")}</summary>
    {open && <div className="mt-3 space-y-3">
      <label>{t("Entreprise", "Company")} <select value={selected} onChange={event => { invalidate(); setSelected(event.target.value); }} className="rounded border p-2 dark:bg-slate-800">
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
            <button type="button" className="underline" onClick={() => { setMoving(key); setDestination(""); setReason(""); }}>{t("Réaffecter", "Reassign")}</button>
            {moving === key && <form className="grid gap-2" onSubmit={event => { event.preventDefault(); void move(share); }}>
              <label>{t("Bénéficiaire", "Beneficiary")} <select required value={destination} onChange={event => setDestination(event.target.value)}>
                <option value="">{t("Choisir", "Choose")}</option><option value="personal">{t("Personnel", "Personal")}</option>
                {organizations.filter(org => org.id !== share.organization_id).map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
              </select></label>
              <label>{t("Motif", "Reason")} <input required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} /></label>
              <button disabled={Boolean(revoking)}>{t("Confirmer la réaffectation", "Confirm reassignment")}</button>
              <button type="button" onClick={() => setMoving("")}>{t("Annuler", "Cancel")}</button>
            </form>}
          </li>;
        })}</ul></div>}
      {footprint && <div className="rounded border p-2">
        <p>{t("Empreinte agrégée", "Aggregate footprint")} · {format(footprint.carbonKg)} kg CO₂e · {format(footprint.waterLiters)} L</p>
        <p>{footprint.periodStart ?? "NA"} – {footprint.periodEnd ?? "NA"}</p>
        {footprint.status !== "DERIVED" && <p>{t("Agrégat indisponible ou confidentialité insuffisante.", "Aggregate unavailable or privacy threshold unmet.")}</p>}
      </div>}
    </div>}
  </details>;
}
