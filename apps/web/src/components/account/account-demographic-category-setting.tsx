"use client";

import { useEffect, useState } from "react";
import type { AttendanceDemographicCategory } from "@/lib/actions/participation/attendance-demographics";

type State = "loading" | "ready" | "saving" | "error";
const OPTIONS: ReadonlyArray<{ value: AttendanceDemographicCategory | null; label: string }> = [
  { value: null, label: "Non renseigné" },
  { value: "child", label: "Enfant" },
  { value: "adult", label: "Adulte" },
  { value: "retired", label: "Retraité" },
];

export function AccountDemographicCategorySetting() {
  const [category, setCategory] = useState<AttendanceDemographicCategory | null>(null);
  const [state, setState] = useState<State>("loading");
  useEffect(() => {
    let active = true;
    void fetch("/api/users/profile/demographic-category", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("load_failed");
      const payload = await response.json() as { demographicCategory?: AttendanceDemographicCategory | null };
      if (active) { setCategory(payload.demographicCategory ?? null); setState("ready"); }
    }).catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, []);

  async function save(next: AttendanceDemographicCategory | null) {
    const previous = category;
    setCategory(next);
    setState("saving");
    try {
      const response = await fetch("/api/users/profile/demographic-category", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demographicCategory: next }),
      });
      if (!response.ok) throw new Error("save_failed");
      setState("ready");
    } catch {
      setCategory(previous);
      setState("error");
    }
  }

  return <section className="mt-5 rounded-2xl border border-sky-200/70 bg-sky-50/80 p-4" aria-labelledby="account-demographic-category-title">
    <h3 id="account-demographic-category-title" className="font-bold text-slate-900">Catégorie démographique personnelle</h3>
    <p className="mt-1 text-sm leading-relaxed text-slate-700">Facultative et privée. Elle n’est utilisée dans une action que si vous autorisez séparément son partage pour cette action. Ce choix ne détermine aucun besoin d’accessibilité.</p>
    <label className="mt-3 block text-sm font-medium text-slate-800">Votre catégorie
      <select aria-label="Catégorie démographique personnelle" value={category ?? ""} disabled={state === "loading" || state === "saving"} onChange={(event) => { void save((event.target.value || null) as AttendanceDemographicCategory | null); }} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm sm:max-w-sm">
        {OPTIONS.map((option) => <option key={option.value ?? "unset"} value={option.value ?? ""}>{option.label}</option>)}
      </select>
    </label>
    <p className="mt-2 text-sm" role={state === "error" ? "alert" : "status"}>{state === "loading" ? "Chargement…" : state === "saving" ? "Enregistrement…" : state === "error" ? "Enregistrement impossible. Réessayez." : category ? "Choix enregistré. Vous pouvez le retirer à tout moment." : "Aucune catégorie enregistrée."}</p>
  </section>;
}
