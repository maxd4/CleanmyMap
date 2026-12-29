"use client";

import { lazy, Suspense } from "react";
import type { Locale } from "@/lib/ui/preferences";

const ReportPdfAudit = lazy(async () => {
  const auditModule = await import("@/components/reports/report-pdf-audit");
  return { default: auditModule.ReportPdfAudit };
});

export function DeferredReportPdfAudit({ locale = "fr" }: { locale?: Locale }) {
  return (
    <Suspense
      fallback={
        <div
          className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-700"
          role="status"
          aria-live="polite"
        >
          {locale === "fr" ? "Chargement de l’audit PDF…" : "Loading the PDF audit…"}
        </div>
      }
    >
      <ReportPdfAudit locale={locale} />
    </Suspense>
  );
}
