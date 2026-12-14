import Link from "next/link";
import type { ReactNode } from "react";
import { Footprints, Flag, Scale, Timer, Trophy, Users } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";
import { CmmIcon } from "@/components/ui/cmm-icon";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { buildSpogomiEventHref } from "@/lib/spogomi/navigation-intent";

type UnderstandingSource = { href: string; label: string; description: string; verifiedAt: string };

type SpogomiUnderstandingExample = {
  id: string;
  text: string;
  sourceLabel: string;
  sourceUrl: string;
  additionalSources?: readonly { href: string; label: string }[];
};

export type SpogomiUnderstandingCopy = {
  howItWorksTitle: string;
  howItWorksDescription: string;
  stepTeamsTitle: string;
  stepTeamsDescription: string;
  stepCollectTitle: string;
  stepCollectDescription: string;
  stepReturnTitle: string;
  stepReturnDescription: string;
  stepSortTitle: string;
  stepSortDescription: string;
  stepPointsTitle: string;
  stepPointsDescription: string;
  stepSegments?: {
    step1?: {
      beforeRules: string;
      rulesLink: string;
      beforeEvent: string;
      eventLink: string;
      beforeAccount: string;
      accountLink: string;
      beforeQuiz: string;
      quizLink: string;
      beforePath: string;
      refereeLink: string;
      beforeTeam: string;
      teamLink: string;
      after: string;
    };
    step2?: {
      beforeTeam: string;
      teamLink: string;
      beforeWhen: string;
      whenLink: string;
      beforeInfo: string;
      infoLink: string;
      beforeForum: string;
      forumLink: string;
      after: string;
    };
    step3?: {
      beforeRules: string;
      rulesLink: string;
      after: string;
    };
    step4?: {
      beforeForm: string;
      formLink: string;
      after: string;
    };
    step5?: {
      beforeResults: string;
      resultsLink: string;
      beforeAction: string;
      actionLink: string;
      after: string;
    };
  };
  formatsTitle: string;
  formatsDescription: string;
  compositionLabel: string;
  processLabel: string;
  pointsLabel: string;
  metricTeamSize: string;
  metricCollection: string;
  metricSorting: string;
  metricMinutes: string;
  metricPeople: string;
  formatDifferenceLabel: string;
  formatDetailsLabel: string;
  casualTitle: string;
  casualDescription: string;
  casualComposition: string;
  casualProcess: string;
  casualPoints: string;
  casualTeamSize: string;
  casualCollection: string;
  casualSorting: string;
  casualDifference: string;
  worldCupTitle: string;
  worldCupDescription: string;
  worldCupComposition: string;
  worldCupProcess: string;
  worldCupPoints: string;
  worldCupTeamSize: string;
  worldCupCollection: string;
  worldCupSorting: string;
  worldCupDifference: string;
  commonRulesTitle: string;
  rulesDescription: string;
  rulesCasual: string;
  rulesWorldCup: string;
  rulesCategories: string;
  rulesSafety: string;
  rulesSanctions: string;
  rulesHistoricalExamplesTitle: string;
  rulesPrivacyNote: string;
  examples: SpogomiUnderstandingExample[];
  participantsNav: string;
  refereesNav: string;
  casualNav: string;
  worldCupNav: string;
  documentsNav: string;
  documentationLink: string;
  refereeSectionTitle: string;
  refereeSectionDescription: string;
  participantQuizGuide: string;
  refereeQuizGuide: string;
  guideNotice: string;
  editionNotice: string;
  documentsTitle: string;
  documentsDescription: string;
  sourceVerifiedOn: string;
  pdfAvailabilityNote: string;
  officialSources: UnderstandingSource[];
};

const steps = [
  { titleKey: "stepTeamsTitle", descriptionKey: "stepTeamsDescription", icon: Users },
  { titleKey: "stepCollectTitle", descriptionKey: "stepCollectDescription", icon: Footprints },
  { titleKey: "stepReturnTitle", descriptionKey: "stepReturnDescription", icon: Flag },
  { titleKey: "stepSortTitle", descriptionKey: "stepSortDescription", icon: Scale },
  { titleKey: "stepPointsTitle", descriptionKey: "stepPointsDescription", icon: Trophy },
] as const;

