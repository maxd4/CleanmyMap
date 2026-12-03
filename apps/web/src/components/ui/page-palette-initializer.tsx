"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { resolveBackdropToneKey } from "@/lib/ui/backdrop-tone";
import { getButtonThemeCssVariables } from "@/lib/ui/button-theme";
import { getSurfacePaletteCssVariables, resolvePageSurfacePalette } from "@/lib/ui/page-families/surface-palette";

/** Keeps shared route palettes active without loading the optional backdrop. */
export function PagePaletteInitializer() {
  const pathname = usePathname();
  const toneKey = resolveBackdropToneKey(pathname);
  const paletteId = resolvePageSurfacePalette(pathname);

  useEffect(() => {
    const variables = getButtonThemeCssVariables(toneKey);
    if (!variables) return;
    for (const [name, value] of Object.entries(variables)) document.body.style.setProperty(name, value);
  }, [toneKey]);

  useEffect(() => {
    if (!paletteId) return;
    const body = document.body;
    const variables = getSurfacePaletteCssVariables(paletteId);
    body.dataset.cmmPagePalette = paletteId;
    for (const [name, value] of Object.entries(variables)) body.style.setProperty(name, value);
    return () => {
      delete body.dataset.cmmPagePalette;
      for (const name of Object.keys(variables)) body.style.removeProperty(name);
    };
  }, [paletteId]);

  if (!paletteId) return null;
  return <div aria-hidden="true" className="cmm-page-canvas pointer-events-none fixed inset-0 -z-10" />;
}
