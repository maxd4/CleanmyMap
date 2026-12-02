"use client";

import { BookOpen, CalendarDays, ClipboardCheck, Eye, FileText, HandHelping, Leaf, Settings2, ShieldCheck, Trophy, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { PageHeader } from "@/components/ui/page-header";
import type { SpogomiCapability, SpogomiEventAccessRole } from "@/lib/spogomi/authorization";
import { SpogomiPreparationWorkspace, type SpogomiCompositionDraftControls, type SpogomiPreparationWorkspaceSection } from "./spogomi-preparation-workspace";
import { SpogomiObserverCockpitPanel } from "./spogomi-observer-cockpit-panel";
import { SpogomiResultReviewPanel } from "./spogomi-result-review-panel";
import { SpogomiAttendancePanel } from "./spogomi-attendance-panel";
import { SpogomiFieldOperationsPanel } from "./spogomi-field-operations-panel";
import { SpogomiClosureSummary } from "./spogomi-closure-summary";
import type { SpogomiFieldOperationsCapability } from "@/lib/spogomi/field-operations-service";
import { isSpogomiCachanDemoEvent } from "@/lib/spogomi/demo-scenario";
import { SpogomiSyntheticDemoNotice } from "./spogomi-synthetic-demo-notice";
import { SpogomiVolunteerHelpProposalsPanel } from "./spogomi-volunteer-help-proposals-panel";
import { SpogomiTeamApplicationsPanel } from "./spogomi-team-applications-panel";
import { SpogomiQuizInspectionPanel } from "./spogomi-quiz-inspection-panel";
import type { SpogomiQuizInspectionDivision } from "@/lib/spogomi/quiz-inspection-service";

type CockpitSection = "presentation" | "operations" | "help_proposals" | "quiz" | SpogomiPreparationWorkspaceSection;
type SpogomiReviewerRole = "observer" | "referee" | "checkin";
const preparationSections = new Set<SpogomiPreparationWorkspaceSection>(["teams", "attendance", "results", "arbitration", "bilan", "settings"]);

function isPreparationSection(section: CockpitSection): section is SpogomiPreparationWorkspaceSection {
  return preparationSections.has(section as SpogomiPreparationWorkspaceSection);
}

type CockpitEvent = {
  id: string;
  name: string;
  eventSlug: string | null;
  mode: string;
  state: string;
  startsAt: string;
  endsAt: string | null;
  compositionRevision?: number;
  officialTimezone?: string | null;
  publicVisibility: string;
};

const sectionLabels: Record<CockpitSection, string> = {
  presentation: "Présentation",
  teams: "Équipes",
  attendance: "Accueil et présences",
  results: "Résultats",
  arbitration: "Arbitrage",
  bilan: "Bilan",
  settings: "Paramètres",
  quiz: "Quiz",
  operations: "Opérations terrain",
  help_proposals: "Propositions d’aide",
};

const sectionIcons = {
  presentation: FileText,
  teams: Users,
  attendance: ClipboardCheck,
  results: Trophy,
  arbitration: ShieldCheck,
  bilan: Leaf,
  settings: Settings2,
  quiz: BookOpen,
  operations: ClipboardCheck,
  help_proposals: HandHelping,
} satisfies Record<CockpitSection, typeof FileText>;

function dateLabel(value: string | null, timeZone: string | null | undefined): string {
  if (!value) return "Non renseignée";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: timeZone || "Europe/Paris" }).format(new Date(value));
}

function modeLabel(value: string): string {
  if (value === "world_cup") return "World Cup";
  if (value === "mixed") return "Casual & World Cup";
  return "Casual";
}

const fieldCapabilityLabels: Record<SpogomiFieldOperationsCapability, string> = {
  timing: "chronométrage",
  arrival: "accueil et arrivée",
  weighing: "pesée",
  measurement_entry: "saisie des mesures",
  arbitration: "arbitrage",
  certification: "certification",
};
const eventRoleLabels: Record<SpogomiEventAccessRole, string> = {
  organizer: "Organisateur",
  referee: "Arbitre habilité",
  checkin: "Accueil habilité",
  observer: "Observateur habilité",
  participant: "Participant lié",
};