export type SpogomiUnderstandingContext = {
  isSignedIn?: boolean;
  eventSlug?: string | null;
  hasLinkedParticipation?: boolean;
  operationsHref?: string | null;
  publicActionHref?: string | null;
};

const stepLinkClassName =
  "font-semibold text-emerald-900 underline decoration-2 underline-offset-2 transition hover:text-emerald-700 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600";

function StepLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={stepLinkClassName}>
      {children}
    </Link>
  );
}

function renderStepBody(
  index: number,
  copy: SpogomiUnderstandingCopy,
  context: SpogomiUnderstandingContext,
): ReactNode {
  const seg = copy.stepSegments;
  const eventSlug = context.eventSlug ?? null;
  const accountHref = context.isSignedIn
    ? "/spogomi/mes-evenements"
    : buildSignInRedirectHref("/spogomi");
  const quizHref = eventSlug
    ? buildSpogomiEventHref(eventSlug, { focus: "quiz" })
    : "/spogomi#spogomi-events";
  const refereeHref = eventSlug
    ? `/spogomi/${encodeURIComponent(eventSlug)}#spogomi-referee-application`
    : "/spogomi#spogomi-events";
  const teamHref = eventSlug
    ? buildSpogomiEventHref(eventSlug, { focus: "team" })
    : "/spogomi#spogomi-events";
  const practicalHref = eventSlug
    ? buildSpogomiEventHref(eventSlug, { focus: "practical" })
    : "/spogomi#spogomi-events";
  const resultsHref = eventSlug
    ? buildSpogomiEventHref(eventSlug, { focus: "results" })
    : "/spogomi#spogomi-events";

  if (index === 0 && seg?.step1) {
    const s = seg.step1;
    return (
      <>
        {s.beforeRules}
        <StepLink href="/spogomi/reglements-documents#participants">{s.rulesLink}</StepLink>
        {s.beforeEvent}
        <StepLink href="/spogomi#spogomi-events">{s.eventLink}</StepLink>
        {s.beforeAccount}
        <StepLink href={accountHref}>{s.accountLink}</StepLink>
        {s.beforeQuiz}
        <StepLink href={quizHref}>{s.quizLink}</StepLink>
        {s.beforeTeam}
        <StepLink href={teamHref}>{s.teamLink}</StepLink>
        {s.beforePath}
        <StepLink href={refereeHref}>{s.refereeLink}</StepLink>
        {s.after}
      </>
    );
  }
  if (index === 1 && seg?.step2) {
    const s = seg.step2;
    return (
      <>
        {s.beforeTeam}
        <StepLink href={teamHref}>{s.teamLink}</StepLink>
        {s.beforeWhen}
        <StepLink href={practicalHref}>{s.whenLink}</StepLink>
        {s.beforeInfo}
        {context.hasLinkedParticipation ? (
          <StepLink href="/spogomi/mes-evenements">{s.infoLink}</StepLink>
        ) : (
          s.infoLink
        )}
        {s.beforeForum}
        <StepLink href="/sections/messagerie?tab=discussions&channel=community">
          {s.forumLink}
        </StepLink>
        {s.after}
      </>
    );
  }
  if (index === 2 && seg?.step3) {
    const s = seg.step3;
    return (
      <>
        {s.beforeRules}
        <StepLink href="/spogomi/reglements-documents#participants">{s.rulesLink}</StepLink>
        {s.after}
      </>
    );
  }
  if (index === 3 && seg?.step4) {
    const s = seg.step4;
    return (
      <>
        {s.beforeForm}
        {context.operationsHref ? (
          <StepLink href={context.operationsHref}>{s.formLink}</StepLink>
        ) : (
          s.formLink
        )}
        {s.after}
      </>
    );
  }
  if (index === 4 && seg?.step5) {
    const s = seg.step5;
    return (
      <>
        {s.beforeResults}
        <StepLink href={resultsHref}>{s.resultsLink}</StepLink>
        {s.beforeAction}
        {context.publicActionHref ? (
          <StepLink href={context.publicActionHref}>{s.actionLink}</StepLink>
        ) : (
          s.actionLink
        )}
        {s.after}
      </>
    );
  }
  return copy[steps[index].descriptionKey];
}

