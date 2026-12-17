"use client";

import { useEffect, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";

type Application = {
  entryId: string;
  organizationName: string;
  legalIdentity: string | null;
  organizationType: "entreprise" | "commerce" | "association";
  applicantEmail: string | null;
  applicantAccountAvailable: boolean;
};
type Claim = { claimId: string; entryId: string; name: string; type: string; legalIdentity: string | null; email: string | null; accountAvailable: boolean };

function DirectoryClaimReview({ locale }: { locale: "fr" | "en" }) {
  const fr = locale === "fr";
  const [claims, setClaims] = useState<Claim[]>([]);
  const [selected, setSelected] = useState("");
  const [verified, setVerified] = useState(false);
  const [founder, setFounder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/organizations/bootstrap?view=claims", { cache: "no-store", signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => setClaims(Array.isArray(data?.claims) ? data.claims : [])).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  const claim = claims.find(row => row.claimId === selected);
  async function review(approve: boolean) {
    if (!claim || (approve && (!verified || !claim.accountAvailable || !claim.legalIdentity))) return;
    setBusy(true); setError(false);
    try {
      const r = await fetch("/api/admin/organizations/bootstrap", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimId: claim.claimId, approve, mandateVerified: verified,
          organizerRef: approve ? claim.legalIdentity : null, founderVerified: founder, requestId: crypto.randomUUID() }) });
      if (!r.ok) throw Error();
      setClaims(rows => rows.filter(row => row.claimId !== claim.claimId)); setSelected(""); setVerified(false); setFounder(false);
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <section className="space-y-2"><h3>{fr ? "Revendications de fiches" : "Directory claims"}</h3>
    {error && <p role="alert">{fr ? "Demandes indisponibles ou refusées." : "Requests unavailable or refused."}</p>}
    {claims.length > 0 && <label>{fr ? "Demande" : "Request"} <select value={selected} onChange={e => { setSelected(e.target.value); setVerified(false); setFounder(false); }}>
      <option value="">—</option>{claims.map(row => <option key={row.claimId} value={row.claimId}>{row.name} · {row.email ?? "NA"}</option>)}
    </select></label>}
    {claim && <div><p>{claim.type} · {claim.legalIdentity ?? "NA"} · {claim.email ?? "NA"}</p>
      <label><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)} /> {fr ? "Mandat et identité vérifiés" : "Mandate and identity verified"}</label>
      {claim.name.trim().toLowerCase() === "cleanmymap" && <label><input type="checkbox" checked={founder} onChange={e => setFounder(e.target.checked)} />
        {fr ? "Fondateur vérifié et publication du scénario 2027 autorisée" : "Founder verified and 2027 scenario publication authorized"}</label>}
      <button disabled={busy || !verified || !claim.accountAvailable || !claim.legalIdentity} onClick={() => void review(true)}>{fr ? "Approuver" : "Approve"}</button>
      <button disabled={busy} onClick={() => void review(false)}>{fr ? "Refuser" : "Reject"}</button>
    </div>}
  </section>;
}

