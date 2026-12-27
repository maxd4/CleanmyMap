"use client";

import { BadgeEmblem } from "@/components/gamification/badge-emblem";
import { interstructureRecognitionText } from "@/lib/environmental-impact-estimator/environmental-goal-recognition";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import type { GamificationSummary, GamificationSummaryMilestone, GamificationSummaryProgression } from "@/lib/gamification/progression/gamification-summary";
import { GamificationPanelLoading } from "./gamification-shell";

export type CatalogView = "acquired" | "active" | "discover" | "badges";
type Progression = GamificationSummaryProgression;
type Milestone = GamificationSummaryMilestone;
type Tier = NonNullable<Progression["currentTier"]>;

export function getAcquiredTiers(item: Progression): Tier[] {
  const seen = new Set<string>();
  return [...(item.previousTiers ?? []), ...(item.currentTier?.achieved ? [item.currentTier] : [])]
    .filter((tier) => tier.achieved && !seen.has(tier.id) && Boolean(seen.add(tier.id)));
}

export function selectCatalogItems(summary: GamificationSummary, view: CatalogView) {
  const collections = summary.engagementCollections ?? [];
  if (view === "acquired") return {
    progressions: summary.progressions.filter((item) => item.visualGrades ? Boolean(item.visualGrades.current) : getAcquiredTiers(item).length > 0 || Boolean(item.currentBadge)),
    milestones: summary.milestones.filter((item) => item.state === "completed"),
    engagementCollections: collections.filter((item) => item.currentBadge !== null),
  };
  if (view === "badges") return { progressions: summary.progressions, milestones: summary.milestones, engagementCollections: collections };
  const state = view === "active" ? "in_progress" : "not_started";
  return {
    progressions: summary.progressions.filter((item) => item.state === state),
    milestones: summary.milestones.filter((item) => item.state === state),
    engagementCollections: collections.filter((item) => view === "active" ? item.count > 0 : item.count === 0),
  };
}

const ENGAGEMENT_COLLECTION_LABELS_EN: Record<string, string> = {
  mobilisation: "Mobilization", mesures: "Traceable measurements", tri: "Documented sorting",
  formalites: "Completed formalities", parcours: "Documented routes", parrainage: "Useful referrals",
  bugs: "Bug hunter", idees: "Ideas", ameliorations: "Continuous improvement",
};
const ENGAGEMENT_COLLECTION_CRITERIA_FR: Record<string, string> = {
  mobilisation: "Action organisée avec des participants confirmés.",
  mesures: "Mesures environnementales traçables dans une action validée.",
  tri: "Ventilation du tri documentée dans une action validée.",
  formalites: "Formalités requises préparées et finalisées.",
  parcours: "Géométrie exploitable et vérifiable sur une action validée.",
  parrainage: "Contribution utile confirmée d’une personne invitée.",
  bugs: "Signalement de bug accepté par l’équipe produit.",
  idees: "Idée acceptée par l’équipe produit.",
  ameliorations: "Amélioration acceptée par l’équipe produit.",
};
const ENGAGEMENT_COLLECTION_CRITERIA_EN: Record<string, string> = {
  mobilisation: "Organized action with confirmed participants.",
  mesures: "Traceable environmental measurements in a validated action.",
  tri: "Documented waste sorting in a validated action.",
  formalites: "Required formalities prepared and completed.",
  parcours: "Usable, verifiable geometry on a validated action.",
  parrainage: "A useful contribution confirmed from an invited person.",
  bugs: "Bug report accepted by the product team.",
  idees: "Idea accepted by the product team.",
  ameliorations: "Improvement accepted by the product team.",
};

