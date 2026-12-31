"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { PublicEnvironmentalReports } from "@/components/pilotage/organization-environmental-reports";
import { InterstructureCooperation } from "@/components/actions/interstructure-cooperation";

const actionResponse = z.object({ actions: z.array(z.object({ id: z.string().uuid(), date: z.string(), location: z.string() })) });
type Action = z.infer<typeof actionResponse>["actions"][number];
export function OrganizationPublicSections({ entryId, kind, fr }: { entryId: string; kind: string; fr: boolean }) {
  const [managed, setManaged] = useState<boolean | null>(null);
  const [contributions, setContributions] = useState<Action[]>([]);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [claimState, setClaimState] = useState<"idle" | "sent" | "error" | "busy">("idle");
  const [loadError, setLoadError] = useState(false);
  const eligible = ["association","entreprise","commerce"].includes(kind);
  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    const base = "/api/organizations/environmental-reports/public?entryId=" + encodeURIComponent(entryId);
    fetch(base + "&view=directory_managed", options).then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { setManaged(data.managed === true); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    fetch(base + "&view=contributions", options).then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { const result = actionResponse.safeParse(data); if (result.success) setContributions(result.data.actions); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    fetch("/api/organizations?view=directory_access&entryId=" + encodeURIComponent(entryId), options)
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { if (typeof data?.organizationId === "string") setOrganizationId(data.organizationId); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [entryId, eligible]);
  async function claim() {
    setClaimState("busy");
    try {
      const r = await fetch("/api/organizations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "claim_directory", entryId }) });
      if (!r.ok) throw Error();
      setClaimState("sent");
    } catch { setClaimState("error"); }
  }
  function actionList(rows: Action[]) {
    return <ul>{rows.map(row => <li key={row.id}><a href={"/actions/map?actionId=" + encodeURIComponent(row.id)}>{row.date} · {row.location}</a>
      <InterstructureCooperation actionId={row.id} fr={fr} /></li>)}</ul>;
  }
  if (!eligible) return null;
  return <div className="space-y-4">
    {loadError && <p role="status">{fr ? "Certaines informations publiques sont temporairement indisponibles." : "Some public information is temporarily unavailable."}</p>}
    {organizationId && <a href={"/sponsor-portal?tab=organization&organizationId=" + encodeURIComponent(organizationId)}>{fr ? "Accéder à l’espace de gestion" : "Open management workspace"}</a>}
    {managed === false && <div>
      <button disabled={claimState === "busy" || claimState === "sent"} onClick={() => void claim()}>{fr ? "Revendiquer cette fiche" : "Claim this profile"}</button>
      {claimState === "sent" && <p role="status">{fr ? "Demande envoyée pour vérification du mandat." : "Request submitted for mandate review."}</p>}
      {claimState === "error" && <p role="alert">{fr ? "Connexion requise ou demande indisponible." : "Sign-in required or request unavailable."}</p>}
    </div>}
    <PublicEnvironmentalReports entryId={entryId} locale={fr ? "fr" : "en"} section="reports" />
    <PublicEnvironmentalReports entryId={entryId} locale={fr ? "fr" : "en"} section="engagements" />
    {contributions.length > 0 && <section><h3 className="font-semibold">{fr ? "Cleanwalks publiques associées" : "Associated public cleanwalks"}</h3>{actionList(contributions)}</section>}
  </div>;
}
