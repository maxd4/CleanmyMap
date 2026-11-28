"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import { useInViewOnce } from "@/components/ui/use-in-view-once";
import type { QuizSentrainerEntryState } from "@/lib/learning/quiz/quiz-entry-state";
import type { EnvironmentalQuizProps } from "@/components/learn/quiz/environmental-quiz";

const DeferredLearnArtworkAccordionComponent = dynamic(
  () =>
    import("@/components/learn/learn-ressources-client").then(
      (module) => module.LearnArtworkAccordion,
    ),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true" className="rounded-xl border border-amber-200 p-4 cmm-text-body">Chargement / Loading…</div>
    ),
  },
);

const DeferredLearnVulgarisationMagnitudeComparatorComponent = dynamic(
  () =>
    import("@/components/learn/learn-vulgarisation-magnitude-comparator").then(
      (module) => module.LearnVulgarisationMagnitudeComparator,
    ),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true" className="rounded-xl border border-amber-200 p-4 cmm-text-body">Chargement / Loading…</div>
    ),
  },
);

const DeferredImpactOrderOfMagnitudeSectionComponent = dynamic(
  () =>
    import("@/components/learn/impact-order-of-magnitude").then(
      (module) => module.ImpactOrderOfMagnitudeSection,
    ),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true" className="rounded-xl border border-amber-200 p-4 cmm-text-body">Chargement / Loading…</div>
    ),
  },
);

const DeferredGIECContentComponent = dynamic(
  () => import("@/components/learn/giac-content").then((module) => module.GIECContent),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true" className="rounded-xl border border-amber-200 p-4 cmm-text-body">Chargement / Loading…</div>
    ),
  },
);

const DeferredPlanetaryBoundariesInteractiveComponent = dynamic(
  () =>
    import("@/components/learn/planetary-boundaries").then(
      (module) => module.PlanetaryBoundariesInteractive,
    ),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true" className="rounded-xl border border-amber-200 p-4 cmm-text-body">Chargement / Loading…</div>
    ),
  },
);

const DeferredSustainableGoalsInteractiveComponent = dynamic(
  () =>
    import("@/components/learn/sustainable-goals").then(
      (module) => module.SustainableGoalsInteractive,
    ),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-busy="true" className="rounded-xl border border-amber-200 p-4 cmm-text-body">Chargement / Loading…</div>
    ),
  },
);

const DeferredEnvironmentalQuizComponent = dynamic<EnvironmentalQuizProps>(
  () => import("@/components/learn/quiz/environmental-quiz").then((module) => module.EnvironmentalQuiz),
  {
    ssr: false,
    loading: () => (
      <p role="status" aria-busy="true" className="rounded-xl border border-[color:var(--border-default)] p-4 cmm-text-secondary">Chargement du quiz…</p>
    ),
  },
);

function DeferredLoadingShell({
  accent,
  message,
  heightClassName,
}: {
  accent: "amber" | "violet";
  message: string;
  heightClassName: string;
}) {
  const borderClassName = accent === "violet" ? "border-violet-200/70" : "border-amber-200/70";
  const pulseClassName = accent === "violet" ? "border-violet-500/20" : "border-amber-500/20";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        "flex items-center justify-center rounded-[2rem] border bg-white/80",
        borderClassName,
        heightClassName,
      )}
    >
      <div className="space-y-3 text-center">
        <div className={cn("mx-auto h-12 w-12 animate-pulse rounded-full border-2", pulseClassName)} />
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-500">{message}</p>
      </div>
    </div>
  );
}

function DeferredSection({
  children,
  fallback,
  className,
  rootMargin = "260px 0px",
}: {
  children: ReactNode;
  fallback: ReactNode;
  className?: string;
  rootMargin?: string;
}) {
  const { ref, isInView } = useInViewOnce<HTMLDivElement>({
    rootMargin,
  });

  return (
    <div ref={ref} className={className}>
      {isInView ? children : fallback}
    </div>
  );
}

function getDeferredMessage(locale?: LearnLocale) {
  return locale === "en" ? "Loading the deep dive" : "Chargement de l'approfondissement";
}

