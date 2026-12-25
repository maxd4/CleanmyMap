import Image from "next/image";
import type { Locale } from "@/lib/ui/preferences";

export function ReportsExportConfirmationDetails({
  locale,
  estimatedPageCount,
  isMarkdown,
  quotaSummary,
}: {
  locale: Locale;
  estimatedPageCount: number;
  isMarkdown: boolean;
  quotaSummary: string;
}) {
  const isFrench = locale === "fr";
  const pages = new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US").format(estimatedPageCount);

  return (
    <div className="space-y-3">
      <p className="text-sm leading-5 text-slate-700">
        <strong>{isFrench ? "Estimation" : "Estimate"} :</strong>{" "}
        {isFrench ? `environ ${pages} page${estimatedPageCount > 1 ? "s" : ""}` : `about ${pages} page${estimatedPageCount === 1 ? "" : "s"}`}
        {isFrench
          ? " pour le PDF associé; les tableaux longs peuvent augmenter ce nombre."
          : " for the related PDF; long tables may increase this count."}
      </p>
      {isMarkdown ? (
        <p className="text-sm leading-5 text-slate-700">
          {isFrench
            ? "Le fichier Markdown n’a pas de pagination intrinsèque; ce nombre estime le PDF associé."
            : "Markdown has no intrinsic pagination; this estimates the related PDF."}
        </p>
      ) : null}
      <p className="text-sm leading-5 text-slate-700">
        <strong>{isFrench ? "Limites appliquées" : "Applied limits"} :</strong> {quotaSummary}
      </p>
      <figure className="rounded-xl border border-slate-200 bg-slate-50 p-2">
        <Image
          src="/reports/report-page-type-synthetic.v1.svg"
          alt={isFrench
            ? "Aperçu d’une page type de rapport avec données entièrement synthétiques"
            : "Preview of a report page type with entirely synthetic data"}
          width={630}
          height={891}
          className="mx-auto h-60 w-full rounded-lg border border-slate-200 bg-white object-contain"
          unoptimized
        />
        <figcaption className="px-1 pt-2 text-center text-xs text-slate-600">
          {isFrench
            ? "Page type synthétique, identique pour tous; aucun rapport utilisateur n’est affiché."
            : "Synthetic page type, identical for everyone; no user report is shown."}
        </figcaption>
      </figure>
    </div>
  );
}
