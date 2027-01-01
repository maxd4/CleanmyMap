import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionMapItem } from "@/lib/actions/types";
import type { PollutionScoreReferences } from "@/lib/actions/pollution/pollution-score";
import { ActionsMapTable } from "./actions-map-table";

const scoreReferenceState = vi.hoisted(() => ({
  references: null as PollutionScoreReferences | null,
  isLoading: false,
}));

const loadedReferences: PollutionScoreReferences = {
  global: {
    wastePerVolunteer: 1_000,
    buttsPerVolunteer: 1_000,
    wasteSourceCount: 3,
    buttsSourceCount: 3,
  },
};

vi.mock("@/components/actions/map/scores/action-pollution-score-references-context", () => ({
  useActionPollutionScoreReferences: () => scoreReferenceState,
}));

const item = {
  id: "action-without-assessments",
  action_date: "2026-09-10",
  location_label: "Rue de Test",
  latitude: 48.85,
  longitude: 2.35,
  waste_kg: null,
  cigarette_butts: null,
  status: "approved",
  record_type: "action",
} as ActionMapItem;

describe("ActionsMapTable public semantics", () => {
  beforeEach(() => {
    scoreReferenceState.references = null;
    scoreReferenceState.isLoading = false;
  });
  it("orders observed dates descending and puts invalid or unknown dates last deterministically", () => {
    const observedItem = (id: string, observationDate: string | null) => ({
      ...item,
      id,
      location_label: id,
      record_type: "clean_place",
      contract: {
        type: "clean_place",
        location: { label: id, latitude: 48.85, longitude: 2.35 },
        dates: { observationDate },
        geometry: { kind: "point" },
        metadata: {},
      },
    }) as unknown as ActionMapItem;
    const rows = [
      observedItem("unknown", null),
      observedItem("older", "2026-09-10"),
      observedItem("invalid", "not-a-date"),
      observedItem("newer", "2026-09-11"),
      observedItem("same-b", "2026-09-11"),
      observedItem("same-a", "2026-09-11"),
    ];
    const markup = renderToStaticMarkup(
      <ActionsMapTable items={rows} selectedActionId="unknown" />,
    );
    const positions = ["newer", "same-a", "same-b", "older", "invalid", "unknown"].map((id) => markup.indexOf(id));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  it("keeps missing assessments explicit and uses a real action cell", () => {
    const markup = renderToStaticMarkup(
      <ActionsMapTable
        items={[item]}
        compact
        selectedActionId={item.id}
        onSelectAction={vi.fn()}
      />,
    );

    expect(markup).toContain("Mesures absentes");
    expect(markup).toContain("Non évalué");
    expect(markup).not.toContain(">faible<");
    expect(markup).not.toContain(">C<");
    expect(markup).not.toContain('role="button"');
    expect(markup).not.toContain("aria-pressed");
    expect(markup).toContain("Ouvrir");
  });

  it("keeps collection exclusions definitive while a positive action waits for references", () => {
    scoreReferenceState.isLoading = true;
    const markup = renderToStaticMarkup(
      <ActionsMapTable items={[
        { ...item, id: "zero", waste_kg: 0, cigarette_butts: null },
        { ...item, id: "positive", waste_kg: 0.001, cigarette_butts: null },
      ]} selectedActionId="zero" />,
    );
    expect(markup).toContain("Collecte nulle déclarée");
    expect(markup).toContain("Référence en cours de chargement");
  });

  it("keeps loaded zero and missing collections out of observed and zero-percent labels", () => {
    scoreReferenceState.references = loadedReferences;
    const markup = renderToStaticMarkup(<ActionsMapTable items={[
      { ...item, id: "zero-loaded", waste_kg: 0, cigarette_butts: null },
      { ...item, id: "missing-loaded", waste_kg: null, cigarette_butts: null },
    ]} selectedActionId="zero-loaded" />);

    expect(markup).toContain("Collecte nulle déclarée");
    expect(markup).toContain("Mesures absentes");
    expect(markup).not.toContain("Observé");
    expect(markup).not.toContain("0 %");
  });

  it("distinguishes pending, unavailable and empty journal states", () => {
    const loading = renderToStaticMarkup(<ActionsMapTable items={[]} dataLoading />);
    const unavailable = renderToStaticMarkup(<ActionsMapTable items={[]} dataUnavailable />);
    const empty = renderToStaticMarkup(<ActionsMapTable items={[]} headerAction={<a href="/reports">Voir les rapports</a>} />);
    expect(loading).toContain("Chargement du journal");
    expect(loading).not.toContain("Aucun élément");
    expect(unavailable).toContain("Journal indisponible");
    expect(unavailable).not.toContain("Aucun élément");
    expect(empty).toContain("Aucun élément dans cette vue");
    expect(empty).toContain('href="/reports"');
    expect(empty.match(/<h2\b/g)).toHaveLength(1);
  });

  it("keeps technical coordinates and status out of the compact public columns", () => {
    const markup = renderToStaticMarkup(
      <ActionsMapTable items={[item]} compact selectedActionId={item.id} />,
    );

    expect(markup).not.toContain("Coordonnées");
    expect(markup).not.toContain(">Statut<");
    expect(markup).not.toContain("line-clamp");
  });
});