function getQuizDeferredMessage(locale?: LearnLocale) {
  return locale === "en"
    ? "The quiz activates as you approach the section."
    : "Le quiz s'active à l'approche de la section.";
}

export function DeferredLearnArtworkAccordion({ locale }: { locale: LearnLocale }) {
  const message = locale === "en" ? "Loading the resources" : "Chargement des ressources";

  return (
    <DeferredSection
      rootMargin="300px 0px"
      fallback={
        <DeferredLoadingShell
          accent="amber"
          message={message}
          heightClassName="min-h-20 p-4"
        />
      }
    >
      <DeferredLearnArtworkAccordionComponent locale={locale} defaultOpen />
    </DeferredSection>
  );
}

export function DeferredLearnVulgarisationMagnitudeComparator({
  className,
  locale,
}: {
  className?: string;
  locale?: LearnLocale;
}) {
  return (
    <DeferredSection
      className={className}
      rootMargin="300px 0px"
      fallback={
        <DeferredLoadingShell
          accent="amber"
          message={getDeferredMessage(locale)}
          heightClassName="min-h-20 p-4"
        />
      }
    >
      <DeferredLearnVulgarisationMagnitudeComparatorComponent className={className} />
    </DeferredSection>
  );
}

export function DeferredImpactOrderOfMagnitudeSection({ locale }: { locale?: LearnLocale }) {
  return (
    <DeferredSection
      rootMargin="300px 0px"
      fallback={
        <DeferredLoadingShell
          accent="amber"
          message={getDeferredMessage(locale)}
          heightClassName="min-h-20 p-4"
        />
      }
    >
      <DeferredImpactOrderOfMagnitudeSectionComponent />
    </DeferredSection>
  );
}

export function DeferredGIECContent({ locale }: { locale?: LearnLocale }) {
  return (
    <DeferredSection
      rootMargin="300px 0px"
      fallback={
        <DeferredLoadingShell
          accent="amber"
          message={getDeferredMessage(locale)}
          heightClassName="min-h-20 p-4"
        />
      }
    >
      <DeferredGIECContentComponent />
    </DeferredSection>
  );
}

export function DeferredPlanetaryBoundariesInteractive({ locale }: { locale?: LearnLocale }) {
  return (
    <DeferredSection
      rootMargin="320px 0px"
      fallback={
        <DeferredLoadingShell
          accent="violet"
          message={getDeferredMessage(locale)}
          heightClassName="min-h-20 p-4"
        />
      }
    >
      <DeferredPlanetaryBoundariesInteractiveComponent />
    </DeferredSection>
  );
}

export function DeferredSustainableGoalsInteractive({ locale }: { locale?: LearnLocale }) {
  return (
    <DeferredSection
      rootMargin="320px 0px"
      fallback={
        <DeferredLoadingShell
          accent="violet"
          message={getDeferredMessage(locale)}
          heightClassName="min-h-20 p-4"
        />
      }
    >
      <DeferredSustainableGoalsInteractiveComponent />
    </DeferredSection>
  );
}

type DeferredEnvironmentalQuizProps = QuizSentrainerEntryState & {
  locale?: LearnLocale;
};

export function DeferredEnvironmentalQuiz({
  locale,
  initialAccessType,
  initialCollectiveMode,
  initialDemoMode,
  initialSchoolLevel,
  initialSchoolFormat,
  initialSchoolTrack,
}: DeferredEnvironmentalQuizProps) {
  const { ref, isInView } = useInViewOnce<HTMLDivElement>({
    rootMargin: "240px 0px",
  });

  return (
    <div ref={ref} className="min-w-0">
      {isInView ? (
        <DeferredEnvironmentalQuizComponent
          initialAccessType={initialAccessType}
          initialCollectiveMode={initialCollectiveMode}
          initialDemoMode={initialDemoMode}
          initialSchoolLevel={initialSchoolLevel}
          initialSchoolFormat={initialSchoolFormat}
          initialSchoolTrack={initialSchoolTrack}
        />
      ) : (
        <DeferredLoadingShell
          accent="amber"
          message={getQuizDeferredMessage(locale)}
          heightClassName="min-h-20 p-4"
        />
      )}
    </div>
  );
}
