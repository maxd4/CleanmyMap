import Link from "next/link";
import { BarChart3, FileText, Brain, Gauge, ScanSearch } from "lucide-react";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import type { Locale } from "@/lib/ui/preferences";

export type ReportsPageTabId = "generation" | "analysis" | "empreinte-ia" | "quotas" | "pdf-audit";

type ReportsPageTabsProps = {
  activeTab: ReportsPageTabId;
  locale?: Locale;
  preservedParams?: { actionId?: string; resumeId?: string; detail?: boolean };
};

const TAB_DEFINITIONS: Array<{
  id: ReportsPageTabId;
  label: string;
  icon: typeof FileText;
}> = [
  {
    id: "generation",
    label: "Génération",
    icon: FileText,
  },
  {
    id: "analysis",
    label: "Analyse",
    icon: BarChart3,
  },
  {
    id: "empreinte-ia",
    label: "Mon empreinte IA",
    icon: Brain,
  },
  {
    id: "quotas",
    label: "Quotas des services",
    icon: Gauge,
  },
  {
    id: "pdf-audit",
    label: "Contrôle PDF IA",
    icon: ScanSearch,
  },
];

export function resolveReportsTab(
  requestedTab: string | undefined,
): ReportsPageTabId {
  if (requestedTab === "analysis" || requestedTab === "pilotage") {
    return "analysis";
  }
  if (requestedTab === "files" || requestedTab === "library") return "generation";
  if (requestedTab === "empreinte-ia") return "empreinte-ia";
  if (requestedTab === "quotas") return "quotas";
  if (requestedTab === "pdf-audit") return "pdf-audit";

  return "generation";
}

export function ReportsPageTabs({ activeTab, locale = "fr", preservedParams }: ReportsPageTabsProps) {
  return (
    <nav
      aria-label="Onglets des rapports"
      data-testid="reports-page-tabs"
      className={tabStripClassName("family", "grid-cols-2 sm:grid-cols-5")}
    >
      {TAB_DEFINITIONS.map((tab) => {
        const Icon = tab.icon;
        const active = activeTab === tab.id;
        const query = new URLSearchParams({ tab: tab.id });
        if (preservedParams?.actionId) query.set("actionId", preservedParams.actionId);
        if (preservedParams?.resumeId) query.set("resumeId", preservedParams.resumeId);
        if (preservedParams?.detail) query.set("detail", "1");
        const href = `?${query.toString()}`;

        return (
          <Link
            key={tab.id}
            href={href}
            aria-current={active ? "page" : undefined}
            className={tabItemClassName("family", active)}
          >
            <Icon size={17} aria-hidden="true" className="mr-2 shrink-0" />
            <span>{locale === "fr" ? tab.label : ({ generation: "Generation", analysis: "Analysis", "empreinte-ia": "My AI footprint", quotas: "Service quotas", "pdf-audit": "AI PDF check" } as const)[tab.id]}</span>
          </Link>
        );
      })}
    </nav>
  );
}
