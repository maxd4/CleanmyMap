import { FreePlanServicesMethodologyVisual } from "@/components/sections/rubriques/free-plan-services-methodology-visual";

type ReportsQuotaProjection = Awaited<ReturnType<typeof import("@/app/(app)/reports/reports-quota-projection").loadReportsQuotaProjection>>;

export function ReportsServiceQuotas({ data, isFrench }: { data: ReportsQuotaProjection; isFrench: boolean }) {
  return <section className="space-y-6" aria-labelledby="reports-quotas-title">
    <header><h2 id="reports-quotas-title" className="text-2xl font-bold">{isFrench ? "Quotas des services" : "Service quotas"}</h2><p className="cmm-text-body">{isFrench ? "État des quotas à partir des projections publiques disponibles. Cette consultation ne lance aucune capture." : "Quota status from available public projections. Viewing this page does not start a capture."}</p></header>
    {!data.available ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">{isFrench ? "La projection publique des services est indisponible." : "The public service projection is unavailable."}</p> : null}
    <FreePlanServicesMethodologyVisual services={data.services} impactTotals={data.impactTotals} githubStats={null} isFrench={isFrench} initialTab="quota" displayMode="quota" sectionId="reports-service-quotas" />
  </section>;
}