function EngagementCollectionCard({ collection, fr, view }: {
  collection: NonNullable<GamificationSummary["engagementCollections"]>[number];
  fr: boolean;
  view: CatalogView;
}) {
  const label = fr ? collection.label : ENGAGEMENT_COLLECTION_LABELS_EN[collection.id.split(":").at(-1) ?? ""] ?? collection.label;
  const id = collection.id.split(":").at(-1) ?? "";
  return <article id={`engagement-collection-${collection.id.split(":").at(-1)}`} className="rounded-2xl border border-violet-100 bg-white p-4 space-y-3">
    <div className="flex items-center gap-3"><BadgeEmblem missionId={collection.id} label={label} acquired={Boolean(collection.currentBadge)} rank={collection.visualGrades?.current?.rank ?? collection.visualGrades?.next.rank} compact /><h3 className="font-bold cmm-text-primary">{label}</h3></div>
    <p className="text-xs cmm-text-secondary">{(fr ? ENGAGEMENT_COLLECTION_CRITERIA_FR : ENGAGEMENT_COLLECTION_CRITERIA_EN)[id]}</p>
    <p className="text-sm cmm-text-secondary">{collection.count} {fr ? "preuves qualifiées" : "qualified proofs"}</p>
    <EngagementCollectionProgress collection={collection} fr={fr} showNext={view !== "acquired"} />
    <p className="text-xs cmm-text-secondary">{collection.xpRecorded} XP {fr ? "enregistrée" : "recorded"}</p>
    <EngagementCollectionHistory collection={collection} fr={fr} />
  </article>;
}

function EngagementCollectionProgress({ collection, fr, showNext }: {
  collection: NonNullable<GamificationSummary["engagementCollections"]>[number];
  fr: boolean;
  showNext: boolean;
}) {
  return <>
    {collection.currentBadge ? <p className="text-xs font-semibold cmm-text-secondary">{fr ? "Grade acquis" : "Current grade"}: {collection.currentBadge.label}</p> : null}
    {showNext ? <>
      <p className="text-sm font-semibold cmm-text-primary">{fr ? "Prochain grade" : "Next grade"}: {collection.nextBadge.label}</p>
      <p className="text-xs cmm-text-secondary">{collection.remaining} {fr ? "preuves restantes" : "proofs remaining"}</p>
      <NextRewardThreshold collection={collection} fr={fr} />
    </> : null}
  </>;
}

function NextRewardThreshold({ collection, fr }: {
  collection: NonNullable<GamificationSummary["engagementCollections"]>[number];
  fr: boolean;
}) {
  if (collection.nextRewardThreshold === undefined) return null;
  return <p className="text-xs cmm-text-secondary">{fr ? "Prochain palier XP" : "Next XP tier"}: {collection.nextRewardThreshold} ({collection.nextRewardRemaining} {fr ? "restantes" : "remaining"})</p>;
}

function EngagementCollectionHistory({ collection, fr }: {
  collection: NonNullable<GamificationSummary["engagementCollections"]>[number];
  fr: boolean;
}) {
  const grades = collection.visualGrades;
  if (!grades || (!grades.previous.length && !grades.historical?.length)) return null;
  return <CmmDisclosure summary={fr ? "Historique des grades" : "Grade history"} size="sm" tone="slate">
    <ul className="space-y-1 text-xs cmm-text-secondary">{[...grades.previous, ...(grades.historical ?? [])].map(grade => <li key={grade.id}>{grade.label}</li>)}</ul>
  </CmmDisclosure>;
}

function Meter({ value, label }: { value: number; label: string }) {
  return <div className="space-y-1">
    <div className="flex justify-end text-xs font-bold tabular-nums text-rose-800">{value}%</div>
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className="h-2.5 overflow-hidden rounded-full bg-rose-100">
      <div className="h-full rounded-full bg-gradient-to-r from-rose-600 to-amber-500 motion-safe:transition-[width]" style={{ width: `${value}%` }} />
    </div>
  </div>;
}

function Medal({ missionId, label, unlocked, rank }: { missionId: string; label: string; unlocked: boolean; rank?: number }) {
  return <div className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-slate-200 p-3 text-center">
    <BadgeEmblem missionId={missionId} label={label} acquired={unlocked} rank={rank} compact />
    <p className="break-words text-xs font-bold cmm-text-primary">{label}</p>
    <span className="sr-only">{unlocked ? "Acquired / Acquis" : "Locked / Non acquis"}</span>
  </div>;
}

