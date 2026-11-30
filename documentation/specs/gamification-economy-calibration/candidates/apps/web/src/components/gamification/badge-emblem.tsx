"use client";

import { useId } from "react";
import { BadgePictogram } from "./badge-icon";
import { badgeMaterial, getBadgeVisualIdentity, type BadgeMaterial } from "@/lib/gamification/progression/badge-visual-identity";
import type { GamificationBadgeScale } from "@/lib/gamification/progression/gamification-contract-types";

const FRAMES: Record<GamificationBadgeScale,string> = {
  gem: "M32 3 58 18 58 46 32 61 6 46 6 18Z",
  participant: "M32 4 56 12 54 37Q50 52 32 60 14 52 10 37L8 12Z",
  exploration: "M32 2 41 19 59 23 48 32 59 41 41 45 32 62 23 45 5 41 16 32 5 23 23 19Z",
  atmosphere: "M32 3A29 29 0 1 1 31.99 3Z",
  mohs: "M32 2 51 15 56 38 32 62 8 38 13 15Z",
  learning: "M32 12Q18 3 5 10V51Q20 46 32 57 44 46 59 51V10Q46 3 32 12Z",
  cartography: "M5 17 20 5 42 10 59 5 59 47 43 59 21 54 5 59Z",
  collection: "M32 4 49 9 59 23 59 41 49 55 32 60 15 55 5 41 5 23 15 9Z",
  territorial: "M4 13 18 26 32 8 46 26 60 13 53 53 11 53Z",
  one_shot: "M32 3 40 14 54 12 52 26 61 32 52 40 54 54 40 52 32 61 24 52 10 54 12 40 3 32 12 24 10 10 24 12Z",
  legacy: "M12 6H52Q58 6 58 12V52Q58 58 52 58H12Q6 58 6 52V12Q6 6 12 6Z",
};
// Each material supplies an accent and an opaque, white-text grade cartouche.
// The two reference accents are #D97706 (amber) and #BE123C (ruby).
const MATERIALS = {
  locked: ["text-slate-600 dark:text-slate-300","bg-slate-700"],
  stone: ["text-stone-700 dark:text-stone-200","bg-stone-700"],
  bronze: ["text-[#d97706]","bg-[#b45309]"],
  silver: ["text-slate-700 dark:text-slate-200","bg-slate-700"],
  gold: ["text-[#d97706]","bg-[#b45309]"],
  emerald: ["text-emerald-800 dark:text-emerald-300","bg-emerald-800"],
  opal: ["text-violet-800 dark:text-violet-300","bg-violet-800"],
  jasper: ["text-orange-900 dark:text-orange-300","bg-orange-900"],
  amethyst: ["text-purple-800 dark:text-purple-300","bg-purple-800"],
  sapphire: ["text-blue-800 dark:text-blue-300","bg-blue-800"],
  ruby: ["text-[#be123c]","bg-[#be123c]"],
  talc: ["text-slate-600 dark:text-slate-300","bg-slate-700"],
  gypsum: ["text-slate-700 dark:text-slate-200","bg-slate-700"],
  calcite: ["text-stone-700 dark:text-stone-200","bg-stone-700"],
  fluorite: ["text-violet-800 dark:text-violet-300","bg-violet-800"],
  apatite: ["text-teal-800 dark:text-teal-300","bg-teal-800"],
  orthoclase: ["text-[#d97706]","bg-[#b45309]"],
  quartz: ["text-rose-800 dark:text-rose-300","bg-rose-800"],
  topaz: ["text-pink-800 dark:text-pink-300","bg-pink-800"],
  corundum: ["text-red-800 dark:text-red-300","bg-red-800"],
  diamond: ["text-sky-800 dark:text-sky-300","bg-sky-800"],
} as const satisfies Record<BadgeMaterial, readonly [string,string]>;

