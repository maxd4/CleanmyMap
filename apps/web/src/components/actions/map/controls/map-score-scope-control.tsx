"use client";

import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";

type MapScoreScopeControlProps = {
  value: PollutionScoreScope;
  onChange: (scope: PollutionScoreScope) => void;
  locale?: "fr" | "en";
};

export function MapScoreScopeControl({
  value,
  onChange,
  locale = "fr",
}: MapScoreScopeControlProps) {
  return (
    <div
      className="inline-flex max-w-full flex-wrap items-center justify-end gap-1 rounded-xl border border-slate-200/70 bg-white/90 p-1.5 shadow-lg backdrop-blur-xl dark:border-slate-700/70 dark:bg-slate-950/90"
      role="group"
      aria-label={locale === "en" ? "Score reference" : "Référence du score"}
    >
      <span className="px-2 text-sm font-semibold text-slate-600 dark:text-slate-300">
        {locale === "en" ? "Score reference" : "Référence du score"}
      </span>
      {(["global", "department"] as const).map((option) => (
        <button
          key={option}
          type="button"
          className={[
            "min-h-11 rounded-xl px-3 py-2 text-sm font-semibold transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-1 sm:px-3",
            value === option
              ? "bg-sky-800 text-white dark:bg-sky-400 dark:text-slate-950"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
          ].join(" ")}
          aria-pressed={value === option}
          onClick={() => onChange(option)}
        >
          {option === "global" ? "Global" : locale === "en" ? "Department" : "Département"}
        </button>
      ))}
    </div>
  );
}