function GradeDisplay({ item, fr, showNext }: { item: Progression; fr: boolean; showNext: boolean }) {
  const visual = item.visualGrades;
  const legacy = getAcquiredTiers(item);
  const current = visual ? visual.current : legacy.at(-1) ?? item.currentBadge;
  const next = visual?.next ?? item.nextBadge ?? item.nextTier;
  const previous = visual ? [...visual.previous, ...(visual.historical ?? [])] : legacy.slice(0,-1);
  return <>
    <div className="grid grid-cols-2 gap-2">
      {current ? <Medal missionId={item.id} label={current.label} rank={visual?.current?.rank} unlocked /> : null}
      {showNext && next ? <Medal missionId={item.id} label={next.label} rank={visual?.next.rank} unlocked={false} /> : null}
    </div>
    {previous.length ? <CmmDisclosure summary={fr ? "Historique des grades" : "Grade history"} size="sm" tone="slate">
      <ul className="space-y-1 text-xs cmm-text-secondary">{previous.map(grade=><li key={grade.id}>{grade.label}</li>)}</ul>
    </CmmDisclosure> : null}
  </>;
}

function RewardLabel({ item, fr }: { item: Milestone; fr: boolean }) {
  if (item.awardCategory === "BADGE_ONLY" || !item.grantsXp) return <span>{fr ? "Reconnaissance · sans XP" : "Recognition · no XP"}</span>;
  if (item.xpAmountOrPolicy.kind === "fixed_one_shot" && item.xpAmountOrPolicy.amount > 0) return <span>+{item.xpAmountOrPolicy.amount} XP</span>;
  return <span>{fr ? "Jalon avec XP" : "XP milestone"}</span>;
}

function Details({ item, fr }: { item: Progression | Milestone; fr: boolean }) {
  return <CmmDisclosure summary={fr ? "Conditions et détails" : "Requirements and details"} size="sm" tone="slate">
    <p className="cmm-text-small cmm-text-secondary">{!fr && item.id === "esprit_collectif"
      ? "First positive share explicitly retained in the collective or contributed to an authorized organization."
      : item.description}</p>
    {"currentValue" in item && item.id === "product_feedback" ? <div className="mt-2 space-y-2">
      <p className="cmm-text-small cmm-text-secondary">{fr ? "Seuls les retours utiles acceptés par le compte max comptent. Les doublons et l’envoi seul ne donnent pas d’XP." : "Only useful feedback accepted by the max account counts. Duplicates and submission alone grant no XP."}</p>
      <CmmButton href="/sections/feedback#bug" size="sm" tone="secondary">{fr ? "Envoyer un feedback" : "Send feedback"}</CmmButton>
    </div> : null}
  </CmmDisclosure>;
}

function ProgressionCard({ item, fr, acquired }: { item: Progression; fr: boolean; acquired: boolean }) {
  const current = item.visualGrades ? item.visualGrades.current?.label ?? null : item.currentTier?.achieved ? item.currentTier.label : item.currentBadge?.label ?? null;
  const next = item.nextTier?.label ?? item.nextBadge?.label;
  return <article id={acquired ? `acquired-progression-${item.id}` : `progression-${item.id}`} tabIndex={-1} className="scroll-mt-24 rounded-2xl border border-rose-100 bg-white p-4 space-y-3 min-w-0">
    <div className="flex items-start gap-3">
      <BadgeEmblem missionId={item.id} label={item.label} acquired={Boolean(current)} variant={acquired ? "emblem" : "mission"} rank={acquired ? item.visualGrades?.current?.rank : undefined} compact />
      <div className="min-w-0 flex-1"><h3 className="font-bold cmm-text-primary">{item.label}</h3><p className="cmm-text-small cmm-text-secondary">{item.currentValue} {item.metricLabel}</p></div>
      {item.isNewSinceLastRulesMigration ? <span className="text-xs font-bold text-emerald-800">{fr ? "Nouveau" : "New"}</span> : null}
    </div>
    <ProgressionTierContent item={item} fr={fr} acquired={acquired} current={current} next={next} />
    <p className="text-xs font-semibold cmm-text-secondary">{item.grantsXp ? `${item.xpContribution} XP ${fr ? "obtenue" : "earned"}` : fr ? "Sans XP" : "No XP"}</p>
    <Details item={item} fr={fr} />
  </article>;
}

