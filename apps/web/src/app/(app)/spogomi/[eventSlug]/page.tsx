import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { CmmCard } from "@/components/ui/cmm-card";
import { loadPublishedSpogomiEventBySlug } from "@/lib/spogomi/public-service";
import { buildPageMetadata } from "@/lib/metadata";
import { buildLegalContentReportHref } from "@/lib/legal-content-report/context";
import { isSpogomiCachanDemoEvent } from "@/lib/spogomi/demo-scenario";
import { SpogomiSyntheticDemoNotice } from "@/components/spogomi/spogomi-synthetic-demo-notice";
import { SpogomiEventJourneyPanel } from "@/components/spogomi/spogomi-event-journey-panel";
import { SpogomiEventPathChooser } from "@/components/spogomi/spogomi-event-path-chooser";
import { SpogomiPublicEventNavigation } from "@/components/spogomi/spogomi-public-event-navigation";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { loadSpogomiEventJourney } from "@/lib/spogomi/event-journey-service";
import { loadPublicSpogomiTeamSelectionConfig } from "@/lib/spogomi/team-selection-service";
import {
  buildSpogomiEventSignInHref,
  parseSpogomiEventIntent,
  type SpogomiEventFocus,
} from "@/lib/spogomi/navigation-intent";
import {
  SpogomiEventInformation,
  SpogomiEventPublicContent,
  SpogomiParticipationAside,
} from "./public-event-page-sections";

type Props = {
  params: Promise<{ eventSlug: string }>;
  searchParams?: Promise<{
    focus?: string | string[];
    division?: string | string[];
    tab?: string | string[];
  }>;
};

const lifecycleLabels = {
  upcoming: "À venir",
  in_progress: "En cours",
  cancelled: "Annulée",
  postponed: "Reportée",
  finished: "Terminée",
} as const;

const registrationLabels = {
  open: "Inscriptions ouvertes",
  capacity_reached: "Capacité atteinte",
  not_open: "Inscriptions non ouvertes",
  closed: "Inscriptions closes",
} as const;

const resultsLabels = {
  published: "Résultats publiés",
  certified: "Résultats certifiés",
  provisional: "Résultats provisoires",
  unavailable: "Résultats indisponibles",
} as const;

const modeLabels = {
  mixed: "Casual & World Cup — deux classements séparés",
  world_cup: "World Cup — équipes de trois",
  casual: "Casual — taille configurée pour l’événement",
} as const;

