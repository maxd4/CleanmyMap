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

function isClaim(value: unknown): value is Claim {
  if (!value || typeof value !== "object") return false;
  const claim = value as Record<string, unknown>;
  return typeof claim.claimId === "string"
    && typeof claim.entryId === "string"
    && typeof claim.name === "string"
    && typeof claim.type === "string"
    && (typeof claim.legalIdentity === "string" || claim.legalIdentity === null)
    && (typeof claim.email === "string" || claim.email === null)
    && typeof claim.accountAvailable === "boolean";
}

function isClaimsResponse(value: unknown): value is { claims: Claim[] } {
  if (!value || typeof value !== "object" || !("claims" in value)) return false;
  const claims = value.claims;
  return Array.isArray(claims) && claims.every(isClaim);
}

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
      .then(async (r): Promise<unknown> => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => {
        if (!isClaimsResponse(data)) throw Error();
        setClaims(data.claims);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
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

type ApplicationReviewFormProps = {
  copy: Record<string, string>;
  applications: Application[];
  selected: Application | null;
  selectedId: string;
  organizerRef: string;
  mandateVerified: boolean;
  founderVerified: boolean;
  busy: boolean;
  isEn: boolean;
  onSelect: (entryId: string) => void;
  onOrganizerRefChange: (value: string) => void;
  onMandateVerifiedChange: (value: boolean) => void;
  onFounderVerifiedChange: (value: boolean) => void;
  onActivate: (event: React.FormEvent<HTMLFormElement>) => void;
};

function ApplicationReviewForm(props: ApplicationReviewFormProps) {
  const { copy, applications, selected, selectedId, organizerRef, mandateVerified, founderVerified, busy, isEn } = props;
  return (
    <>
      {applications.length ? <label className="block space-y-1">
        <span>{copy.title}</span>
        <select className="w-full" value={selectedId} disabled={busy} onChange={(event) => props.onSelect(event.target.value)}>
          <option value="">{copy.choose}</option>
          {applications.map((application) => <option key={application.entryId} value={application.entryId}>{application.organizationName} · {application.organizationType}</option>)}
        </select>
      </label> : null}
      {selected ? <form className="space-y-3" onSubmit={props.onActivate}>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt className="font-semibold">{copy.identity}</dt><dd>{selected.legalIdentity || copy.none}</dd></div>
          <div><dt className="font-semibold">{copy.applicant}</dt><dd>{selected.applicantEmail ?? (selected.applicantAccountAvailable ? copy.none : copy.missing)}</dd></div>
          <div><dt className="font-semibold">{copy.type}</dt><dd>{selected.organizationType}</dd></div>
        </dl>
        <label className="block space-y-1">
          <span>{copy.organizer}</span>
          <input className="w-full" value={organizerRef} maxLength={255} required disabled={busy || !selected.applicantAccountAvailable} onChange={(event) => props.onOrganizerRefChange(event.target.value)} />
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={mandateVerified} disabled={busy || !selected.applicantAccountAvailable} onChange={(event) => props.onMandateVerifiedChange(event.target.checked)} />
          <span>{copy.verify}</span>
        </label>
        {selected.organizationName.trim().toLowerCase() === "cleanmymap" ? <label className="flex items-start gap-2">
          <input type="checkbox" checked={founderVerified} disabled={busy || !selected.applicantAccountAvailable} onChange={(event) => props.onFounderVerifiedChange(event.target.checked)} />
          <span>{isEn ? "I verified that the applicant is the CleanMyMap founder and authorize publication of the 2027 scenario." : "J’ai vérifié que le déposant est le fondateur de CleanMyMap et j’autorise la publication du scénario 2027."}</span>
        </label> : null}
        <CmmButton type="submit" disabled={busy || !selected.applicantAccountAvailable || !mandateVerified || !organizerRef.trim()}>{busy ? copy.loading : copy.activate}</CmmButton>
      </form> : null}
    </>
  );
}

function getOrganizationReviewCopy(isEn: boolean) {
  return isEn
    ? {
      title: "Accepted applications",
      loading: "Loading…",
      empty: "No accepted application awaits organization activation.",
      partial: "Only the first 100 applications are shown.",
      unavailable: "Applications are temporarily unavailable.",
      verify: "I reviewed the mandate and confirmed the applicant account.",
      organizer: "Organizer reference",
      activate: "Verify and activate",
      success: "Organization activated. Its applicant can now access the workspace.",
      partialRecovery: "Organization activated, but the 2027 environmental report remains uninitialized. The request stays in the queue for recovery.",
      unknownReportState: "Organization activated, but the persisted 2027 report status could not be verified.",
      refreshFailed: "Organization activated, but refreshing the queue failed. Reload the page.",
      refused: "Verification or activation was refused. Reload and review the sources.",
      identity: "Declared legal identity",
      applicant: "Applicant account",
      missing: "Account unavailable",
      none: "Not declared",
      type: "Type",
      choose: "Select an application",
      heading: "Mandate review",
    }
    : {
      title: "Demandes acceptées",
      loading: "Chargement…",
      empty: "Aucune demande acceptée n’attend l’activation d’une organisation.",
      partial: "Les 100 premières demandes sont affichées.",
      unavailable: "Demandes temporairement indisponibles.",
      verify: "J’ai vérifié le mandat et le compte déposant.",
      organizer: "Référence d’organisateur",
      activate: "Vérifier et activer",
      success: "Organisation activée. Le déposant peut accéder à l’espace.",
      partialRecovery: "Organisation activée, mais le bilan environnemental 2027 reste non initialisé. La demande reste dans la file pour reprise.",
      unknownReportState: "Organisation activée, mais l’état persisté du bilan 2027 n’a pas pu être vérifié.",
      refreshFailed: "Organisation activée, mais l’actualisation de la file a échoué. Rechargez la page.",
      refused: "Vérification ou activation refusée. Actualisez et contrôlez les sources.",
      identity: "Identité légale déclarée",
      applicant: "Compte déposant",
      missing: "Compte indisponible",
      none: "Non renseignée",
      type: "Type",
      choose: "Sélectionner une demande",
      heading: "Vérification du mandat",
    };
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

  const copy = getOrganizationReviewCopy(isEn);

  async function fetchApplications(signal?: AbortSignal): Promise<{ applications: Application[]; hasMore: boolean }> {
    const response = await fetch("/api/admin/organizations/bootstrap", { cache: "no-store", signal });
    if (!response.ok) throw new Error(copy.unavailable);
    const data = await response.json() as { applications?: unknown; hasMore?: unknown };
    if (!data || !Array.isArray(data.applications)) {
      throw new Error(copy.unavailable);
    }
    return {
      applications: data.applications as Application[],
      hasMore: Boolean(data.hasMore),
    };
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/admin/organizations/bootstrap", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(copy.unavailable);
        return response.json() as Promise<{ applications?: unknown; hasMore?: unknown }>;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data || !Array.isArray(data.applications)) throw new Error(copy.unavailable);
        setApplications(data.applications as Application[]);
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
    let payload: { founderReportInitialized?: boolean | null; pendingReportRecovery?: boolean | null } = {};
    try {
      const response = await fetch("/api/admin/organizations/bootstrap", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: selected.entryId, organizerRef: organizerRef.trim(), mandateVerified: true, cleanMyMapFounderVerified: founderVerified, requestId: crypto.randomUUID() }),
      });
      if (!response.ok) {
        setError(copy.refused);
        setBusy(false);
        return;
      }
      payload = await response.json().catch(() => ({})) as typeof payload;
    } catch {
      setError(copy.refused);
      setBusy(false);
      return;
    }

    try {
      const refreshed = await fetchApplications();
      setApplications(refreshed.applications);
      const stillInQueue = refreshed.applications.some((application) => application.entryId === selected.entryId);
      setMandateVerified(false);
      setFounderVerified(false);
      if (payload.pendingReportRecovery === true || stillInQueue) {
        setSelectedId(stillInQueue ? selected.entryId : "");
        setMessage(refreshed.hasMore && !stillInQueue ? `${copy.partialRecovery} ${copy.partial}` : copy.partialRecovery);
      } else if (payload.pendingReportRecovery === null) {
        setSelectedId("");
        setOrganizerRef("");
        setMessage(copy.unknownReportState);
      } else {
        setSelectedId("");
        setOrganizerRef("");
        setMessage(refreshed.hasMore ? `${copy.success} ${copy.partial}` : copy.success);
      }
    } catch {
      setMandateVerified(false);
      setFounderVerified(false);
      setError(copy.refreshFailed);
      if (payload.pendingReportRecovery === true) setMessage(copy.partialRecovery);
      else if (payload.pendingReportRecovery === false) setMessage(copy.success);
    } finally {
      setBusy(false);
    }
  }

  return <CmmCard className="space-y-4">
    <DirectoryClaimReview locale={locale} />
    <h2 className="text-lg font-bold">{copy.heading}</h2>
    {loading ? <p role="status">{copy.loading}</p> : null}
    {!loading && !applications.length && !error ? <p>{copy.empty}</p> : null}
    <ApplicationReviewForm
      copy={copy}
      applications={applications}
      selected={selected}
      selectedId={selectedId}
      organizerRef={organizerRef}
      mandateVerified={mandateVerified}
      founderVerified={founderVerified}
      busy={busy}
      isEn={isEn}
      onSelect={(nextId) => {
        setSelectedId(nextId);
        setOrganizerRef(applications.find((application) => application.entryId === nextId)?.legalIdentity ?? "");
        setMandateVerified(false);
        setFounderVerified(false);
        setError("");
      }}
      onOrganizerRefChange={setOrganizerRef}
      onMandateVerifiedChange={setMandateVerified}
      onFounderVerifiedChange={setFounderVerified}
      onActivate={(event) => void activate(event)}
    />
    {error ? <p role="alert">{error}</p> : null}
    {message ? <p role="status">{message}</p> : null}
  </CmmCard>;
}