function accessLabel(role: SpogomiEventAccessRole | null, fieldCapabilities: readonly SpogomiFieldOperationsCapability[]): string {
  const roleLabel = role ? eventRoleLabels[role] : null;
  const fieldLabel = fieldCapabilities.length
    ? `Habilitation terrain : ${fieldCapabilities.map((capability) => fieldCapabilityLabels[capability]).join(", ")}`
    : null;
  if (roleLabel && fieldLabel) return `${roleLabel} · ${fieldLabel}`;
  if (roleLabel) return roleLabel;
  if (fieldLabel) return fieldLabel;
  return "Accès événementiel limité";
}

function buildCockpitSections(organizer: boolean, proposalManager: boolean, reviewerRoles: ReadonlySet<SpogomiReviewerRole>, hasFieldOperations: boolean, eventState: string): CockpitSection[] {
  const next = new Set<CockpitSection>(["presentation"]);
  const fieldFinished = ["judging", "certified", "archived"].includes(eventState);
  if (organizer) {
    const organizerSections: CockpitSection[] = fieldFinished
      ? ["teams", "results", "arbitration", "bilan", "quiz", "settings"]
      : ["teams", "attendance", "operations", "results", "arbitration", "bilan", "quiz", "settings"];
    for (const section of organizerSections) next.add(section);
  }
  if (proposalManager) next.add("help_proposals");
  else {
    if (reviewerRoles.has("checkin") && !fieldFinished) next.add("attendance");
    if (reviewerRoles.has("referee")) {
      next.add("results");
      next.add("arbitration");
    }
    if (reviewerRoles.has("observer")) {
      next.add("teams");
      next.add("results");
    }
  }
  if (hasFieldOperations && !fieldFinished) next.add("operations");
  return [...next];
}

