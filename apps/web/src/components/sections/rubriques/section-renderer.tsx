"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import {
  type VisibleFinalizedSectionId,
  type SectionRubriqueDefinition,
} from "@/lib/sections-registry";
import { PendingSection } from "./shared";
import { CmmSectionGroup } from "@/components/ui/cmm-section";
import type { FeedbackSectionProps } from "./feedback/feedback-section.shared";
import type { PublicSectionInitialData } from "@/lib/sections/public-section-snapshot-contract";

type SectionRendererProps = {
  section: SectionRubriqueDefinition;
  publicInitialData?: PublicSectionInitialData;
  initialSearchParams?: FeedbackSectionProps["initialSearchParams"];
};

const FeedbackSection = dynamic<FeedbackSectionProps>(() =>
  import("./feedback").then((module) => module.FeedbackSection),
);
const GamificationSection = dynamic(() =>
  import("./gamification").then((module) => module.GamificationSection),
);
const LeaderboardSection = dynamic(() =>
  import("./leaderboard").then((module) => module.LeaderboardSection),
);
const AnnuaireSection = dynamic(() =>
  import("./annuaire").then((module) => module.AnnuaireSection),
);
const ElusSection = dynamic(() =>
  import("./elus-section").then((module) => module.ElusSection),
);
const FundingSection = dynamic(() =>
  import("./funding-section").then((module) => module.FundingSection),
);
const OpenDataSection = dynamic(() =>
  import("./open-data-section").then((module) => module.OpenDataSection),
);
const TrashSpotterSection = dynamic(() =>
  import("./trash-spotter-section").then((module) => module.TrashSpotterSection),
);
const RecyclingSection = dynamic(() =>
  import("./recycling-section").then((module) => module.RecyclingSection),
);
const CompostSection = dynamic(() =>
  import("./compost").then((module) => module.CompostSection),
);
const ClimateSection = dynamic(() =>
  import("./climate").then((module) => module.ClimateSection),
);
const CompareSection = dynamic(() =>
  import("./compare-section").then((module) => module.CompareSection),
);
const JoinFormSection = dynamic(() =>
  import("./rejoindre-une-action/rejoindre-un-formulaire-section").then((module) => module.JoinActionSection),
);
const ConnectSection = dynamic(() =>
  import("./connect-section").then((module) => module.ConnectSection),
);

export const FINALIZED_SECTION_RENDERERS = {
  feedback: (_fundingOnParticipeUrl, _publicInitialData, initialSearchParams) => (
    <FeedbackSection
      key={JSON.stringify(initialSearchParams ?? {})}
      initialSearchParams={initialSearchParams}
    />
  ),
  gamification: () => <GamificationSection />,
  leaderboard: () => <LeaderboardSection />,
  annuaire: (_fundingOnParticipeUrl, _initialData, initialSearchParams) => (
    <AnnuaireSection initialTab={initialSearchParams?.tab} />
  ),
  "open-data": () => (
    <CmmSectionGroup><OpenDataSection /></CmmSectionGroup>
  ),
  funding: () => <FundingSection />,
  "trash-spotter": () => <TrashSpotterSection />,
  "rejoindre-une-action": () => <JoinFormSection />,
  recycling: (_fundingOnParticipeUrl, initialData) => (
    <RecyclingSection initialData={initialData?.recycling} />
  ),
  compost: () => <CompostSection />,
  climate: (_fundingOnParticipeUrl, initialData) => (
    <CmmSectionGroup>
      <ClimateSection initialData={initialData?.climate} />
      <div className="space-y-6">
        <h3 className="px-4 text-[11px] font-black uppercase tracking-[0.3em] text-slate-500">
          Comparaison territoriale intégrée
        </h3>
        <CompareSection />
      </div>
    </CmmSectionGroup>
  ),
  messagerie: () => <ConnectSection defaultTab="discussions" />,
  elus: () => <ElusSection />,
} satisfies Record<
  VisibleFinalizedSectionId,
  (
    fundingOnParticipeUrl?: string,
    publicInitialData?: PublicSectionInitialData,
    initialSearchParams?: FeedbackSectionProps["initialSearchParams"],
  ) => ReactNode
>;

export function SectionRenderer({
  section,
  publicInitialData,
  initialSearchParams,
}: SectionRendererProps) {
  if (section.implementation === "pending") {
    return (
      <PendingSection
        label={section.label}
        description={section.description}
        note={section.pendingNote}
      />
    );
  }

  const renderSection =
    FINALIZED_SECTION_RENDERERS[section.id as VisibleFinalizedSectionId];

  return <>{renderSection(undefined, publicInitialData, initialSearchParams)}</>;
}
