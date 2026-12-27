import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { previewSpogomiMeasurementWorkbook } from "./field-measurement-import";
import { decodeDelimitedText, detectDelimiter, parseDelimited } from "./preparation/preparation-import-delimited";
import { workbookRows } from "./preparation/preparation-import-workbook";
import { previewRosterFile, validateProposedTeamFormation } from "./preparation";

vi.mock("server-only", () => ({}));

const references = new URL("../../../../../documentation/features/spogomi-references/", import.meta.url);

function fixture(path: string): string {
  return readFileSync(new URL(path, references), "utf8");
}

function rows(text: string): string[][] {
  const decoded = decodeDelimitedText(new TextEncoder().encode(text));
  return parseDelimited(decoded.text, detectDelimiter(decoded.text, "csv")).rows;
}

function memorySupabase() {
  const teams = Array.from({ length: 6 }, (_, index) => ({ id: `team-${index + 1}`, team_number: index + 1, public_name: `Équipe ${index + 1}` }));
  const categories = ["recyclable", "non_recyclable", "glass", "aluminum_steel", "cigarette_butts"].map((code) => ({ id: `category-${code}`, code, measurement_kind: "mass", unit: "g" }));
  let insertedRows: Array<Record<string, unknown>> = [];
  const from = (table: string) => {
    const query: Record<string, unknown> = {};
    const chain = () => query;
    query.select = chain;
    query.eq = chain;
    query.maybeSingle = async () => ({ data: null, error: null });
    query.insert = chain;
    query.single = async () => ({ data: { id: "preview-import" }, error: null });
    query.upsert = async (value: Array<Record<string, unknown>>) => {
      insertedRows = value;
      return { data: null, error: null };
    };
    query.then = (resolve: (value: { data: unknown[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve({
      data: table === "spogomi_teams" ? teams : table === "spogomi_category_rules" ? categories : [],
      error: null,
    }).then(resolve, reject);
    return query;
  };
  return { supabase: { from } as never, insertedRows: () => insertedRows };
}

describe("SPOGOMI World Cup demo import fixtures", () => {
  it("parses the ticket CSV and validates the exact synthetic TEAM trios against imported places", async () => {
    const placesCsv = fixture("fixtures/cachan_2026_places_SYNTHETIQUES.csv");
    const places = await previewRosterFile(new File([placesCsv], "cachan_2026_places_SYNTHETIQUES.csv", { type: "text/csv" }));
    expect(places.rows).toHaveLength(37);
    expect(places.errors).toEqual([]);
    expect(places.rows.every((row) => row.name === null || /^Place réservée \d+$/.test(row.name))).toBe(true);
    const placeIds = places.rows.map((row) => row.externalReference as string);

    const compositionRows = rows(fixture("fixtures/cachan_2026_composition_world_cup_SYNTHETIQUE.csv"));
    expect(compositionRows[0]).toEqual(rows(fixture("templates/composition_equipes.csv"))[0]);
    const header = compositionRows[0];
    const teamIndex = header.indexOf("team_id");
    const publicNameIndex = header.indexOf("team_public_name");
    const placeIndex = header.indexOf("place_id");
    const teamGroups = new Map<string, string[]>();
    for (const row of compositionRows.slice(1)) {
      const teamId = row[teamIndex];
      if (!teamId) continue;
      expect(row[publicNameIndex]).toMatch(/^Équipe \d{2}$/);
      teamGroups.set(teamId, [...(teamGroups.get(teamId) ?? []), row[placeIndex]]);
    }
    expect(teamGroups.size).toBe(12);
    expect([...teamGroups.keys()]).toEqual(Array.from({ length: 12 }, (_, index) => `TEAM-${String(index + 1).padStart(2, "0")}`));
    expect([...teamGroups.values()].every((ids) => ids.length === 3)).toBe(true);
    const assigned = [...teamGroups.values()].flat();
    const unassigned = placeIds.filter((id) => !assigned.includes(id));
    const formation = validateProposedTeamFormation({
      formation: {
        teams: [...teamGroups.entries()].map(([id, participantIds]) => ({ draftKey: id, teamNumber: Number(id.slice(-2)), participantIds, compositionState: "draft", explanation: "same_order_trio" })),
        unassignedParticipantIds: unassigned,
        reasons: {},
        explanation: [],
      },
      participantIds: placeIds,
      mode: "world_cup",
      casualTeamBounds: { minMembers: null, maxMembers: null },
    });
    expect(formation.teams).toHaveLength(12);
    expect(formation.unassignedParticipantIds).toEqual(["PLACE-029"]);
    expect(() => validateProposedTeamFormation({
      formation: { ...formation, teams: [{ ...formation.teams[0], participantIds: ["PLACE-INCONNUE", ...formation.teams[0].participantIds.slice(1)] }, ...formation.teams.slice(1)] },
      participantIds: placeIds,
      mode: "world_cup",
      casualTeamBounds: { minMembers: null, maxMembers: null },
    })).toThrow(/place inconnue/i);
    expect(`${placesCsv}\n${fixture("fixtures/cachan_2026_composition_world_cup_SYNTHETIQUE.csv")}`).not.toMatch(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?\d[ .()-]?){9,}/);
    expect(() => workbookRows(new TextEncoder().encode("team,category,value\n1,glass,1\n"), "xlsx")).toThrow(/archive corrompue/i);
  });

  it.each([
    ["csv", [0x50, 0x4b, 0x03, 0x04]],
    ["csv", [0x50, 0x4b, 0x05, 0x06]],
    ["csv", [0x50, 0x4b, 0x07, 0x08]],
    ["tsv", [0x50, 0x4b, 0x03, 0x04]],
    ["tsv", [0x50, 0x4b, 0x05, 0x06]],
    ["tsv", [0x50, 0x4b, 0x07, 0x08]],
  ] as const)("rejects a ZIP signature disguised as %s before workbook parsing", (format, signature) => {
    expect(() => workbookRows(new Uint8Array([...signature, 0, 0, 0, 0]), format)).toThrow(/archive corrompue/i);
  });

  it("keeps valid delimited text accepted by workbookRows", () => {
    const workbook = workbookRows(new TextEncoder().encode("team,category,value\n1,glass,25\n"), "csv");
    expect(workbook.sheets[0]?.rows).toEqual([["team", "category", "value"], ["1", "glass", "25"]]);
  });

  it("passes the derived six-team measurement CSV through the runtime field preview and diagnoses invalid rows", async () => {
    const measurementsCsv = fixture("fixtures/world_cup_mesures_SYNTHETIQUES.csv");
    const memory = memorySupabase();
    const preview = await previewSpogomiMeasurementWorkbook({
      supabase: memory.supabase,
      eventId: "synthetic-event",
      divisionId: "synthetic-world-cup",
      file: new File([measurementsCsv], "world_cup_mesures_SYNTHETIQUES.csv", { type: "text/csv" }),
      actorClerkId: "test-organizer",
    }) as { rows: Array<Record<string, unknown>> };
    expect(preview.rows).toHaveLength(30);
    expect(preview.rows.every((row) => row.selected === true)).toBe(true);
    expect(new Set(preview.rows.map((row) => row.teamNumber)).size).toBe(6);
    expect(memory.insertedRows()).toHaveLength(30);

    const invalidCsv = `${measurementsCsv}99,recyclable,25,mass,g,balance,scenario:invalid\n`;
    const invalidPreview = await previewSpogomiMeasurementWorkbook({
      supabase: memorySupabase().supabase,
      eventId: "synthetic-event",
      divisionId: "synthetic-world-cup",
      file: new File([invalidCsv], "world_cup_mesures_SYNTHETIQUES.csv", { type: "text/csv" }),
      actorClerkId: "test-organizer",
    }) as { rows: Array<Record<string, unknown>> };
    expect(invalidPreview.rows.at(-1)).toMatchObject({ selected: false, diagnostics: ["Équipe introuvable dans cette division."] });
    expect(`${measurementsCsv}\n${fixture("templates/penalites.csv")}`).not.toMatch(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?\d[ .()-]?){9,}/);
  });
});
