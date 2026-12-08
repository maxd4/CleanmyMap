export const ANNUAIRE_VIEWS = ["organization", "directory", "map"] as const;
export type AnnuaireView = (typeof ANNUAIRE_VIEWS)[number];

const MAP_ANCHORS = new Set(["#reseau-cleanwalks", "#annuaire-panel-network", "#actors"]);

export function resolveAnnuaireView(tab: string | string[] | null | undefined, hash = ""): AnnuaireView {
  if (tab == null) return MAP_ANCHORS.has(hash) ? "map" : "organization";
  return typeof tab === "string" && ANNUAIRE_VIEWS.some((view) => view === tab)
    ? tab as AnnuaireView
    : "organization";
}

export function buildAnnuaireViewHref(current: URL, view: AnnuaireView): string {
  const url = new URL(current);
  url.searchParams.set("tab", view);
  if (view !== "map" && MAP_ANCHORS.has(url.hash)) url.hash = "";
  return `${url.pathname}${url.search}${url.hash}`;
}
