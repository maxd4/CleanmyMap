"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import type { Locale } from "@/lib/ui/preferences";
import {
  DEFAULT_PROFILE_PUBLICATION_SETTINGS,
  profilePublicationSettingsSchema,
  type ProfilePublicationSettings,
} from "@/lib/profile-publication-contract";

export function PublicProfileSettingsEditor({ locale, handle, displayName, imageUrl }: {
  locale: Locale;
  handle: string;
  displayName: string;
  imageUrl: string | null;
}) {
  const fr = locale === "fr";
  const [settings, setSettings] = useState<ProfilePublicationSettings>(DEFAULT_PROFILE_PUBLICATION_SETTINGS);
  const [allowed, setAllowed] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "saving" | "error">("loading");
  useEffect(() => {
    let active = true;
    void fetch("/api/users/profile/public-page-settings", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("load_failed");
        return response.json() as Promise<{ settings: ProfilePublicationSettings; optionalTreatmentAllowed: boolean }>;
      })
      .then((payload) => {
        const parsed = profilePublicationSettingsSchema.safeParse(payload.settings);
        if (!parsed.success) throw new Error("invalid_settings");
        if (active) {
          setSettings(parsed.data);
          setAllowed(payload.optionalTreatmentAllowed);
          setState("ready");
        }
      })
      .catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, []);

  async function save(next: ProfilePublicationSettings) {
    setState("saving");
    try {
      const response = await fetch("/api/users/profile/public-page-settings", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error("save_failed");
      setSettings(next); setState("ready");
    } catch { setState("error"); }
  }

  const labels = fr
    ? ["Activer ma page publique", "Afficher mes données de progression", "Afficher mon activité confirmée", "Afficher mes affiliations", "Afficher mon territoire à l’échelle de la ville"]
    : ["Enable my public page", "Show my progress", "Show my confirmed activity", "Show my affiliations", "Show my city level territory"];
  const flags: Array<keyof Pick<ProfilePublicationSettings, "pageEnabled" | "shareGamification" | "shareActivity" | "shareAffiliations" | "shareTerritory">> = ["pageEnabled", "shareGamification", "shareActivity", "shareAffiliations", "shareTerritory"];

  return <section aria-labelledby="public-profile-settings-title" className="rounded-2xl border border-sky-100 bg-white/80 p-5">
    <h2 id="public-profile-settings-title" className="text-lg font-bold">{fr ? "Page de profil public facultative" : "Optional public profile page"}</h2>
    <p className="mt-1 text-sm text-slate-700">{fr ? "Chaque choix est désactivé par défaut. La page n’est visible que si vous l’activez." : "Each choice is off by default. The page is visible only when you enable it."}</p>
    <div className="mt-4 flex items-center gap-3">
      {imageUrl ? <Image src={imageUrl} alt="" width={48} height={48} unoptimized className="h-12 w-12 rounded-full object-cover" /> : <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-full bg-sky-100">{displayName.slice(0, 1)}</span>}
      <div><p className="font-semibold">{displayName}</p><p className="text-sm text-slate-600">@{handle}</p></div>
    </div>
    <label className="mt-4 block text-sm font-medium">{fr ? "Présentation (500 caractères maximum)" : "Bio (500 characters maximum)"}
      <textarea maxLength={500} value={settings.bio ?? ""} disabled={state !== "ready"} onChange={(event) => setSettings((current) => ({ ...current, bio: event.target.value || null }))} className="mt-1 block min-h-24 w-full rounded-lg border border-slate-300 p-2" />
    </label>
    <div className="mt-3 space-y-2">{flags.map((flag, index) => <label key={flag} className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={settings[flag]} disabled={state !== "ready" || (flag === "pageEnabled" && !allowed && !settings.pageEnabled)} onChange={(event) => setSettings((current) => ({ ...current, [flag]: event.target.checked }))} />
      <span>{labels[index]}{flag === "shareAffiliations" ? (fr ? " (aucune affiliation ne sera publiée tant qu’une source publique autorisée n’existe pas)" : " (no affiliation is published until an authorized public source exists)") : ""}</span>
    </label>)}</div>
    {!allowed ? <p className="mt-2 text-sm text-amber-800">{fr ? "L’activation est indisponible tant que l’éligibilité facultative n’est pas vérifiée." : "Enabling is unavailable until optional-treatment eligibility is verified."}</p> : null}
    <button type="button" disabled={state !== "ready"} onClick={() => void save(settings)} className="mt-4 rounded-lg bg-sky-800 px-4 py-2 font-semibold text-white disabled:opacity-50">{state === "saving" ? (fr ? "Enregistrement…" : "Saving…") : (fr ? "Enregistrer" : "Save")}</button>
    {state === "error" ? <p role="alert" className="mt-2 text-sm text-red-700">{fr ? "Réglages indisponibles pour le moment. Réessayez plus tard." : "Settings are unavailable right now. Please try again later."}</p> : null}
  </section>;
}
