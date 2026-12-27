import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Category = { code: string; points_per_kg: number; required: boolean };
type Division = { division_ref: string; division_type: string; team_size: { min_members: number; max_members: number; exact_members?: number }; rounding: { mode: string; decimals: number }; eligibility: { all_categories_required: boolean; tiebreaker: string }; categories: Category[] };
type Team = { division_ref: string; team_ref: string; place_ids: string[]; initial_measurement_state: string; source_row?: number; expected_score: number | null };
type Measurement = { team_ref: string; category_code: string; mass_grams: number; source_row?: number; provenance_ref: string };
type Scenario = { scenario_name: string; mode: string; official: boolean; parent_action_ref: string; places_source_fixture: string; privacy: { personal_data: boolean; identities: string }; measurement_semantics: { unit: string; unmeasured_mass_grams: null; explicit_zero_mass_grams: number }; measurement_provenance_policy: { source_row: string; provenance_ref: string }; divisions: Division[]; teams: Team[]; measurements: Measurement[]; historical_divergences: { participant_counts: number[]; point_totals: number[]; status: string } };

const scenario = JSON.parse(readFileSync(new URL("../../../../../documentation/features/spogomi-references/fixtures/scenario_cachan_cleanmymap_mixed.json", import.meta.url), "utf8")) as Scenario;
const placesCsv = readFileSync(new URL("../../../../../documentation/features/spogomi-references/fixtures/cachan_2026_places_SYNTHETIQUES.csv", import.meta.url), "utf8");
const templatesDirectory = new URL("../../../../../documentation/features/spogomi-references/templates/", import.meta.url);

const expectedTemplateHeaders = {
  "tickets_places.csv": ["place_id", "order_group_id", "group_preference", "identity_status", "registration_status", "attendance_status", "person_display_name", "source_row_id"],
  "composition_equipes.csv": ["mode", "team_id", "team_public_name", "place_id", "composition_status", "attendance_status", "day_j_edit_policy"],
  "mesures_pesees.csv": ["event_id", "team_id", "submission_version", "category_code", "mass_grams", "direct_object_count", "measurement_method", "provenance", "source_reference", "arbitration_comment", "status", "certified_by_ref", "certified_at"],
  "penalites.csv": ["event_id", "team_id", "submission_version", "penalty_code", "decision_reason", "penalty_points", "decision_status", "proof_reference", "reviewer_ref", "reviewed_at"],
  "classement_export_lignes.csv": ["event_id", "team_id", "team_public_name", "mode", "regulation_version", "status", "rank", "category_code", "mass_grams", "direct_object_count", "points_category", "points_bruts", "penalites_points", "score_final", "mass_total_grams", "registered_count", "present_verified_count", "source_submission_id"],
} as const;

function parsePlaces() {
  const [header, ...lines] = placesCsv.trim().split(/\r?\n/);
  const keys = header.split(",");
  return lines.map((line) => Object.fromEntries(line.split(",").map((value, index) => [keys[index], value])));
}

function division(ref: string) {
  const found = scenario.divisions.find((item) => item.division_ref === ref);
  if (!found) throw new Error(`Missing division ${ref}`);
  return found;
}

function scoreFor(teamRef: string, divisionRef: string) {
  const rules = new Map(division(divisionRef).categories.map((category) => [category.code, category.points_per_kg]));
  const total = scenario.measurements.filter((measurement) => measurement.team_ref === teamRef).reduce((sum, measurement) => sum + measurement.mass_grams * (rules.get(measurement.category_code) ?? 0), 0);
  return Math.round((total / 1000) * 100) / 100;
}

function forbiddenManifestPaths(value: unknown, path = "scenario"): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => forbiddenManifestPaths(item, `${path}[${index}]`));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const current = `${path}.${key}`;
    const keyFinding = /(email|phone|barcode|buyer|latitude|longitude|coordinate|address)/i.test(key) ? [current] : [];
    return [...keyFinding, ...forbiddenManifestPaths(child, current)];
  });
}

