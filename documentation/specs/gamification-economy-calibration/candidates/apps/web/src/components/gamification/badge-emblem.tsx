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
const MATERIALS = {
  locked: "text-slate-600 dark:text-slate-300",
  stone: "text-stone-700 dark:text-stone-200",
  bronze: "text-amber-800 dark:text-amber-300",
  silver: "text-slate-700 dark:text-slate-200",
  gold: "text-yellow-800 dark:text-yellow-300",
  emerald: "text-emerald-800 dark:text-emerald-300",
  opal: "text-violet-800 dark:text-violet-300",
  jasper: "text-orange-900 dark:text-orange-300",
  amethyst: "text-purple-800 dark:text-purple-300",
  sapphire: "text-blue-800 dark:text-blue-300",
  ruby: "text-rose-800 dark:text-rose-300",
  talc: "text-slate-600 dark:text-slate-300",
  gypsum: "text-slate-700 dark:text-slate-200",
  calcite: "text-stone-700 dark:text-stone-200",
  fluorite: "text-violet-800 dark:text-violet-300",
  apatite: "text-teal-800 dark:text-teal-300",
  orthoclase: "text-amber-800 dark:text-amber-300",
  quartz: "text-rose-800 dark:text-rose-300",
  topaz: "text-pink-800 dark:text-pink-300",
  corundum: "text-red-800 dark:text-red-300",
  diamond: "text-sky-800 dark:text-sky-300",
} as const satisfies Record<BadgeMaterial,string>;

/** A static, lightweight emblem; adjacent mission and grade text remains authoritative. */
export function BadgeEmblem({ missionId, label, acquired, rank, compact = false }: {
  missionId: string; label: string; acquired: boolean; rank?: number; compact?: boolean;
}) {
  const identity = getBadgeVisualIdentity(missionId) ?? { scale: "legacy" as const, icon: "award" };
  const material = badgeMaterial(rank, acquired, missionId);
  return (
    <span role="img" aria-label={label} data-badge-mission={missionId} data-badge-scale={identity.scale} data-badge-material={material}
      className={`relative inline-grid shrink-0 place-items-center ${compact ? "h-12 w-12" : "h-16 w-16"} ${MATERIALS[material]}`}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 64 64" className="absolute inset-0 h-full w-full">
        <path d={FRAMES[identity.scale]} className="fill-slate-50 dark:fill-slate-950" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d={FRAMES[identity.scale]} transform="translate(6.4 6.4) scale(.8)" fill="currentColor" fillOpacity={acquired ? .13 : .04} stroke="currentColor" strokeOpacity=".4" strokeWidth="1.25" strokeLinejoin="round" />
      </svg>
      <span aria-hidden="true" className="relative -mt-1"><BadgePictogram name={identity.icon} size={compact ? 19 : 25} /></span>
      {rank !== undefined ? <span aria-hidden="true" className="absolute -bottom-1 rounded-full border border-current bg-white px-1.5 text-[10px] font-bold tabular-nums dark:bg-slate-950">{rank}</span> : null}
    </span>
  );
}
