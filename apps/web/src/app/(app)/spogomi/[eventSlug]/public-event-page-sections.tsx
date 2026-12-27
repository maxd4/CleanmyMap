import Link from "next/link";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { SpogomiPublicRouteMap } from "@/components/spogomi/spogomi-public-route-map";
import { SpogomiIdentityLinkCard } from "@/components/spogomi/spogomi-identity-link-card";
import { SpogomiVolunteerContributionsCard } from "@/components/spogomi/spogomi-volunteer-contributions-card";
import { SpogomiPublicResults } from "@/components/spogomi/spogomi-public-results";
import { SpogomiPhotoGallery } from "@/components/spogomi/spogomi-photo-gallery";
import { SpogomiPublicTeamsSection } from "@/components/spogomi/spogomi-public-teams-section";
import { SpogomiTeamApplicationCard } from "@/components/spogomi/spogomi-team-application-card";
import { SpogomiAdmissionRequestCard } from "@/components/spogomi/spogomi-admission-request-card";
import { SpogomiVolunteerHelpProposalForm } from "@/components/spogomi/spogomi-volunteer-help-proposal-form";
import { SpogomiPracticalInformation } from "@/components/spogomi/spogomi-practical-information";
import { SpogomiRefereeApplicationCard } from "@/components/spogomi/spogomi-referee-application-card";
import { isSpogomiCachanDemoEvent } from "@/lib/spogomi/demo-scenario";
import type { SpogomiPublicEvent } from "@/lib/spogomi/public-service";
import type { SpogomiEventFocus } from "@/lib/spogomi/navigation-intent";
import type { SpogomiTeamSelectionConfig } from "@/lib/spogomi/team-selection-service";
import type { loadSpogomiEventJourney } from "@/lib/spogomi/event-journey-service";

type Event = SpogomiPublicEvent;
type Division = Event["divisions"][number];
type Journey = Awaited<ReturnType<typeof loadSpogomiEventJourney>>;
type SignInHrefFor = (focus: SpogomiEventFocus) => string;

type InformationProps = {
  event: Event;
  lifecycleLabel: string;
  registrationLabel: string;
  resultsLabel: string;
};

export function SpogomiEventInformation({ event, lifecycleLabel, registrationLabel, resultsLabel }: InformationProps) {
  return (
    <section id="spogomi-tab-information" className="scroll-mt-6 space-y-6" aria-labelledby="spogomi-tab-information-title">
      <h2 id="spogomi-tab-information-title" className="sr-only">Informations de l’édition</h2>
      <SpogomiPracticalInformation startsAt={event.startsAt} endsAt={event.endsAt} officialTimezone={event.officialTimezone} locationLabel={event.locationLabel} lifecycleLabel={lifecycleLabel} registrationLabel={registrationLabel} resultsLabel={resultsLabel} practicalInformation={event.practicalInformation} />
      <CmmCard tone="emerald" variant="glass" className="space-y-3 p-5">
        {event.actionHref ? <CmmButton href={event.actionHref} tone="primary" size="sm" variant="pill">Voir l’action CleanMyMap associée</CmmButton> : <p className="text-sm text-slate-600">L’action CleanMyMap associée n’est pas publiée dans cette vue.</p>}
        <CmmButton href="/sections/messagerie?tab=discussions&channel=community" tone="secondary" size="sm" variant="pill">Accéder aux discussions de l’événement</CmmButton>
        <p className="cmm-text-small text-slate-700">Ce salon est une discussion communautaire. Le règlement et les résultats officiels sont ceux publiés par l’organisateur habilité.</p>
      </CmmCard>
      {event.organizer ? <OrganizerCard event={event} /> : null}
    </section>
  );
}

