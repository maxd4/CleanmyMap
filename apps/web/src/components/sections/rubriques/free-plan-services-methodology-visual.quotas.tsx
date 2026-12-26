"use client";

import { Bell, CreditCard, ExternalLink, Globe, PieChart } from "lucide-react";
import type { GitHubRepositoryStats } from "@/lib/domain/github-repository-stats";
import { formatServiceQuotaStateLabel } from "@/lib/environmental-impact-estimator/service-risk";
import { cn } from "@/lib/utils";
import { TAB_ITEMS, type MethodologyTabKey, type QuotaDisplayServiceKey } from "./free-plan-services-methodology-visual.data";
import { QuotaMetricRow, ServiceIconCard, TabPill } from "./free-plan-services-methodology-visual.cards";
import {
  formatFallbackStatusLabel,
  formatImpactKg,
  getPlanTone,
  getStateTone,
} from "./free-plan-services-methodology-visual.logic";

type DisplayedService = ReturnType<
  typeof import("./free-plan-services-methodology-visual.logic").buildDisplayedServices
>[number];

function getMonthlyCoverageLabel(displayedServices: DisplayedService[], isFrench: boolean): string {
  const measuredServices = displayedServices.filter(
    (service) => service.service?.monthlyKgCo2eProxy !== null && service.service?.monthlyKgCo2eProxy !== undefined,
  );
  const totalMonthlyKgCo2eProxy = measuredServices.reduce(
    (sum, service) => sum + (service.service?.monthlyKgCo2eProxy as number),
    0,
  );
  if (measuredServices.length === 0) {
    return isFrench
      ? `NA (aucune mesure connue sur ${displayedServices.length} service${displayedServices.length > 1 ? "s" : ""})`
      : `NA (no known measure across ${displayedServices.length} service${displayedServices.length > 1 ? "s" : ""})`;
  }
  if (measuredServices.length === displayedServices.length) {
    return isFrench
      ? `${formatImpactKg(totalMonthlyKgCo2eProxy)} (couverture complète)`
      : `${formatImpactKg(totalMonthlyKgCo2eProxy)} (complete coverage)`;
  }
  return isFrench
    ? `${formatImpactKg(totalMonthlyKgCo2eProxy)} (${measuredServices.length}/${displayedServices.length} services mesurés · couverture partielle)`
    : `${formatImpactKg(totalMonthlyKgCo2eProxy)} (${measuredServices.length}/${displayedServices.length} services measured · partial coverage)`;
}

type Props = {
  displayedServices: DisplayedService[];
  githubStats?: GitHubRepositoryStats | null;
  isFrench: boolean;
  sectionId?: string;
  activeTab: MethodologyTabKey;
  onTabChange: (tab: MethodologyTabKey) => void;
  selectedKey: QuotaDisplayServiceKey;
  onSelect: (key: QuotaDisplayServiceKey) => void;
  hoveredKey: QuotaDisplayServiceKey | null;
  onHover: (key: QuotaDisplayServiceKey | null) => void;
  allowTabSwitch?: boolean;
};

function SelectedQuotaSummary({
  selectedService,
  isFrench,
}: {
  selectedService: DisplayedService | null;
  isFrench: boolean;
}) {
  const SelectedIcon = selectedService?.icon ?? PieChart;

  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-4">
        <div
          className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50"
          style={{
            color: selectedService?.accent ?? "#0f172a",
            boxShadow: selectedService
              ? `inset 0 0 0 1px ${selectedService.accent}1c`
              : undefined,
          }}
        >
          <SelectedIcon size={28} />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h4 className="text-2xl font-black text-slate-950">
              {selectedService?.label ?? "NA"}
            </h4>
            <QuotaPlanBadges selectedService={selectedService} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span>
              {isFrench
                ? "Survolez une carte pour afficher le détail"
                : "Hover a card to reveal details"}
            </span>
            <span className="text-slate-300">•</span>
            <span>
              {isFrench
                ? "Le clic conserve le dernier service consulté."
                : "Click keeps the last viewed service."}
            </span>
          </div>
        </div>
      </div>

      <QuotaStateBadge selectedService={selectedService} />
    </div>
  );
}

