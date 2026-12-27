import type { RouteGeometry } from "@/lib/route/route-contract";

export function RouteMapProviderNotice({ routeGeometry }: { routeGeometry: RouteGeometry }) {
  if (routeGeometry.mode !== "network" || routeGeometry.provider !== "fossgis-osrm") return null;
  return (
    <p className="border-t border-white/10 bg-slate-950/70 px-4 py-3 text-xs text-slate-200">
      Routage piéton FOSSGIS /{" "}
      <a
        className="underline decoration-emerald-300 underline-offset-2"
        href="https://www.openstreetmap.org"
        rel="noopener noreferrer"
        target="_blank"
        aria-describedby="cmm-new-tab-hint"
      >
        OpenStreetMap
      </a>{" "}·{" "}
      <a
        className="underline decoration-emerald-300 underline-offset-2"
        href="https://www.openstreetmap.org/fixthemap"
        rel="noopener noreferrer"
        target="_blank"
        aria-describedby="cmm-new-tab-hint"
      >
        Corriger la carte
      </a>
    </p>
  );
}
