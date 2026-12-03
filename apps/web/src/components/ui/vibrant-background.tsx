"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import {
  BACKDROP_TONES,
  resolveBackdropToneKey,
  type BackdropToneKey,
} from "@/lib/ui/backdrop-tone";
import { resolvePageSurfacePalette } from "@/lib/ui/page-families/surface-palette";

export type VibrantBackgroundProps = {
  initialToneKey?: BackdropToneKey | null;
};

export function VibrantBackground({ initialToneKey = null }: VibrantBackgroundProps) {
  const pathname = usePathname();
  const { displayMode, hasResolvedClientPreferences } = useSitePreferences();
  const toneKey = resolveBackdropToneKey(pathname) ?? initialToneKey;

  // Palette and button variables remain active in every mode; only the legacy decorative layers are optional.
  if (resolvePageSurfacePalette(pathname) || !toneKey || !hasResolvedClientPreferences || displayMode !== "exhaustif") {
    return null;
  }

  const tone = BACKDROP_TONES[toneKey];

  return (
    <div aria-hidden="true" data-cmm-decorative-backdrop className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute inset-0" style={{ backgroundColor: tone.canvas }} />
      <div className="absolute inset-0" style={{ backgroundImage: tone.bloom }} />
      <div className="absolute inset-0" style={{ backgroundImage: tone.wash }} />
      <div
        className="absolute -top-48 left-1/2 h-[34rem] w-[34rem] -translate-x-1/2 rounded-full blur-[110px]"
        style={{ background: tone.haloOne }}
      />
      <div
        className="absolute -left-28 top-28 h-[26rem] w-[26rem] rounded-full blur-[120px]"
        style={{ background: tone.haloTwo }}
      />
      <div
        className="absolute bottom-0 right-0 h-[24rem] w-[24rem] rounded-full blur-[120px]"
        style={{ background: tone.haloThree }}
      />
    </div>
  );
}