describe("SPOGOMI mixed reference scenario", () => {
  it("keeps all five provisional CSV headers stable, separates mass from counts, and excludes sensitive columns", () => {
    const templateHeaders = Object.fromEntries(Object.entries(expectedTemplateHeaders).map(([fileName]) => {
      const contents = readFileSync(new URL(fileName, templatesDirectory), "utf8").trim();
      return [fileName, contents.split(/\r?\n/, 1)[0].split(",")];
    }));

    expect(templateHeaders).toEqual(expectedTemplateHeaders);
    expect(Object.keys(templateHeaders)).toHaveLength(5);
    for (const [fileName, headers] of Object.entries(templateHeaders)) {
      expect(headers.filter((header) => /email|e_mail|phone|telephone|mobile|barcode|identity_document|passport|nationality|birth|age|address|latitude|longitude|gps|coordinate/i.test(header)), fileName).toEqual([]);
    }
    expect(templateHeaders["tickets_places.csv"]).toContain("place_id");
    expect(templateHeaders["composition_equipes.csv"]).toContain("team_id");
    expect(templateHeaders["composition_equipes.csv"]).toContain("place_id");
    expect(templateHeaders["mesures_pesees.csv"]).toContain("mass_grams");
    expect(templateHeaders["mesures_pesees.csv"]).toContain("direct_object_count");
    expect(templateHeaders["mesures_pesees.csv"]).toContain("status");
    expect(templateHeaders["penalites.csv"]).toEqual(expect.arrayContaining(["decision_reason", "proof_reference"]));
  });

  it("keeps one synthetic parent action, two divisions and the 37 existing places without duplication", () => {
    expect(scenario.scenario_name).toBe("SPOGOMI Cachan, démonstration CleanMyMap");
    expect(scenario.mode).toBe("mixed");
    expect(scenario.official).toBe(false);
    expect(scenario.parent_action_ref).toBe("ACTION-CACHAN-CLEANMYMAP-DEMO");
    expect(scenario.divisions.map((divisionItem) => divisionItem.division_type)).toEqual(["world_cup", "casual"]);

    const sourceRows = parsePlaces();
    const sourcePlaceIds = sourceRows.map((row) => row.place_id);
    const referencedPlaceIds = scenario.teams.flatMap((team) => team.place_ids);
    expect(sourcePlaceIds).toHaveLength(37);
    expect(new Set(sourcePlaceIds).size).toBe(37);
    expect(new Set(referencedPlaceIds).size).toBe(37);
    expect(new Set(referencedPlaceIds)).toEqual(new Set(sourcePlaceIds));
    expect(sourceRows.every((row) => row.person_display_name === "")).toBe(true);
  });

  it("keeps the requested division orders, compatible team sizes and categories", () => {
    const worldCup = scenario.teams.filter((team) => team.division_ref === "DIV-WORLD-CUP");
    const casual = scenario.teams.filter((team) => team.division_ref === "DIV-CASUAL");
    const worldCupPlaces = new Set(parsePlaces().filter((row) => new Set(["ORD-02", "ORD-01", "ORD-04", "ORD-09", "ORD-10"]).has(row.order_group_id)).map((row) => row.place_id));
    const casualPlaces = new Set(parsePlaces().filter((row) => !new Set(["ORD-02", "ORD-01", "ORD-04", "ORD-09", "ORD-10"]).has(row.order_group_id)).map((row) => row.place_id));
    expect(worldCup).toHaveLength(6);
    expect(worldCup.every((team) => team.place_ids.length > 0)).toBe(true);
    expect(worldCup.every((team) => team.place_ids.length === 3)).toBe(true);
    expect(new Set(worldCup.flatMap((team) => team.place_ids))).toEqual(worldCupPlaces);
    expect(casual.map((team) => team.place_ids.length)).toEqual([4, 4, 4, 4, 3]);
    expect(worldCup.map((team) => team.place_ids)).toEqual([
      ["PLACE-004", "PLACE-005", "PLACE-006"],
      ["PLACE-007", "PLACE-008", "PLACE-009"],
      ["PLACE-001", "PLACE-002", "PLACE-003"],
      ["PLACE-014", "PLACE-015", "PLACE-016"],
      ["PLACE-030", "PLACE-031", "PLACE-032"],
      ["PLACE-033", "PLACE-034", "PLACE-035"],
    ]);
    expect(casual.map((team) => team.place_ids)).toEqual([
      ["PLACE-010", "PLACE-011", "PLACE-012", "PLACE-013"],
      ["PLACE-017", "PLACE-018", "PLACE-019", "PLACE-020"],
      ["PLACE-022", "PLACE-023", "PLACE-024", "PLACE-025"],
      ["PLACE-026", "PLACE-027", "PLACE-028", "PLACE-029"],
      ["PLACE-021", "PLACE-036", "PLACE-037"],
    ]);
    expect(new Set(casual.flatMap((team) => team.place_ids))).toEqual(casualPlaces);
    expect(division("DIV-WORLD-CUP").team_size.exact_members).toBe(3);
    expect(division("DIV-CASUAL").team_size).toMatchObject({ min_members: 3, max_members: 4 });
    expect(division("DIV-WORLD-CUP").categories.map((category) => category.code)).toEqual(["recyclable", "non_recyclable", "glass", "aluminum_steel", "cigarette_butts"]);
    expect(division("DIV-CASUAL").categories.map((category) => category.code)).toEqual(["household_waste", "batteries", "packaging", "glass", "cigarette_butts"]);
    expect(division("DIV-WORLD-CUP").categories.map((category) => category.points_per_kg)).toEqual([250, 100, 120, 250, 3000]);
    expect(division("DIV-CASUAL").categories.map((category) => category.points_per_kg)).toEqual([100, 100, 250, 120, 3000]);
  });

  it("recomputes the declared fictional coefficients and expected scores in grams", () => {
    for (const divisionItem of scenario.divisions) {
      expect(divisionItem.rounding).toEqual({ mode: "half_up", decimals: 2 });
      expect(divisionItem.eligibility).toEqual({ all_categories_required: true, tiebreaker: "mass_grams" });
      expect(divisionItem.categories.every((category) => category.required && category.points_per_kg > 0)).toBe(true);
    }
    for (const team of scenario.teams.filter((item) => item.expected_score !== null && item.initial_measurement_state !== "no_initial_measurement")) {
      expect(scoreFor(team.team_ref, team.division_ref)).toBe(team.expected_score);
    }
    for (const team of scenario.teams.filter((item) => item.source_row !== undefined)) {
      expect(scenario.measurements.filter((measurement) => measurement.team_ref === team.team_ref).every((measurement) => measurement.source_row === team.source_row)).toBe(true);
    }
    expect(scenario.measurements.every((measurement) => Number.isInteger(measurement.mass_grams) && measurement.mass_grams >= 0)).toBe(true);
    expect(scenario.measurement_semantics).toEqual({ unit: "g", unmeasured_mass_grams: null, explicit_zero_mass_grams: 0, missing_measurement_state: "no_initial_measurement" });
    expect(scenario.measurement_provenance_policy.provenance_ref).toContain("vecteur de masses synthétique");
    expect(scenario.measurement_provenance_policy.source_row).toContain("Référence historique");
    expect(scenario.measurements.every((measurement) => measurement.provenance_ref === `scenario:${measurement.team_ref}`)).toBe(true);
    expect(scenario.measurements.filter((measurement) => measurement.team_ref.startsWith("CAS-")).every((measurement) => Number.isInteger(measurement.source_row))).toBe(true);
    expect(scenario.measurements.filter((measurement) => measurement.team_ref === "WC-03").every((measurement) => measurement.mass_grams === 0)).toBe(true);
    expect(scenario.teams.filter((team) => team.initial_measurement_state === "no_initial_measurement").flatMap((team) => scenario.measurements.filter((measurement) => measurement.team_ref === team.team_ref))).toEqual([]);
  });

  it("records historical divergences without resolving them and contains no PII fields", () => {
    expect(scenario.historical_divergences).toMatchObject({ participant_counts: [37, 47, 50], point_totals: [13925.3, 14000.3, 14001, 14002], status: "documented_unresolved" });
    expect(forbiddenManifestPaths(scenario)).toEqual([]);
    expect(JSON.stringify(scenario)).not.toMatch(/[^\s@]+@[^\s@]+/);
    expect(scenario.privacy).toEqual({ personal_data: false, identities: "unknown", contact_data: "absent", location_data: "absent" });
  });
});