function ProgressionTierContent({ item, fr, acquired, current, next }: {
  item: Progression;
  fr: boolean;
  acquired: boolean;
  current: string | null;
  next: string | undefined;
}) {
  if (acquired) return <GradeDisplay item={item} fr={fr} showNext={false} />;
  return <>
    {current ? <p className="text-xs font-semibold cmm-text-secondary">{item.visualGrades ? (fr ? "Grade acquis" : "Acquired grade") : (fr ? "Palier acquis" : "Acquired tier")} : {current}</p> : null}
    {item.visualGrades ? <p className="text-sm cmm-text-secondary">{fr ? "Prochain grade" : "Next grade"}: {item.visualGrades.next.label} · {item.visualGrades.next.threshold}</p> : null}
    <p className="text-sm font-semibold cmm-text-primary">{fr ? "Prochain palier" : "Next tier"} : {next ?? (fr ? "Non renseigné" : "Unavailable")}{item.nextTier ? ` · ${item.nextTier.threshold}` : ""}</p>
    <Meter value={item.progressPercent} label={item.label} />
  </>;
}

function MilestoneCard({ item, fr }: { item: Milestone; fr: boolean }) {
  const acquired = item.state === "completed";
  const label = !fr && item.id === "esprit_collectif" ? "Collective spirit" : item.label;
  return <article id={`milestone-${item.id}`} tabIndex={-1} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-4 min-w-0 space-y-3">
    <div className="flex items-start gap-3"><BadgeEmblem missionId={item.id} label={label} acquired={acquired} compact />
      <div className="min-w-0 flex-1"><h3 className="font-bold cmm-text-primary">{label}</h3><p className="text-xs font-semibold cmm-text-secondary">{acquired ? (fr ? "Acquis" : "Acquired") : item.state === "in_progress" ? (fr ? "En cours" : "In progress") : (fr ? "À débloquer" : "To unlock")}</p></div></div>
    {item.isNewSinceLastRulesMigration ? <p className="text-xs font-bold text-emerald-800">{fr ? "Nouveau" : "New"}</p> : null}
    {item.state === "in_progress" && typeof item.progressCurrent === "number" && typeof item.progressTarget === "number" ? <p className="text-sm tabular-nums font-bold">{item.progressCurrent}/{item.progressTarget}</p> : null}
    {item.state === "in_progress" && typeof item.progressPercent === "number" ? <Meter value={item.progressPercent} label={item.label} /> : null}
    <p className="text-xs font-bold text-rose-800"><RewardLabel item={item} fr={fr} /></p>
    {acquired && item.achievedAt ? <p className="text-xs cmm-text-secondary">{item.achievedAt.slice(0, 10)}</p> : null}
    <Details item={item} fr={fr} />
  </article>;
}

function BadgeAlbum({ progressions, fr }: { progressions: Progression[]; fr: boolean }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {progressions.map((item) => {
      return <CmmCard key={item.id} tone="slate" size="sm" className="space-y-3 min-w-0">
        <h3 className="font-bold cmm-text-primary">{item.label}</h3>
        <GradeDisplay item={item} fr={fr} showNext />
        <p className="text-xs cmm-text-secondary">{fr ? "Meilleur grade et prochain grade. Historique consultable." : "Best grade and next grade. History available."}</p>
      </CmmCard>;
    })}
  </div>;
}

function EngagementCollectionsSection({ collections, fr, view }: {
  collections: NonNullable<GamificationSummary["engagementCollections"]>;
  fr: boolean;
  view: CatalogView;
}) {
  if (!collections.length) return null;
  return <section className="space-y-3"><h3 className="font-bold cmm-text-primary">{fr ? "Collections d’engagement" : "Engagement collections"}</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{collections.map((collection) => <EngagementCollectionCard key={collection.id} collection={collection} fr={fr} view={view} />)}</div></section>;
}

