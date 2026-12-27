import type { GovernanceMonthlyReportRecord } from "@/lib/governance/governance-monthly-report-store";
import { formatStorageBytes } from "@/lib/supabase/storage-usage";

type GovernanceMonthlyReportPanelProps = {
  reports: GovernanceMonthlyReportRecord[];
};

function GovernanceReportMetrics({ report }: { report: GovernanceMonthlyReportRecord }) {
  const { impact, storage } = report.payload;

  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Impact mensuel</p>
        <p className="mt-2 text-2xl font-bold cmm-text-primary">{impact.monthlyKgCo2eProxy?.toFixed(2) ?? "—"} kg</p>
        <p className="mt-1 cmm-text-caption cmm-text-muted">Confiance {impact.confidencePercent?.toFixed(0) ?? "—"}%</p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Stockage total</p>
        <p className="mt-2 text-2xl font-bold cmm-text-primary">{storage.totalLabel}</p>
        <p className="mt-1 cmm-text-caption cmm-text-muted">Sur {storage.quotaLabel}</p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Catégorie dominante</p>
        <p className="mt-2 text-2xl font-bold cmm-text-primary">{storage.topContributionLabel ?? "n/a"}</p>
        <p className="mt-1 cmm-text-caption cmm-text-muted">{formatStorageBytes(storage.topContributionBytes)}</p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Alertes actives</p>
        <p className="mt-2 text-2xl font-bold cmm-text-primary">{storage.businessContributions.alerts.length}</p>
        <p className="mt-1 cmm-text-caption cmm-text-muted">{storage.fastestGrowingLabel ?? "Pas de dérive critique"}</p>
      </div>
    </div>
  );
}

function GovernanceReportNarrative({ report }: { report: GovernanceMonthlyReportRecord }) {
  const { notes, summary, storage } = report.payload;
  const business = storage.businessContributions;

  return (
    <div className="mt-4 grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
      <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Lecture interne</p>
        <ul className="mt-3 space-y-2 cmm-text-small leading-6 cmm-text-secondary">
          {summary.slice(0, 4).map((line) => <li key={line}>• {line}</li>)}
        </ul>
        <p className="mt-4 cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Détails métiers</p>
        <ul className="mt-3 space-y-2">
          {business.items.slice(0, 3).map((item) => (
            <li key={item.id} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold cmm-text-primary">{item.label}</p>
                  <p className="mt-1 cmm-text-caption cmm-text-muted">
                    {formatStorageBytes(item.currentBytes)} · {item.currentCount} fichier{item.currentCount > 1 ? "s" : ""} · {item.currentSharePercent.toFixed(1)}% du total
                  </p>
                </div>
                <p className="text-right text-sm font-semibold cmm-text-primary">
                  {item.deltaBytes > 0 ? "+" : ""}{formatStorageBytes(item.deltaBytes)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Notes de gouvernance</p>
        <ul className="mt-3 space-y-2 cmm-text-small leading-6 cmm-text-secondary">
          {notes.map((note) => <li key={note}>• {note}</li>)}
        </ul>
        <p className="mt-4 cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Référence archivistique</p>
        <p className="mt-2 cmm-text-small leading-6 cmm-text-secondary">
          {business.historyMonths.length} mois consolidés, {business.alerts.length} alerte{business.alerts.length > 1 ? "s" : ""} active{business.alerts.length > 1 ? "s" : ""}.
        </p>
      </section>
    </div>
  );
}

function GovernanceReportLatest({ report }: { report: GovernanceMonthlyReportRecord }) {
  const monthLabel = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(report.reportMonth));

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="mt-2 text-2xl font-bold cmm-text-primary">Archive {monthLabel}</h2>
          <p className="mt-3 max-w-2xl cmm-text-small leading-6 cmm-text-secondary">
            Le PDF mensuel centralise l&apos;impact environnemental, la dérive des plans gratuits et le stockage Supabase pour la gouvernance interne. La vue publique reprend seulement une synthèse lisible; les détails techniques restent ici.
          </p>
        </div>
        <a
          href={`/api/reports/governance-monthly?month=${report.reportMonth}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 cmm-text-small font-black uppercase tracking-[0.18em] text-white transition hover:bg-slate-800"
          aria-describedby="cmm-new-tab-hint"
        >
          Télécharger le PDF
        </a>
      </div>
      <GovernanceReportMetrics report={report} />
      <GovernanceReportNarrative report={report} />
    </div>
  );
}

function GovernanceReportHistory({ reports }: { reports: GovernanceMonthlyReportRecord[] }) {
  return (
    <div className="mt-5 grid gap-3 md:grid-cols-4">
      {reports.slice(0, 4).map((report) => (
        <a
          key={report.reportMonth}
          href={`/api/reports/governance-monthly?month=${report.reportMonth}`}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-xl border border-slate-200 bg-slate-50 p-4 transition hover:border-slate-300 hover:bg-white"
          aria-describedby="cmm-new-tab-hint"
        >
          <p className="text-sm font-semibold cmm-text-primary">
            {new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(report.reportMonth))}
          </p>
          <p className="mt-1 cmm-text-caption cmm-text-muted">
            {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(report.generatedAt))}
          </p>
        </a>
      ))}
    </div>
  );
}

export function GovernanceMonthlyReportPanel({ reports }: GovernanceMonthlyReportPanelProps) {
  const latestReport = reports[0] ?? null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" id="governance-report">
      <p className="cmm-text-caption font-semibold uppercase tracking-[0.14em] cmm-text-muted">Rapport mensuel de gouvernance interne</p>
      {latestReport ? <GovernanceReportLatest report={latestReport} /> : <h2 className="mt-2 text-2xl font-bold cmm-text-primary">Aucun rapport archivé</h2>}
      {reports.length > 0 ? <GovernanceReportHistory reports={reports} /> : null}
    </section>
  );
}
