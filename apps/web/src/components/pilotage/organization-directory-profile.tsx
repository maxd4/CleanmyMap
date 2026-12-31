"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { OrganizationBrandingSubmission } from "@/components/pilotage/organization-branding-submission";

const profileSchema = z.object({ entryId: z.string().min(1), description: z.string().nullable(), websiteUrl: z.string().nullable(), publicActionContributionsConsent: z.boolean() });
type Profile = z.infer<typeof profileSchema>;
export function OrganizationDirectoryProfile({ organizationId, canManage, locale }: {
  organizationId: string; canManage: boolean; locale: "fr" | "en";
}) {
  const fr = locale === "fr";
  const [profile, setProfile] = useState<Profile | null>(null);
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [consentBusy, setConsentBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/organizations?view=directory_profile&organizationId=" + organizationId, { cache: "no-store", signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { const p = profileSchema.parse(data.profile); setProfile(p); setDescription(p.description ?? ""); setWebsite(p.websiteUrl ?? ""); setError(false); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [organizationId, revision]);
  async function save() {
    setBusy(true); setError(false);
    try {
      const r = await fetch("/api/organizations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "update_directory", organizationId, description, websiteUrl: website.trim() || null }) });
      if (!r.ok) throw Error();
      setRevision(v => v + 1);
    } catch { setError(true); } finally { setBusy(false); }
  }
  async function setConsent(enabled: boolean) {
    setConsentBusy(true); setError(false);
    try {
      const r = await fetch("/api/organizations", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "set_public_action_contributions_consent", organizationId, enabled }) });
      if (!r.ok) throw Error();
      setRevision(v => v + 1);
    } catch { setError(true); } finally { setConsentBusy(false); }
  }
  return <section className="space-y-2">
    {profile && <a href={"/sections/annuaire?tab=directory&entryId=" + encodeURIComponent(profile.entryId)}>{fr ? "Voir ma fiche publique" : "View my public profile"}</a>}
    {error && <p role="alert">{fr ? "Fiche indisponible ou modification refusée." : "Profile unavailable or update refused."}</p>}
    {profile && canManage && <details><summary>{fr ? "Informations publiques" : "Public information"}</summary>
      <form className="space-y-2" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label>{fr ? "Description publique" : "Public description"} <textarea required maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} /></label>
        <label>{fr ? "Site web public" : "Public website"} <input type="url" maxLength={2048} value={website} onChange={e => setWebsite(e.target.value)} /></label>
        <button disabled={busy}>{fr ? "Enregistrer la fiche" : "Save profile"}</button>
      </form>
    </details>}
    {profile && canManage && <label className="flex items-start gap-2">
      <input type="checkbox" checked={profile.publicActionContributionsConsent} disabled={consentBusy}
        onChange={event => void setConsent(event.currentTarget.checked)} />
      <span>{fr ? "Afficher sur la fiche publique le résumé et la liste de nos actions publiques vérifiées." : "Show a summary and list of our verified public actions on the public profile."}</span>
    </label>}
    <OrganizationBrandingSubmission organizationId={organizationId} locale={locale} />
  </section>;
}