function QuotaPlanBadges({ selectedService }: { selectedService: DisplayedService | null }) {
  return (
    <>
      <span
        className={cn(
          "rounded-full border px-3 py-1 text-[11px] font-semibold capitalize",
          getPlanTone(selectedService?.planType ?? "NA"),
        )}
      >
        {selectedService?.planType ?? "NA"}
      </span>
      {selectedService?.price && selectedService.price !== "NA" ? (
        <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-700">
          {selectedService.price}
        </span>
      ) : null}
    </>
  );
}

function QuotaStateBadge({ selectedService }: { selectedService: DisplayedService | null }) {
  const stateLabel = selectedService?.state === "NA"
    ? formatFallbackStatusLabel("quota")
    : selectedService
      ? formatServiceQuotaStateLabel(selectedService.state)
      : formatFallbackStatusLabel("quota");

  return (
    <div className="flex items-center gap-2">
      <span
        className={cn(
          "rounded-full border px-3 py-1 text-[11px] font-semibold capitalize",
          getStateTone(selectedService?.state ?? "NA"),
        )}
      >
        {stateLabel}
      </span>
    </div>
  );
}

function QuotaServiceLink({ selectedService }: { selectedService: DisplayedService }) {
  if (!selectedService.linkHref) return null;

  return (
    <a
      href={selectedService.linkHref}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-[11px] font-black uppercase tracking-[0.18em] text-rose-700 transition hover:bg-rose-100"
      aria-describedby="cmm-new-tab-hint"
    >
      <ExternalLink size={14} />
      {selectedService.linkLabel ?? "Ouvrir le repo"}
    </a>
  );
}

function SelectedQuotaDetails({
  selectedService,
  isFrench,
}: {
  selectedService: DisplayedService | null;
  isFrench: boolean;
}) {
  return (
    <div className="mt-6 space-y-4">
      {selectedService?.service && selectedService.metrics.length > 0 ? (
        <div className="space-y-3">
          {selectedService.metrics.map((metric) => (
            <QuotaMetricRow key={metric.key} metric={metric} />
          ))}
        </div>
      ) : null}

      {selectedService && selectedService.details.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {selectedService.details.map((detail) => (
              <span
                key={detail}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600"
              >
                {detail}
              </span>
            ))}
          </div>

          <QuotaServiceLink selectedService={selectedService} />
        </div>
      ) : selectedService?.service && selectedService.metrics.length === 0 ? (
        <div className="space-y-4">
          <QuotaServiceLink selectedService={selectedService} />
        </div>
      ) : (
        <div className="rounded-[1.75rem] border border-dashed border-slate-200 bg-slate-50 p-5">
          <p className="text-lg font-black text-slate-950">
            {formatFallbackStatusLabel("quota")}
          </p>
          <p className="cmm-text-small cmm-text-secondary mt-2">
            {isFrench
              ? "Aucune donnée de quota n'est branchée pour ce service dans le repo."
              : "No quota data is connected for this service in the repo."}
          </p>
        </div>
      )}
    </div>
  );
}

