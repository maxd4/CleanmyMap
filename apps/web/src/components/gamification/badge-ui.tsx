import { CmmBadge, type CmmBadgeTone } from "@/components/ui/cmm-badge";

export type GamificationBadgeState = "vide" | "actif" | "debloque";

export function getGamificationBadgeState(current: number, threshold: number): GamificationBadgeState {
  if (!Number.isFinite(current) || current <= 0) {
    return "vide";
  }

  if (!Number.isFinite(threshold) || threshold <= 0) {
    return "actif";
  }

  return current === threshold ? "debloque" : "actif";
}

const BADGE_STATE_TONES: Record<GamificationBadgeState, CmmBadgeTone> = {
  vide: "muted",
  actif: "sky",
  debloque: "emerald",
};

export function GamificationStatePill({ state }: { state: GamificationBadgeState }) {
  const label = state === "vide" ? "Vide" : state === "debloque" ? "Débloqué" : "Actif";

  return (
    <CmmBadge
      tone={BADGE_STATE_TONES[state]}
      size="sm"
      shape="pill"
      className="cmm-badge--on-dark"
    >
      {label}
    </CmmBadge>
  );
}
