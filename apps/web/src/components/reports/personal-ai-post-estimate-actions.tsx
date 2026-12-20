"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import type { PersonalAiDeclarationDraft } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import { calculateClimateContributions } from "@/lib/environmental-impact-estimator/ai-climate-contributions";
import { ENVIRONMENTAL_CONTRIBUTIONS } from "@/lib/environmental-impact-estimator/environmental-contribution-catalog";
import { personalAiSnapshotIdentity } from "@/lib/environmental-impact-estimator/personal-ai-snapshot-identity";
import { GoalAdoption } from "./environmental-goal-workspace";

const DRAFT_KEY = "cmm-personal-ai-sign-in-draft-v1";
export function takePersonalAiSignInDraft(): unknown | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(DRAFT_KEY);
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || !("expires" in value) || !("draft" in value)
      || typeof value.expires !== "number" || value.expires < Date.now()) return null;
    return value.draft;
  } catch { return null; }
}

type Organization = { id: string; name: string; kind: string; canManage?: boolean };
export function PersonalAiPostEstimateActions({ locale, signedIn, estimate, draft }: {
  locale: "fr" | "en"; signedIn: boolean; estimate: PersonalAiFootprintEstimate; draft: PersonalAiDeclarationDraft;
}) {
  const router = useRouter();
  const fr = locale === "fr";
  const t = (a: string, b: string) => fr ? a : b;
  const [plan, setPlan] = useState(false);
  const [intent, setIntent] = useState<"save" | "cleanwalk" | null>(null);
  const [organizations, setOrganizations] = useState<Organization[] | null>(null);
  const [scope, setScope] = useState<"personal" | "organization">("personal");
  const [selected, setSelected] = useState("");
  const [shareConsent, setShareConsent] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ id: string; identity: string; organization?: string; canAdopt: boolean } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<{ key: string; id: string } | null>(null);
  const inFlight = useRef(false);
  const contributions = calculateClimateContributions(estimate);
  const number = (n: number) => new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 5 }).format(n);

  useEffect(() => {
    if (intent && !dialog.current?.open) dialog.current?.showModal();
    if (!intent && dialog.current?.open) dialog.current.close();
  }, [intent]);

  function begin(next: "save" | "cleanwalk") {
    setError("");
    if (saved) {
      if (next === "cleanwalk") router.push("/actions/new?aiBilan=" + encodeURIComponent(saved.id));
      else setConfirmed(true);
      return;
    }
    setConfirmed(false);
    if (!signedIn) {
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ expires: Date.now() + 15 * 60_000, draft }));
        const returnUrl = window.location.pathname + window.location.search;
        router.push("/sign-in?redirect_url=" + encodeURIComponent(returnUrl));
      } catch { setError(t("Impossible de conserver temporairement la saisie dans ce navigateur.", "Unable to keep this draft temporarily in this browser.")); }
      return;
    }
    setStart(draft.periodStartUtc?.slice(0, 10) ?? "");
    setEnd(draft.periodEndUtc?.slice(0, 10) ?? "");
    setScope("personal"); setSelected(""); setShareConsent(false); setIntent(next);
    if (next === "save") {
      setOrganizations(null);
      void fetch("/api/personal-ai/scoped", { cache: "no-store" }).then(async response => {
        if (!response.ok) throw new Error(t("Organisations indisponibles.", "Organizations unavailable."));
        const data = await response.json() as { organizations: Organization[] };
        setOrganizations(data.organizations);
      }).catch(() => { setOrganizations([]); setError(t("Organisations indisponibles. Fermez puis réessayez.", "Organizations unavailable. Close and retry.")); });
    } else setOrganizations([]);
  }

  async function submit() {
    if (!intent || inFlight.current) return;
    if (!start || !end || start >= end || (scope !== "personal" && (!selected || !shareConsent))) {
      setError(t("Renseignez une période valide et, si nécessaire, une entreprise.", "Enter a valid period and select a company if needed.")); return;
    }
    inFlight.current = true; setBusy(true); setError("");
    try {
      const identity = await personalAiSnapshotIdentity(estimate);
      if (intent === "cleanwalk" && saved?.identity === identity) {
        router.push("/actions/new?aiBilan=" + encodeURIComponent(saved.id)); return;
      }
      const declaration = { ...draft, periodStartUtc: start + "T00:00:00.000Z", periodEndUtc: end + "T00:00:00.000Z" };
      const personal = scope === "personal";
      const orgs = scope === "personal" ? [] : [selected];
      const key = JSON.stringify({ declaration, identity, personal, orgs });
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
      const response = await fetch("/api/personal-ai/scoped", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: request.current.id, declaration, snapshotIdentity: identity, personal, organizations: orgs }) });
      const data = await response.json() as { id?: string; error?: string };
      if (!response.ok || !data.id) throw new Error(data.error ?? t("Enregistrement indisponible.", "Save unavailable."));
      setSaved({ id: data.id, identity, organization: scope === "organization" ? selected : undefined,
        canAdopt: scope === "personal" || Boolean(organizations?.find(o => o.id === selected)?.canManage) }); setIntent(null); setConfirmed(true);
      window.dispatchEvent(new Event("personal-ai-declarations-updated"));
      if (intent === "cleanwalk") router.push("/actions/new?aiBilan=" + encodeURIComponent(data.id));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("Enregistrement indisponible.", "Save unavailable.")); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return <section className="space-y-4" aria-label={t("Passer à l’action", "Next actions")}>
    <div className="flex flex-wrap justify-center gap-3">
      <CmmButton tone="critical" size="lg" type="button" onClick={() => setPlan(value => !value)}>{t("Construire mon plan d’action", "Build my action plan")}</CmmButton>
      <CmmButton tone="critical" size="lg" type="button" onClick={() => begin("save")}>{t("Lier ce bilan à un espace", "Link this report to a workspace")}</CmmButton>
    </div>
    {confirmed && saved && <p role="status" className="rounded-lg border border-emerald-500 p-3">{t("Bilan enregistré.", "Report saved.")}{" "}
      <a className="underline" href={saved.organization
        ? "/reports?tab=empreinte-ia&aiOrganization=" + encodeURIComponent(saved.organization) + "#organization-ai-" + saved.id
        : "/reports?tab=empreinte-ia#personal-ai-declaration-" + saved.id}>{t("Accéder au bilan", "View report")}</a></p>}
    {confirmed && saved?.canAdopt && !saved.organization && <GoalAdoption key={saved.id} locale={locale}
      scope={{ kind: "personal" }}
      source={{ kind: "declaration", id: saved.id, version: null }} />}
    {confirmed && saved?.organization && <p>{t("Les objectifs collectifs sont adoptés depuis un bilan environnemental de l’organisation autorisée.",
      "Collective goals are adopted from an authorized organization’s environmental report.")}</p>}
    {error && !intent && <p role="alert">{error}</p>}
    {plan && <div className="grid gap-3 lg:grid-cols-3">
      <CmmCard tone="slate" size="md"><h3 className="font-bold">{t("Financer un projet environnemental", "Fund an environmental project")}</h3>
        <p className="text-sm">{t("Montants indicatifs pour le carbone opérationnel. Financement, émissions évitées et retrait sont distincts.", "Indicative amounts for operational carbon. Funding, avoided emissions and removal are distinct.")}</p>
        <ul className="mt-2 space-y-2 text-sm">{contributions ? contributions.costs.map(offer => <li key={offer.id}>
          <a className="underline" href={offer.url} target="_blank" rel="noreferrer">{offer.name}</a> · {offer.kind === "REMOVAL" ? t("retrait", "removal") : offer.kind === "AVOIDANCE" ? t("évitement", "avoidance") : t("projet", "project")} · {offer.amounts.current === null ? "NA" : number(offer.amounts.current) + " " + offer.currency}
        </li>) : <li>NA</li>}</ul>
      </CmmCard>
      <CmmCard tone="slate" size="md"><h3 className="font-bold">{t("Organiser une Cleanwalk", "Organize a Cleanwalk")}</h3>
        <p className="text-sm">{t("Les objectifs restent prévisionnels. Le bilan privé est enregistré avant la création.", "Goals are projections. The private report is saved before creation.")}</p>
        <CmmButton className="mt-3" tone="secondary" type="button" disabled={estimate.physicalTotals.operationalKgCo2e === null} onClick={() => begin("cleanwalk")}>{t("Créer une Cleanwalk", "Create a Cleanwalk")}</CmmButton>
      </CmmCard>
      <CmmCard tone="slate" size="md"><h3 className="font-bold">{t("Sensibilisation et recommandations", "Awareness and recommendations")}</h3>
        <ul className="mt-2 space-y-2 text-sm">{ENVIRONMENTAL_CONTRIBUTIONS.filter(item =>
          ["ai.reduce-unnecessary-inference", "digital.reduce-device-renewal", "collective.run-awareness-workshop", "repair.extend-product-life"].includes(item.id))
          .map(item => <li key={item.id}><strong>{item.localized[locale].title}</strong> · {item.localized[locale].steps[0]}</li>)}</ul>
      </CmmCard>
    </div>}
    <dialog ref={dialog} onClose={() => setIntent(null)} onCancel={() => { if (!busy) setIntent(null); }}
      className="m-auto max-h-[90vh] w-[min(92vw,32rem)] rounded-xl border bg-white p-5 text-slate-950 shadow-xl backdrop:bg-black/50 dark:bg-slate-900 dark:text-slate-100">
      <h3 className="text-lg font-bold">{t("Lier le bilan privé", "Link private report")}</h3>
      <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
        {(!draft.periodStartUtc || !draft.periodEndUtc) && <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="font-semibold">{t("Période du bilan", "Report period")}</legend>
          <label>{t("Début", "Start")}<input type="date" required value={start} onChange={event => setStart(event.target.value)} className="block w-full rounded border p-2 dark:bg-slate-800" /></label>
          <label>{t("Fin exclusive", "End (exclusive)")}<input type="date" required value={end} onChange={event => setEnd(event.target.value)} className="block w-full rounded border p-2 dark:bg-slate-800" /></label>
        </fieldset>}
        {intent === "save" && organizations === null && <p role="status">{t("Chargement des organisations…", "Loading organizations…")}</p>}
        {intent === "save" && organizations && organizations.length > 0 && <fieldset className="space-y-2"><legend className="font-semibold">{t("Rattacher à", "Link to")}</legend>
          {([["personal", t("Mon compte personnel", "My personal account")], ["organization", t("Une organisation", "An organization")]] as const).map(([value, label]) =>
            <label key={value} className="flex gap-2"><input type="radio" name="scope" checked={scope === value} onChange={() => setScope(value)} />{label}</label>)}
          {scope !== "personal" && <label>{t("Entreprise ou association", "Company or association")}<select required value={selected} onChange={event => { setSelected(event.target.value); setShareConsent(false); }} className="block w-full rounded border p-2 dark:bg-slate-800">
            <option value="">{t("Choisir", "Choose")}</option>{organizations.map(org => <option key={org.id} value={org.id}>{org.name} · {org.kind === "association" ? t("Association", "Association") : t("Entreprise", "Company")}</option>)}</select></label>}
          {scope !== "personal" && <label className="flex items-start gap-2"><input type="checkbox" required checked={shareConsent}
            onChange={event => setShareConsent(event.target.checked)} />
            {t("J’accepte de rattacher cette déclaration au bilan de l’organisation entière. Les responsables habilités consultent des agrégats soumis aux règles de confidentialité.", "I agree to link this declaration to the whole organization’s report. Authorized managers see aggregates subject to privacy rules.")}</label>}
        </fieldset>}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2"><CmmButton type="submit" tone="critical" disabled={busy || (intent === "save" && organizations === null)}>{busy ? t("Enregistrement…", "Saving…") : t("Enregistrer", "Save")}</CmmButton>
          <CmmButton type="button" tone="secondary" disabled={busy} onClick={() => setIntent(null)}>{t("Annuler", "Cancel")}</CmmButton></div>
      </form>
    </dialog>
  </section>;
}
