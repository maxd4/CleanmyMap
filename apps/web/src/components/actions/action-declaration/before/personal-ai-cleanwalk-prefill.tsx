"use client";

import { useEffect, useRef, useState } from "react";
import { useOptionalSiteLocale } from "@/components/ui/site-preferences-provider";
import { CmmButton } from "@/components/ui/cmm-button";
import type { FormState } from "../model";

type Projection = {
  status: string; method: string; collectionMethod: string;
  goals: { buttsCount: number | null; wasteKg: number | null; personHours: number | null };
};

export function PersonalAiCleanwalkPrefill({ form, updateFields, enabled }: {
  form: FormState; updateFields: (fields: Partial<FormState>) => void; enabled: boolean;
}) {
  const locale = useOptionalSiteLocale();
  const t = (fr: string, en: string) => locale === "fr" ? fr : en;
  const [projection, setProjection] = useState<Projection | null>(null);
  const [failed, setFailed] = useState(false);
  const initialized = useRef(false);
  const latest = useRef({ form, updateFields });
  useEffect(() => { latest.current = { form, updateFields }; }, [form, updateFields]);
  useEffect(() => {
    if (!enabled) return;
    const id = new URLSearchParams(window.location.search).get("aiBilan");
    if (!id) return;
    let active = true;
    void fetch("/api/personal-ai/action-projection?id=" + encodeURIComponent(id), { cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Bilan inaccessible");
        return await response.json() as { projection: Projection };
      }).then(({ projection: next }) => {
        if (!active) return;
        setProjection(next);
        if (!initialized.current && !latest.current.form.plannedObjective) {
          initialized.current = true;
          latest.current.updateFields({ plannedObjective: "nettoyage" });
        }
      }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [enabled]);
  if (failed) return <p role="alert">{t("Le bilan IA est inaccessible. La création liée ne peut pas aboutir.", "The AI report is inaccessible. Linked creation cannot proceed.")}</p>;
  if (!projection) return null;
  const format = (value: number | null) => value === null ? "NA" : new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 2 }).format(value);
  const { goals } = projection;
  const summary = locale === "fr"
    ? `Objectifs prévisionnels : ${format(goals.buttsCount)} mégots, ${format(goals.wasteKg)} kg de déchets, ${format(goals.personHours)} heures-personne.`
    : `Projected goals: ${format(goals.buttsCount)} cigarette butts, ${format(goals.wasteKg)} kg of waste, ${format(goals.personHours)} person-hours.`;
  return <section className="mb-4 space-y-2 rounded-xl border border-sky-400 p-4" aria-label={t("Objectifs privés issus du bilan IA", "Private goals from the AI report")}>
    <h3 className="font-bold">{t("Objectifs prévisionnels du bilan IA", "Projected AI report goals")}</h3>
    <p>{summary}</p>
    <p className="text-sm">{t("Projection conditionnelle, disponibilité locale non vérifiée. Ces objectifs restent privés tant que vous ne les ajoutez pas à la description publique.", "Conditional projection, local availability unverified. These goals remain private until you add them to the public description.")}</p>
    <CmmButton type="button" tone="secondary" size="sm" onClick={() => {
      if (!form.shortDescription.includes(summary)) updateFields({ shortDescription: [form.shortDescription, summary].filter(Boolean).join("\n") });
    }}>{t("Ajouter ces objectifs à la description publique", "Add these goals to the public description")}</CmmButton>
  </section>;
}