function QuotaPanelHeading({
  title,
  subtitle,
  activeTab,
  onTabChange,
  allowTabSwitch,
  isFrench,
}: {
  title: string;
  subtitle: string;
  activeTab: MethodologyTabKey;
  onTabChange: (tab: MethodologyTabKey) => void;
  allowTabSwitch: boolean;
  isFrench: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-3">
        <p className="text-xs font-black uppercase tracking-[0.28em] text-rose-900">
          {isFrench ? "Pilotage des quotas" : "Quota pilot"}
        </p>
        <h3 className="max-w-4xl text-3xl font-black tracking-tight text-slate-950 md:text-5xl">
          {title}
        </h3>
        <p className="cmm-text-body max-w-3xl">{subtitle}</p>
      </div>
      {allowTabSwitch ? (
        <div className="flex flex-wrap gap-3">
          {TAB_ITEMS.map((tab) => (
            <TabPill
              key={tab.key}
              tab={tab}
              active={tab.key === activeTab}
              onClick={() => onTabChange(tab.key)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function QuotaServiceSelector({
  displayedServices,
  activeKey,
  onSelect,
  onHover,
  githubStats,
  isFrench,
}: {
  displayedServices: DisplayedService[];
  activeKey: QuotaDisplayServiceKey;
  onSelect: Props["onSelect"];
  onHover: Props["onHover"];
  githubStats?: GitHubRepositoryStats | null;
  isFrench: boolean;
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        {displayedServices.map((service) => (
          <ServiceIconCard
            key={service.key}
            service={service}
            selected={service.key === activeKey}
            onSelect={onSelect}
            onHover={onHover}
          />
        ))}
      </div>
      {githubStats ? (
        <div className="flex justify-end">
          <a
            href={githubStats.htmlUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-[11px] font-black uppercase tracking-[0.18em] text-slate-600 shadow-[0_10px_30px_-24px_rgba(15,23,42,0.24)] transition hover:border-slate-300 hover:text-slate-900"
            aria-describedby="cmm-new-tab-hint"
          >
            <ExternalLink size={14} />
            {isFrench ? "Ouvrir le repo GitHub" : "Open GitHub repo"}
          </a>
        </div>
      ) : null}
    </>
  );
}

function QuotaSummaryCards({
  displayedServices,
  isFrench,
}: {
  displayedServices: DisplayedService[];
  isFrench: boolean;
}) {
  const paidPlansCount = displayedServices.filter((service) => service.planType === "payant").length;
  const nearLimitCount = displayedServices.filter(
    (service) => service.state === "proche limite" || service.state === "dépassé",
  ).length;

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <article className="flex items-center gap-4 rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-[0_12px_30px_-26px_rgba(15,23,42,0.24)]">
        <div className="flex h-16 w-16 items-center justify-center rounded-[1.5rem] bg-rose-50 text-rose-600">
          <Globe size={28} />
        </div>
        <div>
          <p className="text-sm text-slate-600">{isFrench ? "Services suivis" : "Tracked services"}</p>
          <p className="mt-1 text-4xl font-black text-rose-600">{displayedServices.length}</p>
        </div>
      </article>
      <article className="flex items-center gap-4 rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-[0_12px_30px_-26px_rgba(15,23,42,0.24)]">
        <div className="flex h-16 w-16 items-center justify-center rounded-[1.5rem] bg-rose-50 text-rose-600">
          <CreditCard size={28} />
        </div>
        <div>
          <p className="text-sm text-slate-600">{isFrench ? "Plans payants" : "Paid plans"}</p>
          <p className="mt-1 text-4xl font-black text-rose-600">{paidPlansCount}</p>
        </div>
      </article>
      <article className="flex items-center gap-4 rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-[0_12px_30px_-26px_rgba(15,23,42,0.24)]">
        <div className="flex h-16 w-16 items-center justify-center rounded-[1.5rem] bg-rose-50 text-rose-600">
          <Bell size={28} />
        </div>
        <div>
          <p className="text-sm text-slate-600">
            {isFrench ? "Services proches d'une limite" : "Services near a limit"}
          </p>
          <p className="mt-1 text-4xl font-black text-rose-600">{nearLimitCount}</p>
        </div>
      </article>
    </div>
  );
}

function QuotaMethodologyLink({ isFrench }: { isFrench: boolean }) {
  return (
    <section className="rounded-[1.75rem] border border-rose-200 bg-rose-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.22em] text-rose-900">
            {isFrench ? "Documentation consultable" : "Consultable documentation"}
          </p>
          <h4 className="mt-1 text-lg font-black tracking-tight text-slate-950">
            {isFrench ? "Méthodologie de lecture des quotas" : "Quota reading methodology"}
          </h4>
        </div>
        <p className="cmm-text-caption cmm-text-muted">
          {isFrench
            ? "Le document s'ouvre dans le lecteur de documentation du site."
            : "The document opens in the site documentation viewer."}
        </p>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-1">
        <a
          href="/docs/plans/rapport_impact/quotas_plans_methodologie.md"
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby="cmm-new-tab-hint"
          className="rounded-2xl border border-rose-200 bg-white px-4 py-4 transition hover:border-rose-300 hover:bg-rose-50"
        >
          <p className="text-sm font-black text-slate-950">
            {isFrench ? "Consulter la fiche quota" : "Open the quota guide"}
          </p>
          <p className="cmm-text-caption cmm-text-muted mt-2">
            {isFrench
              ? "Lecture des plans, des limites réelles et de la règle NA quand la donnée manque."
              : "Reading of plans, real limits, and the NA rule when data is missing."}
          </p>
          <p className="mt-3 text-xs font-black uppercase tracking-[0.18em] text-rose-900">
            quotas_plans_methodologie.md
          </p>
        </a>
      </div>
    </section>
  );
}

function QuotaInterpretationNote({ isFrench, totalMonthlyCoverageLabel }: { isFrench: boolean; totalMonthlyCoverageLabel: string }) {
  return (
    <div className="cmm-text-body rounded-[1.75rem] border border-slate-200 bg-slate-50 p-4">
      {isFrench ? (
        <>
          Les services de développement IA restent hors quotas web et doivent apparaître en ACV avec le badge{" "}
          <span className="font-semibold text-slate-800">Inclus ACV / Hors production / Hors quotas web</span>.{" "}
          Les données absentes restent affichées avec un libellé sobre. Le total mensuel affiché ici est{" "}
          <span className="font-semibold text-slate-800">{totalMonthlyCoverageLabel}</span>.
        </>
      ) : (
        <>
          Development AI services stay outside web quotas and must appear in ACV with the badge{" "}
          <span className="font-semibold text-slate-800">Included in LCA / Outside production / Outside web quotas</span>.{" "}
          Missing data remains shown with a sober label. The monthly total shown here is{" "}
          <span className="font-semibold text-slate-800">{totalMonthlyCoverageLabel}</span>.
        </>
      )}
    </div>
  );
}

export function FreePlanServicesMethodologyVisualQuotas({
  displayedServices,
  githubStats,
  isFrench,
  sectionId = "impact-services",
  activeTab,
  onTabChange,
  selectedKey,
  onSelect,
  hoveredKey,
  onHover,
  allowTabSwitch = true,
}: Props) {
  const activeKey = hoveredKey ?? selectedKey;
  const selectedService =
    displayedServices.find((service) => service.key === activeKey) ?? displayedServices[0] ?? null;
  const totalMonthlyCoverageLabel = getMonthlyCoverageLabel(displayedServices, isFrench);
  const title = isFrench ? "Quotas & plans des services web" : "Web services quotas and plans";
  const subtitle = isFrench
    ? "L'onglet quotas répond à une seule question: est-ce qu'un service risque de dépasser son plan ? GitHub est relié au dépôt réel."
    : "The quota tab answers one question: is a service at risk of exceeding its plan? GitHub is linked to the real repository.";

  return (
    <section
      id={sectionId}
      className="rounded-[2.75rem] border border-slate-200 bg-white p-6 text-slate-900 shadow-[0_24px_70px_-42px_rgba(15,23,42,0.24)] md:p-8"
    >
      <div className="space-y-7">
        <QuotaPanelHeading
          title={title}
          subtitle={subtitle}
          activeTab={activeTab}
          onTabChange={onTabChange}
          allowTabSwitch={allowTabSwitch}
          isFrench={isFrench}
        />
        <QuotaServiceSelector
          displayedServices={displayedServices}
          activeKey={activeKey}
          onSelect={onSelect}
          onHover={onHover}
          githubStats={githubStats}
          isFrench={isFrench}
        />
        <div className="rounded-[2.25rem] border border-slate-200 bg-white p-5 shadow-[0_18px_45px_-34px_rgba(15,23,42,0.28)]">
          <SelectedQuotaSummary selectedService={selectedService} isFrench={isFrench} />
          <SelectedQuotaDetails selectedService={selectedService} isFrench={isFrench} />
        </div>
        <QuotaSummaryCards displayedServices={displayedServices} isFrench={isFrench} />
        <QuotaMethodologyLink isFrench={isFrench} />
        <QuotaInterpretationNote
          isFrench={isFrench}
          totalMonthlyCoverageLabel={totalMonthlyCoverageLabel}
        />
      </div>
    </section>
  );
}
