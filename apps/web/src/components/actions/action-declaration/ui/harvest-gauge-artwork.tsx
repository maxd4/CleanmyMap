import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function GaugeArtwork({ icon: GaugeIcon, colorClass, testId, normalized, hasReference, dividerClass, benchmarkLabel, referenceLabel, helpId, helpOpen, onHelpToggle }: {
  icon: LucideIcon; colorClass: string; testId: string; normalized: number; hasReference: boolean; dividerClass: string;
  benchmarkLabel?: string; referenceLabel: string; helpId: string; helpOpen: boolean; onHelpToggle: () => void;
}) {
  return <div className="relative size-[clamp(9rem,18vw,13rem)] max-w-full shrink-0" data-testid={`${testId}-icon`} data-fill-percent={Math.round(normalized * 100)}>
    <GaugeIcon size={208} strokeWidth={1.35} className="absolute inset-0 h-full w-full text-slate-600/80" aria-hidden="true" />
    <div className="absolute inset-0 overflow-hidden transition-[clip-path] duration-500 ease-out motion-reduce:transition-none" style={{ clipPath: `inset(${100 - normalized * 100}% 0 0 0)` }} aria-hidden="true">
      <GaugeIcon size={208} strokeWidth={1.35} className={cn(colorClass, "h-full w-full fill-current")} />
    </div>
    {hasReference ? <div className="absolute inset-x-1 top-1/2 -translate-y-1/2">
      <div className={cn("h-1 rounded-full bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.22)]", dividerClass)} aria-hidden="true" />
      <button
        type="button"
        aria-expanded={helpOpen}
        aria-controls={helpId}
        aria-label={`Expliquer ${referenceLabel}`}
        onClick={onHelpToggle}
        className="absolute left-1/2 top-1/2 flex max-w-[96%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white px-2 py-1 text-xs font-black leading-3 text-slate-800 shadow-sm outline-none transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
      >
        Moyenne · {benchmarkLabel}
      </button>
    </div> : null}
  </div>;
}
