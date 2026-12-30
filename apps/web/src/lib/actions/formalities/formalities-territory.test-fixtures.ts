export function resolvedParisTerritory() {
  return {
    commune: { code: "75056", name: "Paris" },
    department: { code: "75", name: "Paris" },
    region: { code: "11", name: "Île-de-France" },
    specialTerritory: { code: "FR-PARIS", name: "Paris" },
    source: "geo.api.gouv.fr" as const,
  };
}