function OrganizerCard({ event }: { event: Event }) {
  const organizer = event.organizer;
  if (!organizer) return null;
  return (
    <CmmCard tone="slate" variant="glass" className="space-y-3 p-5">
      <div>
        <h2 className="text-xl font-black text-slate-950">Organisateur de l’édition</h2>
        <p className="cmm-text-body mt-1">Cette visibilité décrit le rôle dans cette édition ; elle ne constitue pas une annonce de partenariat officiel avec CleanMyMap.</p>
      </div>
      <dl className="grid gap-2 text-sm text-slate-700">
        <div><dt className="font-bold text-slate-950">Structure vérifiée</dt><dd>{organizer.verifiedName}</dd></div>
        <div><dt className="font-bold text-slate-950">Rôle</dt><dd>Organisateur local de l’édition</dd></div>
        {organizer.territory ? <div><dt className="font-bold text-slate-950">Territoire</dt><dd>{organizer.territory}</dd></div> : null}
      </dl>
      {organizer.officialSiteUrl ? <a href={organizer.officialSiteUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold text-emerald-800 hover:underline" aria-describedby="cmm-new-tab-hint">Site officiel validé</a> : null}
      {organizer.partnerProfileHref ? <Link href={organizer.partnerProfileHref} className="inline-flex min-h-11 items-center font-bold text-emerald-800 hover:underline">Voir la fiche partenaire dans l’Annuaire</Link> : null}
    </CmmCard>
  );
}

type PublicContentProps = {
  event: Event;
  selectedDivision: Division | null;
  selectedDivisionType: Division["type"] | undefined;
  visibleTeams: Event["teams"];
  teamSelectionEnabled: boolean;
  activeTab: string;
};

export function SpogomiEventPublicContent({ event, selectedDivision, selectedDivisionType, visibleTeams, teamSelectionEnabled, activeTab }: PublicContentProps) {
  return (
    <>
      <section id="spogomi-tab-teams" className="scroll-mt-6" aria-labelledby="spogomi-tab-teams-title">
        <div id="spogomi-teams" aria-hidden="true" />
        <CmmCard tone="emerald" variant="glass" className="space-y-4 p-5">
          <h2 id="spogomi-tab-teams-title" className="sr-only">Équipes</h2>
          <div><h2 className="text-xl font-black text-emerald-950">Équipes</h2><p className="cmm-text-body mt-1 text-slate-900">Seuls les noms publics d’équipe sont affichés. Le roster nominatif reste privé.</p></div>
          <SpogomiPublicTeamsSection eventId={event.id} eventSlug={event.slug} lifecycle={event.lifecycle} teams={visibleTeams} divisionId={selectedDivision?.id ?? null} divisionType={selectedDivisionType} teamCapacityLimit={selectedDivision?.teamCapacityLimit ?? null} refereeHref={`/spogomi/${encodeURIComponent(event.slug)}#spogomi-referee-application`} teamSelectionEnabled={teamSelectionEnabled} applicationOpen={selectedDivision?.registrationStatus === "open"} />
        </CmmCard>
      </section>
      <section id="spogomi-tab-rankings" className="scroll-mt-6" aria-labelledby="spogomi-tab-rankings-title">
        <h2 id="spogomi-tab-rankings-title" className="sr-only">Classements</h2>
        <div id="spogomi-public-results"><SpogomiPublicResults eventSlug={event.slug} initial={event.results} initialDivisionId={selectedDivision?.id} active={activeTab === "rankings"} /></div>
      </section>
      <PublishedRoutes event={event} />
      <SpogomiPhotoGallery photos={event.gallery} />
    </>
  );
}

function PublishedRoutes({ event }: { event: Event }) {
  const routes = event.routes ?? (event.route ? [event.route] : []);
  if (!routes.length) {
    return (
      <section id="spogomi-tab-information-route" className="scroll-mt-6" aria-labelledby="spogomi-route-title">
        <CmmCard tone="slate" variant="glass" className="border-dashed p-5">
          <p id="spogomi-route-title" className="font-bold text-slate-900">Aucun parcours officiel publié.</p>
        </CmmCard>
      </section>
    );
  }
  return (
    <section id="spogomi-tab-information-route" className="scroll-mt-6" aria-labelledby="spogomi-route-title">
      <div className="grid gap-4 lg:grid-cols-2">
        {routes.map((route) => {
          const division = event.divisions.find((candidate) => candidate.id === route.divisionId);
          const divisionLabel = division ? (division.type === "world_cup" ? "World Cup" : "Casual") : null;
          return (
            <CmmCard key={`${route.divisionId ?? "shared"}-${route.fileName}`} tone="amber" variant="glass" className="space-y-3 p-5">
              <h2 id={`spogomi-route-title-${route.divisionId ?? "shared"}`} className="text-xl font-black text-amber-950">Parcours prévu{divisionLabel ? ` · ${divisionLabel}` : " partagé"}</h2>
              <p className="cmm-text-body text-slate-900">{route.fileName} · {route.referenceDistanceKm} km calculés depuis la référence. Cette géométrie ne constitue pas une trace réellement parcourue.</p>
              <SpogomiPublicRouteMap coordinates={route.coordinates} />
            </CmmCard>
          );
        })}
      </div>
    </section>
  );
}

type AsideProps = {
  event: Event;
  requestedDivision: Division | null;
  selectedDivision: Division | null;
  selectedDivisionType: Division["type"] | undefined;
  teamSelectionConfig: SpogomiTeamSelectionConfig;
  userId: string | null;
  signInHrefFor: SignInHrefFor;
  journey: Journey;
};

export function SpogomiParticipationAside(props: AsideProps) {
  const { event, requestedDivision, selectedDivision, selectedDivisionType, teamSelectionConfig, userId, signInHrefFor, journey } = props;
  const isActive = event.lifecycle !== "finished" && event.lifecycle !== "cancelled";
  const demo = isSpogomiCachanDemoEvent(event);
  return (
    <aside className="space-y-4" aria-label="Participation et fonctionnalités">
      {isActive ? selectedDivisionType === "world_cup" && teamSelectionConfig.enabled ? (
        <SpogomiTeamApplicationCard eventId={event.id} divisions={event.divisions.filter((division) => division.type === "world_cup").map((division) => ({ id: division.id, label: "World Cup" }))} config={teamSelectionConfig} isAuthenticated={Boolean(userId)} signInHref={signInHrefFor("registration")} applicationOpen={selectedDivision?.registrationStatus === "open"} />
      ) : <div id="spogomi-sports-registration"><CmmCard tone="emerald" variant="glass" className="space-y-3 p-5"><SpogomiAdmissionRequestCard key={requestedDivision?.id ?? event.divisions[0]?.id ?? "no-division"} eventId={event.id} lifecycle={event.lifecycle} divisions={event.divisions} initialDivisionId={selectedDivision?.id} registrationReadinessReady={journey.registrationReadinessReady === true} initialQuizProofs={journey.quizProofs} initialQuizProofsOwnerId={userId} signInHref={signInHrefFor("registration")} /></CmmCard></div> : null}
      {isActive ? <div id="spogomi-referee-application"><SpogomiRefereeApplicationCard eventId={event.id} isAuthenticated={Boolean(userId)} divisions={event.divisions} initialDivisionId={selectedDivision?.id} signInHref={signInHrefFor("practical")} /></div> : null}
      {!demo && event.lifecycle === "upcoming" ? <VolunteerHelp eventId={event.id} signInHref={signInHrefFor("volunteer-help")} /> : null}
      <div id="spogomi-identity"><SpogomiIdentityLinkCard eventId={event.id} signInHref={signInHrefFor("identity")} /></div>
      <div id="spogomi-contributions"><SpogomiVolunteerContributionsCard eventId={event.id} signInHref={signInHrefFor("contributions")} /></div>
      <ParticipationPrinciples />
    </aside>
  );
}

function VolunteerHelp({ eventId, signInHref }: { eventId: string; signInHref: string }) {
  return (
    <section id="spogomi-volunteer-help" aria-labelledby="spogomi-volunteer-help-title" className="space-y-2">
      <p className="cmm-text-caption px-1 font-black uppercase tracking-[0.14em] text-amber-800">Démarche distincte</p>
      <CmmCard tone="amber" variant="glass" className="space-y-3 p-5"><SpogomiVolunteerHelpProposalForm eventId={eventId} signInHref={signInHref} /></CmmCard>
    </section>
  );
}

function ParticipationPrinciples() {
  const entries = [
    { title: "Classements indépendants", description: "Les points sportifs et le ratio de mégots utilisent des projections séparées." },
    { title: "Confidentialité", description: "Seuls les noms publics d’équipe et les résultats publiés sont visibles." },
    { title: "Participation", description: "La liaison à un compte et la confirmation de participation restent séparées du classement." },
  ];
  return entries.map(({ title, description }) => (
    <CmmCard key={title} tone="slate" variant="glass" className="space-y-2 p-4">
      <h2 className="font-black text-slate-900">{title}</h2><p className="cmm-text-body text-slate-900">{description}</p>
    </CmmCard>
  ));
}