function CockpitNavigation({ sections, activeSection, onSelectSection }: { sections: CockpitSection[]; activeSection: CockpitSection; onSelectSection: (section: CockpitSection) => void }) {
  return <nav aria-label="Sections de l’espace événementiel" className="sticky top-2 z-10 overflow-x-auto rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-sm backdrop-blur"><ul className="flex min-w-max gap-2">{sections.map((section) => { const Icon = sectionIcons[section]; return <li key={section}><a href={`#${section}`} aria-current={activeSection === section ? "page" : undefined} onClick={(event) => { event.preventDefault(); onSelectSection(section); }} className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm font-black transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${activeSection === section ? "bg-emerald-700 text-white" : "text-slate-800 hover:bg-emerald-50 hover:text-emerald-900"}`}><Icon size={16} aria-hidden="true" />{sectionLabels[section]}</a></li>; })}</ul></nav>;
}

type CockpitSectionProps = { section: CockpitSection; activeSection: CockpitSection; event: CockpitEvent; organizer: boolean; referee: boolean; showAdminTeamJoinRequests: boolean; fieldCapabilities: readonly SpogomiFieldOperationsCapability[]; lifecycleRole: boolean; quizInspection?: readonly SpogomiQuizInspectionDivision[] };

function cockpitWorkspaceSection(props: CockpitSectionProps, title: string, content: ReactNode) {
  return <section id={props.section} hidden={props.activeSection !== props.section} aria-labelledby={`spogomi-${props.section}-title`}><h2 id={`spogomi-${props.section}-title`} className="sr-only">{title}</h2>{props.activeSection === props.section ? content : null}</section>;
}

function CockpitSectionView(props: CockpitSectionProps) {
  switch (props.section) {
    case "presentation": return <section id="presentation" hidden={props.activeSection !== props.section} aria-labelledby="spogomi-presentation-title"><CmmCard tone="slate" variant="glass" className="space-y-3 p-5"><h2 id="spogomi-presentation-title" className="cmm-text-h3">Présentation</h2><dl className="grid gap-3 text-sm text-slate-800 sm:grid-cols-2"><div><dt className="font-bold">Statut</dt><dd>{props.event.state}</dd></div><div><dt className="font-bold">Mode</dt><dd>{modeLabel(props.event.mode)}</dd></div><div><dt className="font-bold">Début</dt><dd>{dateLabel(props.event.startsAt, props.event.officialTimezone)}</dd></div><div><dt className="font-bold">Fin</dt><dd>{dateLabel(props.event.endsAt, props.event.officialTimezone)}</dd></div></dl>{props.event.eventSlug && props.event.publicVisibility === "published" ? <a className="inline-flex min-h-11 items-center gap-2 font-black text-emerald-800 hover:underline" href={`/spogomi/${encodeURIComponent(props.event.eventSlug)}`}>Voir la fiche publique <Eye size={16} aria-hidden="true" /></a> : null}</CmmCard>{props.organizer ? <SpogomiClosureSummary eventId={props.event.id} eventState={props.event.state} compositionRevision={props.event.compositionRevision ?? 0} canManageLifecycle={props.lifecycleRole} /> : null}</section>;
    case "teams": return cockpitWorkspaceSection(props, "Équipes", props.organizer ? <SpogomiPreparationWorkspace eventId={props.event.id} section="teams" showHeader={false} /> : <SpogomiObserverCockpitPanel eventId={props.event.id} view="teams" />);
    case "attendance": return cockpitWorkspaceSection(props, "Accueil et présences", props.organizer ? <SpogomiPreparationWorkspace eventId={props.event.id} section="attendance" showHeader={false} /> : <SpogomiAttendancePanel eventId={props.event.id} />);
    case "operations": return cockpitWorkspaceSection(props, "Opérations terrain", <SpogomiFieldOperationsPanel eventId={props.event.id} capabilities={props.fieldCapabilities} />);
    case "results": return cockpitWorkspaceSection(props, "Résultats", props.organizer ? <SpogomiPreparationWorkspace eventId={props.event.id} section="results" showHeader={false} /> : <SpogomiObserverCockpitPanel eventId={props.event.id} view="results" />);
    case "arbitration": return cockpitWorkspaceSection(props, "Arbitrage", props.organizer ? <SpogomiPreparationWorkspace eventId={props.event.id} section="arbitration" showHeader={false} /> : <CmmCard tone="emerald" variant="glass" className="space-y-4 p-5"><SpogomiResultReviewPanel eventId={props.event.id} allowMutations={props.referee} allowDivisionSelection /></CmmCard>);
    case "bilan": return cockpitWorkspaceSection(props, "Bilan", <SpogomiPreparationWorkspace eventId={props.event.id} section="bilan" showHeader={false} />);
    case "settings": return cockpitWorkspaceSection(props, "Paramètres", <div className="space-y-5"><SpogomiTeamApplicationsPanel eventId={props.event.id} compositionRevision={props.event.compositionRevision ?? 0} /><SpogomiPreparationWorkspace eventId={props.event.id} section="settings" showHeader={false} showAdminTeamJoinRequests={props.showAdminTeamJoinRequests} /></div>);
    case "quiz": return cockpitWorkspaceSection(props, "Quiz", <SpogomiQuizInspectionPanel eventSlug={props.event.eventSlug ?? ""} divisions={props.quizInspection ?? []} />);
    case "help_proposals": return cockpitWorkspaceSection(props, "Propositions d’aide", <SpogomiVolunteerHelpProposalsPanel eventId={props.event.id} />);
  }
}

function OrganizerPreparationWorkspace({ props, onDraftStateChange }: { props: Omit<Parameters<typeof CockpitSectionView>[0], "section"> & { sections: CockpitSection[] }; onDraftStateChange: (controls: SpogomiCompositionDraftControls) => void }) {
  const activePreparationSection = isPreparationSection(props.activeSection) ? props.activeSection : "teams";
  const visible = isPreparationSection(props.activeSection);
  return <>
    {props.sections.filter(isPreparationSection).map((section) => <section key={section} id={section} hidden={props.activeSection !== section} aria-labelledby={`spogomi-${section}-title`}><h2 id={`spogomi-${section}-title`} className="sr-only">{sectionLabels[section]}</h2></section>)}
    <div hidden={!visible} aria-hidden={!visible}>
      <SpogomiPreparationWorkspace eventId={props.event.id} section={activePreparationSection} showHeader={false} showAdminTeamJoinRequests={props.showAdminTeamJoinRequests} onDraftStateChange={onDraftStateChange} />
    </div>
  </>;
}

function CockpitSections(props: Omit<Parameters<typeof CockpitSectionView>[0], "section"> & { sections: CockpitSection[]; onDraftStateChange: (controls: SpogomiCompositionDraftControls) => void }) {
  const sections = props.sections.filter((section) => !(props.organizer && isPreparationSection(section)));
  return <>{sections.map((section) => <CockpitSectionView key={section} {...props} section={section} />)}{props.organizer ? <OrganizerPreparationWorkspace props={props} onDraftStateChange={props.onDraftStateChange} /> : null}</>;
}

export function SpogomiEventCockpit({ event, role, capabilities, reviewerRoles, fieldCapabilities = [], activeRole, quizInspection }: { event: CockpitEvent; role: SpogomiEventAccessRole | null; capabilities: readonly SpogomiCapability[]; reviewerRoles?: readonly SpogomiReviewerRole[]; fieldCapabilities?: readonly SpogomiFieldOperationsCapability[]; activeRole?: string | null; quizInspection?: readonly SpogomiQuizInspectionDivision[] }) {
  const capabilitySet = useMemo(() => new Set(capabilities), [capabilities]);
  const organizer = capabilitySet.has("manage");
  const proposalManager = capabilitySet.has("manage_help_proposals");
  const verifiedReviewerRoles = useMemo(() => {
    const candidateRoles = reviewerRoles
      ? new Set(reviewerRoles)
      : new Set<SpogomiReviewerRole>([
          ...(role === "observer" || role === "referee" || role === "checkin" ? [role] : []),
          ...(capabilitySet.has("arbitrate") ? ["referee" as const] : []),
          ...(capabilitySet.has("checkin") ? ["checkin" as const] : []),
          ...(role === "checkin" && capabilitySet.has("observe") ? ["observer" as const] : []),
        ]);
    return new Set<SpogomiReviewerRole>([
      ...(candidateRoles.has("observer") && capabilitySet.has("observe") ? ["observer" as const] : []),
      ...(candidateRoles.has("referee") && capabilitySet.has("arbitrate") ? ["referee" as const] : []),
      ...(candidateRoles.has("checkin") && capabilitySet.has("checkin") ? ["checkin" as const] : []),
    ]);
  }, [capabilitySet, reviewerRoles, role]);
  const referee = verifiedReviewerRoles.has("referee");
  const hasFieldOperations = fieldCapabilities.length > 0;
  const showAdminTeamJoinRequests = activeRole === "admin" || activeRole === "max";
  const lifecycleRole = organizer && (activeRole === "admin" || activeRole === "max");
  const [activeSection, setActiveSection] = useState<CockpitSection>("presentation");
  const [pendingSection, setPendingSection] = useState<CockpitSection | null>(null);
  const [draftControls, setDraftControls] = useState<SpogomiCompositionDraftControls>({ dirty: false, save: async () => false, cancel: () => undefined });
  const activeSectionRef = useRef(activeSection);
  const draftControlsRef = useRef(draftControls);
  useEffect(() => { activeSectionRef.current = activeSection; }, [activeSection]);
  useEffect(() => { draftControlsRef.current = draftControls; }, [draftControls]);
  const sections = useMemo(() => buildCockpitSections(organizer, proposalManager, verifiedReviewerRoles, hasFieldOperations, event.state), [event.state, hasFieldOperations, organizer, proposalManager, verifiedReviewerRoles]);
  if (!sections.includes(activeSection)) {
    setActiveSection("presentation");
    setPendingSection(null);
  }

  const acceptSection = useCallback((section: CockpitSection, pushHistory: boolean) => {
    setPendingSection(null);
    setActiveSection(section);
    if (typeof window !== "undefined" && window.location.hash !== `#${section}`) {
      const url = `${window.location.pathname}${window.location.search}#${section}`;
      if (pushHistory) window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    }
  }, []);
  const requestSectionChange = useCallback((section: CockpitSection) => {
    if (section === activeSectionRef.current) return;
    if (draftControlsRef.current.dirty) {
      setPendingSection(section);
      if (typeof window !== "undefined") window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${activeSectionRef.current}`);
      return;
    }
    acceptSection(section, true);
  }, [acceptSection]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromHash = () => {
      const hash = window.location.hash.slice(1) as CockpitSection;
      if (!sections.includes(hash) || hash === activeSectionRef.current) return;
      if (draftControlsRef.current.dirty) {
        setPendingSection(hash);
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${activeSectionRef.current}`);
        return;
      }
      acceptSection(hash, false);
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    window.addEventListener("popstate", syncFromHash);
    return () => { window.removeEventListener("hashchange", syncFromHash); window.removeEventListener("popstate", syncFromHash); };
  }, [acceptSection, sections]);

  const confirmPendingNavigation = async () => {
    const target = pendingSection;
    if (!target) return;
    const saved = await draftControlsRef.current.save();
    if (saved) acceptSection(target, true);
  };
  const cancelPendingNavigation = () => {
    const target = pendingSection;
    if (!target) return;
    draftControlsRef.current.cancel();
    acceptSection(target, true);
  };

  return <main className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-orange-50 px-4 py-10">
    <div className="cmm-page-width space-y-6">
      <PageHeader tone="stone" title={event.name} subtitle={`${modeLabel(event.mode)} · ${event.publicVisibility === "published" ? "publication publique" : "édition privée"}`} />
      {isSpogomiCachanDemoEvent(event) ? <SpogomiSyntheticDemoNotice><p>Les divisions Casual et World Cup restent séparées : leurs catégories, équipes, saisies et classements sont lus dans leur propre section du cockpit. Les données affichées restent synthétiques et ne valent ni règlement ni résultat officiel.</p></SpogomiSyntheticDemoNotice> : null}
      <CmmCard tone="slate" variant="glass" className="space-y-3 p-5"><div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-700"><CalendarDays size={17} aria-hidden="true" />{dateLabel(event.startsAt, event.officialTimezone)}{event.endsAt ? ` → ${dateLabel(event.endsAt, event.officialTimezone)}` : " · durée ouverte"}<span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-800">{accessLabel(role, fieldCapabilities)}</span></div><p className="text-sm text-slate-700">Cet espace adapte ses vues aux habilitations vérifiées de cet événement. Chaque lecture et chaque action restent contrôlées par le serveur.</p></CmmCard>
      <CockpitNavigation sections={sections} activeSection={activeSection} onSelectSection={requestSectionChange} />
      {pendingSection ? <div role="alert"><CmmCard tone="amber" variant="glass" className="space-y-3 p-4"><p className="font-bold">Des modifications d’équipe ne sont pas enregistrées. Que souhaitez-vous faire avant de quitter cette rubrique&nbsp;?</p><div className="flex flex-wrap gap-2"><CmmButton type="button" tone="secondary" onClick={() => setPendingSection(null)}>Rester ici</CmmButton><CmmButton type="button" tone="important" onClick={cancelPendingNavigation}>Annuler les modifications</CmmButton><CmmButton type="button" tone="primary" onClick={() => void confirmPendingNavigation()}>Enregistrer puis continuer</CmmButton></div></CmmCard></div> : null}
      <CockpitSections sections={sections} activeSection={activeSection} event={event} organizer={organizer} referee={referee} showAdminTeamJoinRequests={showAdminTeamJoinRequests} fieldCapabilities={fieldCapabilities} lifecycleRole={lifecycleRole} onDraftStateChange={setDraftControls} quizInspection={quizInspection} />
    </div>
  </main>;
}