export function SpogomiUnderstandingTabs({
  copy,
  context = {},
  variant = "library",
}: {
  copy: SpogomiUnderstandingCopy;
  context?: SpogomiUnderstandingContext;
  variant?: "overview" | "library";
}) {
  if (variant === "overview") {
    return (
      <div className="space-y-6" data-testid="spogomi-understanding-overview">
        <section id="spogomi-how-it-works" className="scroll-mt-6 space-y-4" aria-labelledby="spogomi-how-it-works-title">
          <div>
            <h2 id="spogomi-how-it-works-title" className="text-2xl font-black text-slate-950">{copy.howItWorksTitle}</h2>
            <p className="cmm-text-body mt-2 max-w-4xl">{copy.howItWorksDescription}</p>
          </div>
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label={copy.howItWorksTitle} data-testid="spogomi-process-timeline">
            {steps.map((step, index) => {
              const Icon = step.icon;
              return <li key={step.titleKey} className="min-w-0" data-testid={`spogomi-process-step-${index + 1}`}>
                <CmmCard tone="emerald" variant="glass" size="sm" className="flex h-full items-center gap-3 p-4">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white"><CmmIcon icon={Icon} size="md" /></span>
                  <span className="text-lg font-black text-emerald-800">{index + 1}.</span>
                  <h3 className="font-black leading-snug text-slate-950">{copy[step.titleKey]}</h3>
                </CmmCard>
              </li>;
            })}
          </ol>
        </section>
        <section id="spogomi-formats-rules" className="scroll-mt-6 space-y-4" aria-labelledby="spogomi-formats-title">
          <div>
            <h2 id="spogomi-formats-title" className="text-2xl font-black text-slate-950">{copy.formatsTitle}</h2>
            <p className="cmm-text-body mt-2 max-w-4xl">{copy.formatsDescription}</p>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <FormatSummary id="casual" title={copy.casualTitle} teamSize={copy.casualTeamSize} collection={copy.casualCollection} sorting={copy.casualSorting} difference={copy.casualDifference} copy={copy} />
            <FormatSummary id="world-cup" title={copy.worldCupTitle} teamSize={copy.worldCupTeamSize} collection={copy.worldCupCollection} sorting={copy.worldCupSorting} difference={copy.worldCupDifference} copy={copy} />
          </div>
        </section>
        <p className="cmm-text-body rounded-2xl border border-emerald-200 bg-white/80 p-4">{copy.guideNotice} <Link href="/spogomi/reglements-documents" className={stepLinkClassName}>{copy.documentationLink}</Link></p>
      </div>
    );
  }
  return (
    <div className="space-y-8" data-testid="spogomi-understanding-sections">
      <nav aria-label={copy.formatsTitle} className="rounded-2xl border border-emerald-200 bg-white/80 p-4">
        <ul className="flex flex-wrap gap-2">{[
          ["#participants", copy.participantsNav], ["#arbitres", copy.refereesNav], ["#casual", copy.casualNav], ["#world-cup", copy.worldCupNav], ["#documents", copy.documentsNav],
        ].map(([href, label]) => <li key={href}><a className="inline-flex min-h-11 items-center rounded-full border border-emerald-200 px-4 font-bold text-emerald-950 underline decoration-emerald-700 underline-offset-2 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" href={href}>{label}</a></li>)}</ul>
      </nav>
      <p className="rounded-xl border-l-4 border-sky-600 bg-sky-50 p-4 text-sm leading-6 text-slate-900">{copy.guideNotice} {copy.editionNotice}</p>
      <div id="participants" className="scroll-mt-24" aria-hidden="true" />
      <section className="space-y-2 rounded-2xl border border-emerald-200 bg-white/80 p-5" aria-labelledby="spogomi-participant-quiz-guide-title">
        <h2 id="spogomi-participant-quiz-guide-title" className="text-xl font-black text-emerald-950">{copy.participantsNav} · quiz réglementaire</h2>
        <p className="cmm-text-body">{copy.participantQuizGuide}</p>
      </section>
      <section id="spogomi-how-it-works" className="scroll-mt-6 space-y-4" aria-labelledby="spogomi-how-it-works-title">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-lg font-black uppercase tracking-[0.14em] text-emerald-700 sm:text-xl">01</span>
          <h2 id="spogomi-how-it-works-title" className="min-w-0 flex-1 text-2xl font-black text-slate-950">{copy.howItWorksTitle}</h2>
        </div>
        <ol
          className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
          aria-label={copy.howItWorksTitle}
          data-testid="spogomi-process-timeline"
        >
          {steps.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.titleKey} className="min-w-0" data-testid={`spogomi-process-step-${index + 1}`}>
                <CmmCard tone="emerald" variant="glass" size="sm" className="flex h-full flex-col gap-3 border-emerald-200/80 bg-white/90 p-5">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-sm">
                      <CmmIcon icon={Icon} size="md" />
                    </span>
                    <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
                      <span className="shrink-0 text-xl font-black leading-none text-emerald-800">{index + 1}.</span>
                      <h3 className="min-w-0 font-black leading-snug text-slate-950">{copy[step.titleKey]}</h3>
                    </div>
                  </div>
                  <p className="text-sm leading-6 text-slate-800">{renderStepBody(index, copy, context)}</p>
                </CmmCard>
              </li>
            );
          })}
        </ol>
      </section>

      <section id="arbitres" className="scroll-mt-6 space-y-3" aria-labelledby="spogomi-referees-title">
        <h2 id="spogomi-referees-title" className="text-2xl font-black text-slate-950">{copy.refereeSectionTitle}</h2>
        <CmmCard tone="sky" variant="glass" className="space-y-3 p-5"><p className="cmm-text-body">{copy.refereeSectionDescription}</p><h3 className="font-black text-slate-950">{copy.refereesNav} · quiz théorique</h3><p className="cmm-text-body">{copy.refereeQuizGuide}</p><p className="cmm-text-small">{copy.editionNotice}</p></CmmCard>
      </section>

      <section id="spogomi-formats-rules" className="scroll-mt-6 space-y-4" aria-labelledby="spogomi-formats-title">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-lg font-black uppercase tracking-[0.14em] text-emerald-700 sm:text-xl">02</span>
          <h2 id="spogomi-formats-title" className="min-w-0 flex-1 text-2xl font-black text-slate-950">{copy.formatsTitle}</h2>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <FormatBlock
            id="casual"
            title={copy.casualTitle}
            description={copy.casualDescription}
            compositionLabel={copy.compositionLabel}
            composition={copy.casualComposition}
            processLabel={copy.processLabel}
            process={copy.casualProcess}
            pointsLabel={copy.pointsLabel}
            points={copy.casualPoints}
            teamSize={copy.casualTeamSize}
            collection={copy.casualCollection}
            sorting={copy.casualSorting}
            difference={copy.casualDifference}
            metricTeamSize={copy.metricTeamSize}
            metricCollection={copy.metricCollection}
            metricSorting={copy.metricSorting}
            metricMinutes={copy.metricMinutes}
            metricPeople={copy.metricPeople}
            differenceLabel={copy.formatDifferenceLabel}
            detailsLabel={copy.formatDetailsLabel}
          />
          <FormatBlock
            id="world-cup"
            title={copy.worldCupTitle}
            description={copy.worldCupDescription}
            compositionLabel={copy.compositionLabel}
            composition={copy.worldCupComposition}
            processLabel={copy.processLabel}
            process={copy.worldCupProcess}
            pointsLabel={copy.pointsLabel}
            points={copy.worldCupPoints}
            teamSize={copy.worldCupTeamSize}
            collection={copy.worldCupCollection}
            sorting={copy.worldCupSorting}
            difference={copy.worldCupDifference}
            metricTeamSize={copy.metricTeamSize}
            metricCollection={copy.metricCollection}
            metricSorting={copy.metricSorting}
            metricMinutes={copy.metricMinutes}
            metricPeople={copy.metricPeople}
            differenceLabel={copy.formatDifferenceLabel}
            detailsLabel={copy.formatDetailsLabel}
          />
        </div>
        <p className="cmm-text-small">{copy.editionNotice}</p>
        <CmmDisclosure summary={copy.commonRulesTitle} tone="slate" size="sm">
          <div className="space-y-4 text-slate-950">
            <p className="cmm-text-body">{copy.rulesDescription}</p>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-6">
              <li>{copy.rulesCasual}</li>
              <li>{copy.rulesWorldCup}</li>
              <li>{copy.rulesCategories}</li>
              <li>{copy.rulesSafety}</li>
              <li>{copy.rulesSanctions}</li>
            </ul>
            <CmmDisclosure summary={copy.rulesHistoricalExamplesTitle} tone="slate" size="sm">
              <ul className="list-disc space-y-2 pl-5 text-sm leading-6">
                {copy.examples.map((example) => (
                  <li key={example.id}>
                    <span>{example.text}</span>{" "}
                    <a href={example.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-bold text-slate-800 underline hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500" aria-describedby="cmm-new-tab-hint">{example.sourceLabel}</a>
                    {example.additionalSources?.map((source) => (
                      <a key={source.href} href={source.href} target="_blank" rel="noopener noreferrer" className="ml-2 font-bold text-slate-800 underline hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500" aria-describedby="cmm-new-tab-hint">{source.label}</a>
                    ))}
                  </li>
                ))}
              </ul>
            </CmmDisclosure>
            <p className="text-sm leading-6 text-slate-800">{copy.rulesPrivacyNote}</p>
          </div>
        </CmmDisclosure>
      </section>

      <section id="documents" className="scroll-mt-6 space-y-4" aria-labelledby="spogomi-documents-title">
        <h2 id="spogomi-documents-title" className="text-2xl font-black text-slate-950">{copy.documentsTitle}</h2>
        <p className="cmm-text-body">{copy.documentsDescription}</p>
        <div className="grid gap-3 md:grid-cols-2">{copy.officialSources.map((source) => <CmmCard key={source.href} as="article" tone="slate" variant="glass" className="space-y-2 p-4">
          <h3 className="font-black text-slate-950"><a href={source.href} target="_blank" rel="noopener noreferrer" className="underline decoration-2 underline-offset-2 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" aria-describedby="cmm-new-tab-hint">{source.label}</a></h3>
          <p className="cmm-text-small">{source.description}</p>
          <p className="text-xs text-slate-600">{copy.sourceVerifiedOn} {source.verifiedAt}</p>
        </CmmCard>)}</div>
        <CmmCard tone="emerald" variant="glass" className="space-y-3 p-5"><h3 className="text-lg font-black text-emerald-950">{copy.rulesHistoricalExamplesTitle}</h3><ul className="list-disc space-y-3 pl-5 text-sm leading-6">{copy.examples.map((example) => <li key={example.id}><span>{example.text}</span>{" "}<a href={example.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-bold text-emerald-900 underline" aria-describedby="cmm-new-tab-hint">{example.sourceLabel}</a>{example.additionalSources?.map((source) => <a key={source.href} href={source.href} target="_blank" rel="noopener noreferrer" className="ml-2 font-bold text-emerald-900 underline" aria-describedby="cmm-new-tab-hint">{source.label}</a>)}</li>)}</ul></CmmCard>
        <p className="cmm-text-small rounded-xl border border-slate-200 bg-white/80 p-4">{copy.pdfAvailabilityNote}</p>
      </section>
    </div>
  );
}

function FormatSummary({ id, title, teamSize, collection, sorting, difference, copy }: { id: string; title: string; teamSize: string; collection: string; sorting: string; difference: string; copy: SpogomiUnderstandingCopy }) {
  return <div id={id} className="scroll-mt-24"><CmmCard as="article" tone="emerald" variant="glass" className="space-y-3 p-4" data-testid={`spogomi-format-summary-${id}`}>
    <h3 className="text-lg font-black text-emerald-950">{title}</h3>
    <dl className="grid grid-cols-3 gap-2 text-center">{[[copy.metricTeamSize, teamSize, copy.metricPeople], [copy.metricCollection, collection, copy.metricMinutes], [copy.metricSorting, sorting, copy.metricMinutes]].map(([label, value, unit]) => <div key={label} className="rounded-xl bg-emerald-50 p-2"><dt className="text-xs font-bold text-slate-700">{label}</dt><dd className="mt-1 font-black text-emerald-950">{value} <span className="text-xs">{unit}</span></dd></div>)}</dl>
    <p className="cmm-text-small"><strong>{copy.formatDifferenceLabel} :</strong> {difference}</p>
    <a className={stepLinkClassName} href={`/spogomi/reglements-documents#${id}`}>{copy.documentationLink}</a>
  </CmmCard></div>;
}

function FormatBlock({
  id,
  title,
  description,
  compositionLabel,
  composition,
  processLabel,
  process,
  pointsLabel,
  points,
  teamSize,
  collection,
  sorting,
  difference,
  metricTeamSize,
  metricCollection,
  metricSorting,
  metricMinutes,
  metricPeople,
  differenceLabel,
  detailsLabel,
}: {
  id: string;
  title: string;
  description: string;
  compositionLabel: string;
  composition: string;
  processLabel: string;
  process: string;
  pointsLabel: string;
  points: string;
  teamSize: string;
  collection: string;
  sorting: string;
  difference: string;
  metricTeamSize: string;
  metricCollection: string;
  metricSorting: string;
  metricMinutes: string;
  metricPeople: string;
  differenceLabel: string;
  detailsLabel: string;
}) {
  return (
    <div id={id} className="scroll-mt-24">
    <CmmCard
      as="article"
      tone="emerald"
      variant="glass"
      className="flex min-w-0 flex-col gap-4 border-emerald-200/80 p-5"
      data-testid={`spogomi-format-card-${id}`}
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
          <CmmIcon icon={id === "casual" ? Timer : Trophy} size="lg" />
        </span>
        <div className="min-w-0">
          <h3 className="text-xl font-black text-emerald-950">{title}</h3>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2" data-testid="spogomi-format-metrics">
        <FormatMetric icon={Users} label={metricTeamSize} value={teamSize} suffix={metricPeople} />
        <FormatMetric icon={Footprints} label={metricCollection} value={collection} suffix={metricMinutes} />
        <FormatMetric icon={Scale} label={metricSorting} value={sorting} suffix={metricMinutes} />
      </dl>
      <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-950">
        <span className="font-black">{differenceLabel} :</span> {difference}
      </p>
      <CmmDisclosure summary={detailsLabel} tone="emerald" size="sm" defaultOpen>
        <div className="space-y-3 text-sm leading-6 text-slate-900">
          <p>{description}</p>
          <dl className="space-y-2">
            <div><dt className="font-black text-slate-950">{compositionLabel}</dt><dd>{composition}</dd></div>
            <div><dt className="font-black text-slate-950">{processLabel}</dt><dd>{process}</dd></div>
            <div><dt className="font-black text-slate-950">{pointsLabel}</dt><dd>{points}</dd></div>
          </dl>
        </div>
      </CmmDisclosure>
    </CmmCard>
    </div>
  );
}

function FormatMetric({
  icon,
  label,
  value,
  suffix,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  suffix: string;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-emerald-100 bg-white/80 px-2 py-3 text-center">
      <CmmIcon icon={icon} size="sm" className="mx-auto text-emerald-700" />
      <dt className="mt-2 text-xs font-black uppercase tracking-[0.1em] text-slate-600">{label}</dt>
      <dd className="mt-1 whitespace-nowrap text-2xl font-black leading-none text-emerald-950">
        {value}
        <span className="ml-1 text-xs font-bold text-slate-600">{suffix}</span>
      </dd>
    </div>
  );
}