// Mission tiles are navigation/identity markers, not acquired grade emblems.
const MISSION_ACCENTS: Record<GamificationBadgeScale,string> = {
  participant: "text-[#b45309] dark:text-[#d97706]",
  gem: "text-rose-700 dark:text-rose-400",
  exploration: "text-emerald-700 dark:text-emerald-300",
  atmosphere: "text-sky-700 dark:text-sky-300",
  mohs: "text-teal-700 dark:text-teal-300",
  learning: "text-indigo-700 dark:text-indigo-300",
  cartography: "text-teal-700 dark:text-teal-300",
  collection: "text-purple-700 dark:text-purple-300",
  territorial: "text-[#b45309] dark:text-[#d97706]",
  one_shot: "text-rose-700 dark:text-rose-400",
  legacy: "text-slate-700 dark:text-slate-300",
};

const ROMAN_RANKS = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX"] as const;

/** Keep small cartouches readable even on the unbounded progressions. */
export function formatBadgeRank(rank: number): string {
  return ROMAN_RANKS[rank - 1] ?? String(rank);
}

type BadgeEmblemProps = {
  missionId: string; label: string; acquired: boolean; rank?: number; compact?: boolean;
  variant?: "emblem" | "mission";
};

/** One static emblem: fixed family silhouette, central mission, material, grade. */
export function BadgeEmblem({ missionId, label, acquired, rank, compact = false, variant = "emblem" }: BadgeEmblemProps) {
  const gradientId = useId();
  const identity = getBadgeVisualIdentity(missionId) ?? { scale: "legacy" as const, icon: "award" };
  const material = badgeMaterial(rank, acquired, missionId);
  const [ink, tab] = MATERIALS[material];
  const size = compact ? "h-12 w-12" : "h-16 w-16";
  if (variant === "mission") {
    return (
      <span role="img" aria-label={label} data-badge-mission={missionId} data-badge-scale={identity.scale} data-badge-variant="mission"
        className={`relative inline-grid shrink-0 place-items-center overflow-hidden rounded-[18%] ${size} ${MISSION_ACCENTS[identity.scale]}`}>
        <span aria-hidden="true" className="absolute inset-0 bg-current opacity-[0.08]" />
        <span aria-hidden="true" className="relative"><BadgePictogram name={identity.icon} size={compact ? 23 : 30} /></span>
      </span>
    );
  }
  const hasRank = rank !== undefined;
  const iconContrast = material === "ruby" ? "dark:text-[#e11d48]" : material === "bronze" || material === "gold" || material === "orthoclase" ? "text-[#b45309] dark:text-[#d97706]" : "";
  return (
    <span role="img" aria-label={label} data-badge-mission={missionId} data-badge-scale={identity.scale} data-badge-material={material}
      data-badge-variant="emblem" data-badge-rank={rank}
      className={`relative inline-flex shrink-0 flex-col items-center ${ink} ${hasRank ? "pb-2.5" : ""}`}>
      <span className={`relative inline-grid place-items-center ${size}`}>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 64 64" className="absolute inset-0 h-full w-full">
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity=".17" />
              <stop offset="55%" stopColor="currentColor" stopOpacity=".13" />
              <stop offset="100%" stopColor="currentColor" stopOpacity=".05" />
            </linearGradient>
          </defs>
          <path d={FRAMES[identity.scale]} fill="currentColor" fillOpacity={acquired ? .12 : .035} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          {acquired ? <path d={FRAMES[identity.scale]} fill={`url(#${gradientId})`} className="exhaustive-only" /> : null}
          <path d={FRAMES[identity.scale]} transform="translate(6.4 6.4) scale(.8)" fill="none" stroke="currentColor" strokeOpacity=".6" strokeWidth="1.25" strokeLinejoin="round" />
        </svg>
        <span aria-hidden="true" className={`relative ${iconContrast}`}><BadgePictogram name={identity.icon} size={compact ? 23 : 30} /></span>
      </span>
      {hasRank ? <span aria-hidden="true" data-badge-grade-cartouche className={`absolute bottom-0 min-w-[42%] rounded-[.45rem] px-1.5 py-0.5 text-center text-[11px] font-bold leading-tight tabular-nums text-white ${tab}`}>{formatBadgeRank(rank)}</span> : null}
    </span>
  );
}
