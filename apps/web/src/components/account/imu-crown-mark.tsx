import { Crown } from "lucide-react";

/** Decorative account marker. Owner identifiers stay on the server. */
export function ImuCrownMark() {
  return (
    <span
      role="img"
      aria-label="Repère IMU"
      className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2 text-xs font-bold tracking-wide text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
    >
      <Crown aria-hidden="true" className="h-3.5 w-3.5" />
      <span>IMU</span>
    </span>
  );
}