function safeRegulationReferenceHref(reference: string | null, isComplete: boolean) {
  if (!isComplete || !reference) return null;
  try {
    const source = new URL(reference);
    return source.protocol === "https:" && !source.username && !source.password ? source.href : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { eventSlug } = await params;
  const event = await loadPublishedSpogomiEventBySlug(eventSlug, undefined, { includeTeamAvailability: false }).catch(
    () => null,
  );
  if (!event) {
    return {
      title: "Compétition SPOGOMI indisponible",
      robots: { index: false, follow: false },
    };
  }
  return buildPageMetadata(`/spogomi/${encodeURIComponent(event.slug)}`, {
    title: event.name,
    description: `Informations publiques de la compétition SPOGOMI ${event.name}.`,
    robots: { index: true, follow: true },
  });
}

async function loadPublicEventPageModel(
  event: NonNullable<Awaited<ReturnType<typeof loadPublishedSpogomiEventBySlug>>>,
  intent: ReturnType<typeof parseSpogomiEventIntent>,
) {
  const requestedDivision = event.divisions.find((division) => division.type === intent.division) ?? null;
  const selectedDivision = requestedDivision ?? event.divisions[0] ?? null;
  const selectedDivisionType = selectedDivision?.type;
  const visibleTeams = selectedDivisionType
    ? event.teams.filter((team) => team.divisionType === selectedDivisionType)
    : event.teams;
  const regulationReferenceHref = safeRegulationReferenceHref(
    selectedDivision?.regulationSourceReference ?? null,
    selectedDivision?.regulationStatus === "complete",
  );
  const regulationGuideAnchor = selectedDivisionType === "world_cup" ? "world-cup" : "casual";
  const signInHrefFor = (focus: SpogomiEventFocus) =>
    buildSpogomiEventSignInHref(event.slug, { focus, division: selectedDivisionType });
  const { userId } = await getSafeAuthSession();
  const disabledTeamSelection: Awaited<ReturnType<typeof loadPublicSpogomiTeamSelectionConfig>> = {
    enabled: false,
    maximumSelectedTeams: null,
    questions: [],
    revision: 0,
  };
  const teamSelectionConfig = selectedDivisionType === "world_cup"
    ? await loadPublicSpogomiTeamSelectionConfig(event.id).catch(() => disabledTeamSelection)
    : disabledTeamSelection;
  const signInHref = signInHrefFor("quiz");
  const journey = await loadSpogomiEventJourney({
    event,
    userId,
    selectedDivisionId: selectedDivision?.id ?? null,
    signInHref,
    signInHrefByStep: {
      quiz: signInHrefFor("quiz"),
      registration: signInHrefFor("registration"),
      admission: signInHrefFor("registration"),
      team_application: signInHrefFor("registration"),
      identity: signInHrefFor("identity"),
      team: signInHrefFor("team"),
      contributions: signInHrefFor("contributions"),
      attestations: signInHrefFor("attestations"),
    },
  });
  return {
    requestedDivision,
    selectedDivision,
    selectedDivisionType,
    visibleTeams,
    regulationReferenceHref,
    regulationGuideAnchor,
    signInHrefFor,
    userId,
    teamSelectionConfig,
    journey,
    lifecycleLabel: lifecycleLabels[event.lifecycle],
    registrationLabel: registrationLabels[event.registrationStatus],
    resultsLabel: resultsLabels[event.resultsStatus],
    modeLabel: modeLabels[event.mode],
  };
}

export default async function SpogomiPublicEventPage({
  params,
  searchParams,
}: Props) {
  const { eventSlug } = await params;
  const event = await loadPublishedSpogomiEventBySlug(eventSlug).catch(
    () => null,
  );
  if (!event) notFound();
  const intent = parseSpogomiEventIntent(await searchParams);
  const model = await loadPublicEventPageModel(event, intent);
  const {
    requestedDivision,
    selectedDivision,
    selectedDivisionType,
    visibleTeams,
    regulationReferenceHref,
    regulationGuideAnchor,
    signInHrefFor,
    userId,
    teamSelectionConfig,
    journey,
    lifecycleLabel,
    registrationLabel,
    resultsLabel,
    modeLabel,
  } = model;
  return (
    <main className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-emerald-50 px-4 py-10">
      <div className="cmm-page-width space-y-6">
        <Link href="/spogomi" className="inline-flex items-center gap-2 text-sm font-bold text-emerald-800 hover:underline">
          <ArrowLeft size={16} />
          Tous les événements SPOGOMI
        </Link>
        <SpogomiPublicEventNavigation
          baseHref={`/spogomi/${encodeURIComponent(event.slug)}`}
          name={event.name}
          locationLabel={event.locationLabel}
          startsAtLabel={new Intl.DateTimeFormat("fr-FR", {
            dateStyle: "long",
            timeStyle: "short",
            timeZone: event.officialTimezone,
          }).format(new Date(event.startsAt))}
          modeLabel={modeLabel}
          lifecycleLabel={lifecycleLabel}
          resultsLabel={resultsLabel}
          divisions={event.divisions}
          selectedDivisionType={selectedDivisionType}
          activeTab={intent.tab}
          keyFigures={[
            { label: "Formats", value: event.mode === "mixed" ? "Casual et World Cup" : event.mode === "world_cup" ? "World Cup" : "Casual" },
            { label: "Équipes publiées", value: String(visibleTeams.length) },
            { label: "Inscrits", value: String(event.divisions.find((division) => division.type === selectedDivisionType)?.registeredCount ?? 0) },
            { label: "Visibilité", value: resultsLabel },
          ]}
        />
        <Link
          href={buildLegalContentReportHref({
            contentPath: `/spogomi/${encodeURIComponent(event.slug)}`,
            contentType: "Événement SPOGOMI public",
            contentId: event.id,
          })}
          className="inline-flex min-h-9 items-center rounded-md text-sm font-semibold text-slate-600 underline decoration-slate-400 underline-offset-2 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
        >
          Signaler ce contenu
        </Link>
        {selectedDivision ? <CmmCard tone="emerald" variant="glass" className="space-y-3 p-5" aria-labelledby="spogomi-edition-regulation-title">
          <div>
            <h2 id="spogomi-edition-regulation-title" className="text-lg font-black text-emerald-950">Règlements et documents · {selectedDivisionType === "world_cup" ? "World Cup" : "Casual"}</h2>
            {regulationReferenceHref && selectedDivision.regulationVersion ? <p className="mt-1 text-sm text-slate-800">Règlement de cette division · version {selectedDivision.regulationVersion} · référence publiée par l’organisation.</p> : <p role="status" className="mt-1 text-sm font-semibold text-amber-900">Le règlement applicable à cette division n’est pas encore disponible publiquement.</p>}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {regulationReferenceHref ? <a href={regulationReferenceHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold text-emerald-900 underline decoration-2 underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" aria-describedby="cmm-new-tab-hint">Consulter le règlement publié · {selectedDivision.regulationVersion}</a> : null}
            <Link href={`/spogomi/reglements-documents?division=${regulationGuideAnchor}#${regulationGuideAnchor}`} className="inline-flex min-h-11 items-center font-bold text-emerald-900 underline decoration-2 underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">Guide général {selectedDivisionType === "world_cup" ? "World Cup" : "Casual"}</Link>
          </div>
        </CmmCard> : null}
        {isSpogomiCachanDemoEvent(event) ? <SpogomiSyntheticDemoNotice><p>Cette fiche publique éventuelle présente uniquement une simulation. Les résultats restent non officiels et la publication de chaque format dépend des contrôles de certification.</p></SpogomiSyntheticDemoNotice> : null}
        <section id="spogomi-tab-overview" className="scroll-mt-6 space-y-6" aria-labelledby="spogomi-tab-overview-title">
          <h2 id="spogomi-tab-overview-title" className="sr-only">Aperçu de l’édition</h2>
          <SpogomiEventPathChooser eventSlug={event.slug} isAuthenticated={Boolean(userId)} divisionTypes={event.divisions.map((division) => division.type)} selectedDivisionType={selectedDivisionType} teamSelectionEnabled={selectedDivisionType === "world_cup" && teamSelectionConfig.enabled} journey={journey} />
          <SpogomiEventJourneyPanel journey={journey} showAuthorizedSpaces={false} readOnly={event.lifecycle === "finished" || event.lifecycle === "cancelled"} />
        </section>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
          <div className="space-y-6">
            <SpogomiEventInformation event={event} lifecycleLabel={lifecycleLabel} registrationLabel={registrationLabel} resultsLabel={resultsLabel} />
            <SpogomiEventPublicContent event={event} selectedDivision={selectedDivision} selectedDivisionType={selectedDivisionType} visibleTeams={visibleTeams} teamSelectionEnabled={selectedDivisionType === "world_cup" && teamSelectionConfig.enabled} activeTab={intent.tab} />
          </div>
          <SpogomiParticipationAside event={event} requestedDivision={requestedDivision} selectedDivision={selectedDivision} selectedDivisionType={selectedDivisionType} teamSelectionConfig={teamSelectionConfig} userId={userId} signInHrefFor={signInHrefFor} journey={journey} />
        </div>
      </div>
    </main>
  );
}
