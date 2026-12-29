import Image from "next/image";
import type { Locale } from "@/lib/ui/preferences";

export function ReportsExportConfirmationDetails({
  locale,
  quotaSummary,
  pageTypeHref = "/reports/report-page-type-synthetic.v1.svg",
}: {
  locale: Locale;
  quotaSummary: string;
  pageTypeHref?: string | null;
  estimatedPageCount?: number;
  isMarkdown?: boolean;
}) {
  const isFrench = locale === "fr";

  return (
    <div className="space-y-3">
      <p className="text-sm leading-5 text-slate-700">
        <strong>{isFrench ? "Limites appliquées" : "Applied limits"} :</strong> {quotaSummary}
      </p>
      {pageTypeHref ? <figure className="rounded-xl border border-slate-200 bg-slate-50 p-2">
        <a
          href={pageTypeHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby="cmm-new-tab-hint"
          className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          <Image
            src="/reports/report-page-type-synthetic.v1.svg"
            alt={isFrench
              ? "Aperçu type commun d’une page de rapport, avec données entièrement synthétiques"
              : "Shared report page type preview with entirely synthetic data"}
            width={630}
            height={891}
            className="mx-auto h-60 w-full rounded-lg border border-slate-200 bg-white object-contain"
            unoptimized
          />
          <span className="mt-2 block text-center text-sm font-semibold text-red-800 underline">
            {isFrench ? "Voir la première page" : "View the first page"}
          </span>
        </a>
        <figcaption className="px-1 pt-2 text-center text-xs text-slate-600">
          {isFrench
            ? "Exemple synthétique public, servi sans génération par utilisateur; ce n’est pas le rendu du futur rapport."
            : "Public synthetic example served without per-user generation; it is not the future report rendering."}
        </figcaption>
      </figure> : <p className="text-sm text-slate-700">{isFrench ? "Aperçu de page indisponible." : "Page preview unavailable."}</p>}
    </div>
  );
}
