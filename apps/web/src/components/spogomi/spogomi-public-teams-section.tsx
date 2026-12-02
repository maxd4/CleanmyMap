"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CmmCard } from "@/components/ui/cmm-card";
import { SpogomiTeamJoinButton } from "@/components/spogomi/spogomi-team-join-button";
import { SpogomiTeamRefereeSlot } from "@/components/spogomi/spogomi-team-referee-slot";
import { isPublicTeamCapacityReached, prioritizeLinkedPublicTeam, verifiedPublicIdentityTeam } from "@/lib/spogomi/public-team-priority";
import { buildSpogomiEventSignInHref } from "@/lib/spogomi/navigation-intent";

type Team = {
  id: string; divisionId: string; divisionType: "casual" | "world_cup"; teamNumber: number;
  publicName: string; compositionState: string; refereeStatus?: "to_assign" | "pending_validation" | "assigned" | "unavailable";
  availablePlaces: number | null;
};
type IdentityPayload = { state?: string; team?: { teamId?: string; divisionId?: string | null } | null };

export function SpogomiPublicTeamsSection(props: {
  eventId: string; eventSlug: string; lifecycle: string; teams: Team[]; divisionId: string | null;
  divisionType: "casual" | "world_cup" | undefined; teamCapacityLimit: number | null; refereeHref: string;
  teamSelectionEnabled?: boolean; applicationOpen?: boolean;
}) {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const [identity, setIdentity] = useState<{ key: string; teamId: string; divisionId: string } | null>(null);
  const identityKey = `${props.eventId}:${userId ?? ""}`;

  useEffect(() => {
    let active = true;
    if (!isLoaded || !isSignedIn || !userId) return () => { active = false; };
    const load = async () => {
      try {
        const response = await fetch(`/api/spogomi/events/${encodeURIComponent(props.eventId)}/identity-link`, { cache: "no-store" });
        if (!response.ok) throw new Error("Identity unavailable");
        const payload: IdentityPayload = await response.json();
        const verifiedTeam = verifiedPublicIdentityTeam(payload);
        if (!active || !verifiedTeam) return;
        setIdentity({ key: identityKey, ...verifiedTeam });
      } catch {
        if (active) setIdentity(null);
      }
    };
    const timer = window.setTimeout(() => { void load(); }, 0);
    const refresh = (event: Event) => {
      const eventId = (event as CustomEvent<{ eventId?: string }>).detail?.eventId;
      if (eventId && eventId !== props.eventId) return;
      setIdentity(null); void load();
    };
    window.addEventListener("spogomi:identity-state-updated", refresh);
    return () => { active = false; window.clearTimeout(timer); window.removeEventListener("spogomi:identity-state-updated", refresh); };
  }, [identityKey, isLoaded, isSignedIn, props.eventId, userId]);

  const ordered = useMemo(() => prioritizeLinkedPublicTeam({
    teams: props.teams, divisionId: props.divisionId, identityVerified: identity?.key === identityKey,
    identityTeam: identity ? { teamId: identity.teamId, divisionId: identity.divisionId } : null,
  }), [identity, identityKey, props.divisionId, props.teams]);
  const openTeams = ordered.teams.filter((team) => team.id !== ordered.myTeamId && team.availablePlaces !== null && team.availablePlaces > 0);
  const capacityReached = isPublicTeamCapacityReached(props.divisionType, props.teamCapacityLimit, props.teams.length);
  const closed = props.lifecycle === "finished" || props.lifecycle === "cancelled";

  return <div id="spogomi-team-list" className="space-y-4">
    {props.divisionType === "world_cup" && props.teamSelectionEnabled ? <CmmCard tone="emerald" variant="outlined" className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div><h3 className="font-bold text-emerald-950">Candidature collective World Cup</h3><p className="cmm-text-small text-slate-700">{props.applicationOpen ? "La période est ouverte pour une équipe de trois." : "Les candidatures sont momentanément fermées. Consultez le statut de votre dossier."}</p></div>
      <Link className="inline-flex min-h-11 items-center rounded-lg px-3 font-bold text-emerald-900 underline" href="#team-application">{props.applicationOpen ? "Déposer une candidature" : "Suivre le parcours"}</Link>
    </CmmCard> : null}
    {capacityReached ? <CmmCard tone="amber" variant="outlined" className="space-y-2 p-4" aria-label="Capacité World Cup atteinte">
      <h3 className="font-bold text-amber-950">Capacité World Cup atteinte</h3>
      <p className="cmm-text-body">Cette édition a atteint sa capacité de {props.teamCapacityLimit} équipes World Cup. Vous pouvez rejoindre une équipe incomplète ou proposer votre candidature comme arbitre.</p>
      <div className="flex flex-wrap gap-4 text-sm font-bold"><a className="inline-flex min-h-11 items-center text-emerald-800 underline" href="#spogomi-team-list">Voir les équipes avec des places</a><Link className="inline-flex min-h-11 items-center text-emerald-800 underline" href={props.refereeHref}>Candidater comme arbitre</Link></div>
    </CmmCard> : null}
    {openTeams.length ? <nav aria-label="Équipes avec des places disponibles" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <h3 className="font-bold text-emerald-950">Équipes à rejoindre</h3>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">{openTeams.map((team) => <li key={team.id}><a className="font-semibold text-emerald-900 underline" href={`#team-${encodeURIComponent(team.id)}`}>{team.publicName} · {team.availablePlaces} {team.availablePlaces === 1 ? "place" : "places"}</a></li>)}</ul>
    </nav> : null}
    {ordered.teams.length ? <div className="grid gap-3 sm:grid-cols-2">{ordered.teams.map((team) => {
      const mine = team.id === ordered.myTeamId;
      return <CmmCard key={team.id} as="article" tone={mine ? "amber" : "emerald"} variant={mine ? "elevated" : "glass"} className={`space-y-2 p-3 ${mine ? "ring-2 ring-amber-400" : ""}`} ariaLabel={mine ? `Mon équipe : ${team.publicName}` : undefined}>
        <div id={`team-${encodeURIComponent(team.id)}`} className="scroll-mt-24">
          {mine ? <p className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-sm font-black text-amber-950">Mon équipe</p> : null}
          <p className="cmm-text-small mt-1 font-black uppercase tracking-wide text-emerald-800">{team.divisionType === "world_cup" ? "World Cup · 3 compétiteurs" : "Casual"}</p>
          <p className="font-bold text-slate-900">{team.publicName}</p><p className="cmm-text-small mt-1 text-slate-600">Équipe {team.teamNumber}</p>
          {team.availablePlaces !== null ? <p className="cmm-text-small font-semibold text-emerald-900">{team.availablePlaces} place{team.availablePlaces === 1 ? "" : "s"} disponible{team.availablePlaces === 1 ? "" : "s"}</p> : <p className="cmm-text-small text-slate-600">Places disponibles : information indisponible</p>}
          <SpogomiTeamRefereeSlot teamName={team.publicName} divisionType={team.divisionType} status={team.refereeStatus ?? "to_assign"} showIdentity={false} />
          <p className="cmm-text-small text-slate-600">L’arbitre référent est distinct des compétiteurs.</p>
          {!mine ? <div className="mt-3">{closed ? <p className="cmm-text-small font-bold text-slate-700">Participation clôturée · composition publique</p> : <SpogomiTeamJoinButton eventId={props.eventId} teamId={team.id} availablePlaces={team.availablePlaces} signInHref={buildSpogomiEventSignInHref(props.eventSlug, { focus: "team", division: team.divisionType })} />}</div> : null}
        </div>
      </CmmCard>;
    })}</div> : <p className="rounded-xl border border-dashed border-emerald-200 p-4 text-sm text-slate-600">La composition publique n’est pas encore disponible.</p>}
  </div>;
}
