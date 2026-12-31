"use client";

import type { ReactNode } from "react";
import type { QuestDisplayMode, QuestLocale } from "@/lib/gamification/quest/quest-types";

type QuestHotspotTarget = Readonly<{
  xPercent: number;
  yPercent: number;
  label: string;
}>;

type QuestHotspotFrameProps = Readonly<{
  children: ReactNode;
  target: QuestHotspotTarget;
  locale: QuestLocale;
  displayMode: QuestDisplayMode;
  onActivate: () => void;
}>;

const MIN_HOTSPOT_TARGET_PX = 44;

function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50;
}

function fallbackLabel(locale: QuestLocale): string {
  return locale === "fr" ? "Activer cette zone" : "Activate this area";
}

function hotspotClasses(displayMode: QuestDisplayMode): string {
  if (displayMode === "exhaustif") {
    return "border-2 cmm-surface-muted";
  }
  if (displayMode === "minimaliste") {
    return "border-2 cmm-surface-muted";
  }
  return "border cmm-surface-muted";
}

export function QuestHotspotFrame({
  children,
  target,
  locale,
  displayMode,
  onActivate,
}: QuestHotspotFrameProps) {
  const leftPercent = clampPercent(target.xPercent);
  const topPercent = clampPercent(target.yPercent);

  return (
    <div className="relative inline-block max-w-full align-middle" data-display-mode={displayMode}>
      {children}
      <button
        type="button"
        lang={locale}
        aria-label={target.label.trim() || fallbackLabel(locale)}
        onClick={onActivate}
        data-hotspot-x={leftPercent}
        data-hotspot-y={topPercent}
        className={`absolute z-10 inline-flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${hotspotClasses(displayMode)}`}
        style={{
          left: `${leftPercent}%`,
          top: `${topPercent}%`,
          minWidth: MIN_HOTSPOT_TARGET_PX,
          minHeight: MIN_HOTSPOT_TARGET_PX,
        }}
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current" />
      </button>
    </div>
  );
}
