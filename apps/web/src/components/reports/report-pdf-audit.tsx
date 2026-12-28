"use client";

import { useState } from "react";
import { auditReportPdf, type ReportPdfAuditResult } from "@/lib/reports/report-pdf-audit";
import type { Locale } from "@/lib/ui/preferences";

export function ReportPdfAudit({ locale = "fr" }: { locale?: Locale }) {
  const isFrench = locale === "fr";
  const [pdf, setPdf] = useState<File | null>(null);
  const [source, setSource] = useState<File | null>(null);
  const [result, setResult] = useState<ReportPdfAuditResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function runAudit(): Promise<void> {
    if (!pdf || !source) return;
    setPending(true);
    setError(null);
    setResult(null);
    try {
      setResult(await auditReportPdf(pdf, source));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : isFrench ? "Le contrôle local a échoué." : "The local check failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-300 bg-white p-4 text-slate-950 sm:p-6" aria-labelledby="report-pdf-audit-title">
      <header className="space-y-2">
        <h2 id="report-pdf-audit-title" className="text-xl font-bold">{isFrench ? "Contrôler un PDF produit par une IA" : "Check an AI-produced PDF"}</h2>
        <p>{isFrench
          ? "Comparez localement le texte extractible du PDF avec le brief Markdown ou le ZIP CleanMyMap d’origine. Aucun fichier n’est envoyé ni conservé par CleanMyMap."
          : "Compare extractable PDF text locally with the original CleanMyMap Markdown brief or ZIP. CleanMyMap does not upload or retain these files."}</p>
      </header>
      <label className="block space-y-1 text-sm font-semibold">
        <span>{isFrench ? "PDF à contrôler (maximum 10 Mio, 200 pages)" : "PDF to check (maximum 10 MiB, 200 pages)"}</span>
        <input type="file" accept="application/pdf,.pdf" onChange={(event) => { setPdf(event.currentTarget.files?.[0] ?? null); setResult(null); }} />
      </label>
      <label className="block space-y-1 text-sm font-semibold">
        <span>{isFrench ? "Brief Markdown ou paquet ZIP CleanMyMap (maximum 1 Mio)" : "Markdown brief or CleanMyMap ZIP package (maximum 1 MiB)"}</span>
        <input type="file" accept="text/markdown,.md,application/zip,.zip" onChange={(event) => { setSource(event.currentTarget.files?.[0] ?? null); setResult(null); }} />
      </label>
      <button type="button" className="rounded-full bg-slate-900 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={!pdf || !source || pending} onClick={runAudit}>
        {pending ? (isFrench ? "Analyse locale…" : "Checking locally…") : (isFrench ? "Comparer les fichiers" : "Compare files")}
      </button>
      {error ? <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">{error}</p> : null}
      {result ? <section aria-live="polite" className="space-y-3 rounded-xl border border-slate-200 p-3">
        <h3 className="font-bold">{isFrench ? `Résultat partiel — ${result.pageCount} page(s)` : `Partial result — ${result.pageCount} page(s)`}</h3>
        <p className="text-sm">{isFrench ? result.warning : "Partial check: text can be reordered, hidden, or embedded as an image. This is not a scientific certification or a guarantee against hallucinations."}</p>
        <ul className="space-y-2">
          {result.checks.map((check) => <li key={check.id} className="rounded-lg border border-slate-200 p-2 text-sm">
            <p className="font-semibold">{check.label}: {check.status.replaceAll("_", " ")}</p>
            <p>{isFrench ? "Contrôle" : "Check"}: {check.kind === "DETERMINISTE" ? (isFrench ? "déterministe" : "deterministic") : (isFrench ? "heuristique" : "heuristic")}{check.severity ? ` · ${isFrench ? "gravité" : "severity"}: ${check.severity}` : ""}</p>
            {check.expected !== null ? <p>{isFrench ? "Attendu" : "Expected"}: {check.expected}</p> : null}
            {check.extracted !== null ? <p>{isFrench ? "Extrait" : "Extracted"}: {check.extracted}</p> : null}
          </li>)}
        </ul>
      </section> : null}
      <p className="text-xs text-slate-600">{isFrench
        ? "Les PDF scannés ou chiffrés, la mise en page, les images et les interprétations scientifiques ne peuvent pas être certifiés. Un résultat partiel ne signifie jamais que tout le rapport est conforme."
        : "Scanned or encrypted PDFs, layout, images, and scientific interpretations cannot be certified. A partial result never means the entire report is compliant."}</p>
    </section>
  );
}