export function OrganizationBootstrapReviewPanel({ locale = "fr" }: { locale?: "fr" | "en" }) {
  const isEn = locale === "en";
  const [applications, setApplications] = useState<Application[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [organizerRef, setOrganizerRef] = useState("");
  const [mandateVerified, setMandateVerified] = useState(false);
  const [founderVerified, setFounderVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const copy = isEn
    ? { title: "Accepted applications", loading: "Loading…", empty: "No accepted application awaits organization activation.", partial: "Only the first 100 applications are shown.", unavailable: "Applications are temporarily unavailable.", verify: "I reviewed the mandate and confirmed the applicant account.", organizer: "Organizer reference", activate: "Verify and activate", success: "Organization activated. Its applicant can now access the workspace.", partialRecovery: "Organization activated, but the 2027 environmental report remains uninitialized. The request stays in the queue for recovery.", refused: "Verification or activation was refused. Reload and review the sources.", identity: "Declared legal identity", applicant: "Applicant account", missing: "Account unavailable", none: "Not declared", type: "Type", choose: "Select an application", heading: "Mandate review" }
    : { title: "Demandes acceptées", loading: "Chargement…", empty: "Aucune demande acceptée n’attend l’activation d’une organisation.", partial: "Les 100 premières demandes sont affichées.", unavailable: "Demandes temporairement indisponibles.", verify: "J’ai vérifié le mandat et le compte déposant.", organizer: "Référence d’organisateur", activate: "Vérifier et activer", success: "Organisation activée. Le déposant peut accéder à l’espace.", partialRecovery: "Organisation activée, mais le bilan environnemental 2027 reste non initialisé. La demande reste dans la file pour reprise.", refused: "Vérification ou activation refusée. Actualisez et contrôlez les sources.", identity: "Identité légale déclarée", applicant: "Compte déposant", missing: "Compte indisponible", none: "Non renseignée", type: "Type", choose: "Sélectionner une demande", heading: "Vérification du mandat" };

  async function fetchApplications(signal?: AbortSignal): Promise<{ applications: Application[]; hasMore: boolean }> {
    const response = await fetch("/api/admin/organizations/bootstrap", { cache: "no-store", signal });
    if (!response.ok) throw new Error(copy.unavailable);
    const data = await response.json() as { applications?: Application[]; hasMore?: boolean };
    return {
      applications: Array.isArray(data.applications) ? data.applications : [],
      hasMore: Boolean(data.hasMore),
    };
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/admin/organizations/bootstrap", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(copy.unavailable);
        return response.json() as Promise<{ applications?: Application[]; hasMore?: boolean }>;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setApplications(Array.isArray(data.applications) ? data.applications : []);
        if (data.hasMore) setMessage(copy.partial);
        setError("");
      })
      .catch(() => { if (!controller.signal.aborted) setError(copy.unavailable); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [copy.unavailable, copy.partial]);

  const selected = applications.find((application) => application.entryId === selectedId) ?? null;

  async function activate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !mandateVerified || !selected.applicantAccountAvailable || !organizerRef.trim()) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/organizations/bootstrap", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: selected.entryId, organizerRef: organizerRef.trim(), mandateVerified: true, cleanMyMapFounderVerified: founderVerified, requestId: crypto.randomUUID() }),
      });
      if (!response.ok) throw new Error(copy.refused);
      const payload = await response.json().catch(() => ({})) as {
        pendingReportRecovery?: boolean;
      };
      const refreshed = await fetchApplications();
      setApplications(refreshed.applications);
      const stillInQueue = refreshed.applications.some((application) => application.entryId === selected.entryId);
      setMandateVerified(false);
      setFounderVerified(false);
      if (payload.pendingReportRecovery || stillInQueue) {
        setSelectedId(stillInQueue ? selected.entryId : "");
        setMessage(copy.partialRecovery);
      } else {
        setSelectedId("");
        setOrganizerRef("");
        setMessage(copy.success);
      }
    } catch {
      setError(copy.refused);
    } finally {
      setBusy(false);
    }
  }

  return <CmmCard className="space-y-4">
    <DirectoryClaimReview locale={locale} />
    <h2 className="text-lg font-bold">{copy.heading}</h2>
    {loading ? <p role="status">{copy.loading}</p> : null}
    {!loading && !applications.length && !error ? <p>{copy.empty}</p> : null}
    {applications.length ? <label className="block space-y-1">
      <span>{copy.title}</span>
      <select className="w-full" value={selectedId} disabled={busy} onChange={(event) => {
        const nextId = event.target.value;
        setSelectedId(nextId);
        setOrganizerRef(applications.find((application) => application.entryId === nextId)?.legalIdentity ?? "");
        setMandateVerified(false);
        setFounderVerified(false);
        setError("");
      }}>
        <option value="">{copy.choose}</option>
        {applications.map((application) => <option key={application.entryId} value={application.entryId}>
          {application.organizationName} · {application.organizationType}
        </option>)}
      </select>
    </label> : null}
    {selected ? <form className="space-y-3" onSubmit={(event) => void activate(event)}>
      <dl className="grid gap-2 sm:grid-cols-2">
        <div><dt className="font-semibold">{copy.identity}</dt><dd>{selected.legalIdentity || copy.none}</dd></div>
        <div><dt className="font-semibold">{copy.applicant}</dt><dd>{selected.applicantEmail ?? (selected.applicantAccountAvailable ? copy.none : copy.missing)}</dd></div>
        <div><dt className="font-semibold">{copy.type}</dt><dd>{selected.organizationType}</dd></div>
      </dl>
      <label className="block space-y-1">
        <span>{copy.organizer}</span>
        <input className="w-full" value={organizerRef} maxLength={255} required disabled={busy || !selected.applicantAccountAvailable} onChange={(event) => setOrganizerRef(event.target.value)} />
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={mandateVerified} disabled={busy || !selected.applicantAccountAvailable} onChange={(event) => setMandateVerified(event.target.checked)} />
        <span>{copy.verify}</span>
      </label>
      {selected.organizationName.trim().toLowerCase() === "cleanmymap" && <label className="flex items-start gap-2">
        <input type="checkbox" checked={founderVerified} disabled={busy || !selected.applicantAccountAvailable}
          onChange={event => setFounderVerified(event.target.checked)} />
        <span>{isEn ? "I verified that the applicant is the CleanMyMap founder and authorize publication of the 2027 scenario." : "J’ai vérifié que le déposant est le fondateur de CleanMyMap et j’autorise la publication du scénario 2027."}</span>
      </label>}
      <CmmButton type="submit" disabled={busy || !selected.applicantAccountAvailable || !mandateVerified || !organizerRef.trim()}>
        {busy ? copy.loading : copy.activate}
      </CmmButton>
    </form> : null}
    {error ? <p role="alert">{error}</p> : null}
    {message ? <p role="status">{message}</p> : null}
  </CmmCard>;
}