function ProgressionSection({ progressions, fr, view }: {
  progressions: Progression[];
  fr: boolean;
  view: CatalogView;
}) {
  return <div id="gamification-progressions" tabIndex={-1} className="space-y-3 scroll-mt-24">
    {view === "discover" ? <div id="gamification-progressions-new" tabIndex={-1} /> : null}
    {progressions.length ? <>
      <h3 className="font-bold cmm-text-primary">{fr ? "Progressions & paliers" : "Progressions & tiers"}</h3>
      {view === "badges" ? <BadgeAlbum progressions={progressions} fr={fr} /> :
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{progressions.map((item) => <ProgressionCard item={item} key={item.id} fr={fr} acquired={view === "acquired"} />)}</div>}
    </> : null}
  </div>;
}

function MilestoneCategorySection({ category, items, fr }: {
  category: "XP_MILESTONE" | "BADGE_ONLY";
  items: Milestone[];
  fr: boolean;
}) {
  if (!items.length) return null;
  const title = category === "XP_MILESTONE"
    ? fr ? "Jalons avec XP" : "XP milestones"
    : fr ? "Jalons de reconnaissance" : "Recognition milestones";
  return <section key={category} className="space-y-3">
    <h3 className="font-bold cmm-text-primary">{title}</h3>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{items.map((item) => <MilestoneCard key={item.id} item={item} fr={fr} />)}</div>
  </section>;
}

function MilestoneSections({ milestones, fr, view }: {
  milestones: Milestone[];
  fr: boolean;
  view: CatalogView;
}) {
  return <div id="gamification-milestones" tabIndex={-1} className="space-y-4 scroll-mt-24">
    {view === "discover" ? <div id="gamification-milestones-new" tabIndex={-1} /> : null}
    {(["XP_MILESTONE", "BADGE_ONLY"] as const).map((category) => <MilestoneCategorySection
      key={category}
      category={category}
      items={milestones.filter((item) => item.awardCategory === category)}
      fr={fr}
    />)}
  </div>;
}

export function GamificationCatalogPanel({ summary, loading, error, locale, view }: {
  summary: GamificationSummary | undefined; loading: boolean; error: unknown; locale: string; view: CatalogView;
}) {
  const fr = locale === "fr";
  if (loading) return <GamificationPanelLoading ariaLabel={fr ? "Chargement de la gamification" : "Loading gamification"} headingWidth="w-48" cardHeight="h-24" />;
  if (error || !summary) return <p role="status" className="rounded-xl border border-slate-200 p-4 cmm-text-secondary">{fr ? "Progressions indisponibles." : "Progress unavailable."}</p>;
  const { progressions, milestones, engagementCollections } = selectCatalogItems(summary, view);
  const title = view === "acquired" ? (fr ? "Vos acquis" : "Your achievements") : view === "active" ? (fr ? "En cours" : "In progress") : view === "discover" ? (fr ? "À débloquer" : "To unlock") : (fr ? "Album de récompenses" : "Reward album");
  return <section aria-label={title} className="space-y-5">
    <h2 className="text-xl font-bold cmm-text-primary">{title}</h2>
    <BadgeRecognitionNote fr={fr} visible={view === "badges"} />
    {!progressions.length && !milestones.length && !engagementCollections.length ? <CmmCard tone="slate"><p className="cmm-text-body cmm-text-primary">{fr ? "Aucune réalisation dans cette catégorie pour le moment." : "No achievements in this category yet."}</p></CmmCard> : null}
    <EngagementCollectionsSection collections={engagementCollections} fr={fr} view={view} />
    <ProgressionSection progressions={progressions} fr={fr} view={view} />
    <MilestoneSections milestones={milestones} fr={fr} view={view} />
  </section>;
}

function BadgeRecognitionNote({ fr, visible }: { fr: boolean; visible: boolean }) {
  if (!visible) return null;
  const recognition = interstructureRecognitionText(fr ? "fr" : "en");
  return <CmmCard tone="slate"><div className="flex items-start gap-3">
    <BadgeEmblem missionId="interstructure_cooperation" label={recognition.title} acquired={false} variant="mission" compact />
    <div><h3 className="font-bold">{recognition.title}</h3><p>{recognition.description}</p>
      <p>{fr ? "Reconnaissance de l’action, sans XP personnel." : "Action recognition, without personal XP."}</p></div>
  </div></CmmCard>;
}
