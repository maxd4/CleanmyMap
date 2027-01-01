export function normalizeExplorerTab(value: string | readonly string[] | undefined): "rubriques" | "cartographie" {
  return value === "cartographie" ? "cartographie" : "rubriques";
}
