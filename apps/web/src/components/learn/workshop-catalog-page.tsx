"use client";

import { LearnRubricShell } from "@/components/learn/learn-rubric-shell";
import { CmmCard } from "@/components/ui/cmm-card";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { WORKSHOP_CATALOG, type WorkshopConcept } from "@/lib/learning/workshop-catalog";

function DigitalSupport({ support, french }: { support: WorkshopConcept["digitalSupport"]; french: boolean }) {
  if (support.status === "planned") return <p className="cmm-text-small cmm-text-secondary">{french ? "Parcours numérique prévu, non disponible" : "Digital session planned, not available"} · {support.targetMinutes} min ({french ? "durée cible non testée" : "untested target duration"})</p>;
  if (support.status === "conditional") return <p className="cmm-text-small cmm-text-secondary">{french ? "Support numérique conditionnel, non disponible" : "Conditional digital support, not available"}</p>;
  return <p className="cmm-text-small cmm-text-secondary">{french ? "Aucun parcours numérique prévu" : "No digital session planned"}</p>;
}

export function WorkshopCatalogPage() {
  const { locale } = useSitePreferences();
  const french = locale === "fr";
  return (
    <LearnRubricShell
      title={{ fr: "Mode Ateliers", en: "Workshop mode" }}
      subtitle={{ fr: "Sensibiliser, expérimenter et agir ensemble", en: "Learn, experiment and act together" }}
      description={{ fr: "Découvrez les concepts pédagogiques en préparation. Le catalogue ne constitue ni une offre de réservation ni des séances déjà disponibles.", en: "Explore educational concepts in development. This catalogue is not a booking service or a list of available sessions." }}
      backHref="/learn/bonnes-pratiques"
      backLabel={{ fr: "Bonnes pratiques", en: "Good practices" }}
      cta={{ href: "/learn/ecole", label: { fr: "Ouvrir le Mode École existant", en: "Open the existing school mode" } }}
      accent="yellow"
      showVisualPanel={false}
    >
      <section aria-labelledby="workshop-catalog-heading" className="space-y-4">
        <h2 id="workshop-catalog-heading" className="text-xl font-black cmm-text-primary">
          {WORKSHOP_CATALOG.length} {french ? "concepts d’ateliers" : "workshop concepts"}
        </h2>
        {!french && <p className="cmm-text-small cmm-text-secondary">The catalogue descriptions are currently available in French.</p>}
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {WORKSHOP_CATALOG.map((workshop) => (
            <li key={workshop.id} data-workshop-id={workshop.id}>
              <CmmCard tone="yellow" className="h-full space-y-3 p-4">
                <p className="cmm-text-caption font-bold cmm-text-secondary">{workshop.id} · {workshop.status === "in_preparation" ? (french ? "En préparation" : "In preparation") : (french ? "Concept" : "Concept")}</p>
                <div lang="fr" className="space-y-2">
                  <h3 className="font-bold cmm-text-primary">{workshop.title}</h3>
                  <p className="cmm-text-small cmm-text-secondary">{workshop.audience}</p>
                  <p className="cmm-text-body">{workshop.principle}</p>
                </div>
                <DigitalSupport support={workshop.digitalSupport} french={french} />
              </CmmCard>
            </li>
          ))}
        </ol>
      </section>
    </LearnRubricShell>
  );
}
