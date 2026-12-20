import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildActionCollectionBalance, summarizeCollectionAttributions } from "@/lib/actions/action-collection-balance";
import { allocateActionParticipantImpact, toIndividualImpactMeasurement } from "@/lib/actions/participation/individual-impact";
import { UNKNOWN_COLLECTION_ROUTING } from "@/lib/waste/collection-declaration";
import { ActionCollectionAttributionsView, ActionCollectionBalanceView } from "./action-collection-balance";
import { ActionCollectionLiveBalance } from "./action-declaration/ui/action-collection-live-balance";
import { initialState } from "./action-declaration/model";
import { createCollectionDraft } from "./action-declaration/collection-draft";

describe("collection balance presentation", () => {
  it("renders NA for inconsistent collector evidence without displaying participant identities", () => {
    const attributions = allocateActionParticipantImpact({ totalWasteKg: 10, totalCigaretteButts: 4, collectorsCount: 2,
      collectionAttributionVersion: "collectors-v1", requireCollectedMeasurements: true,
      participants: [
        { id: "private-one", participationStatus: "confirmed", collectionStatus: "collected", measurement: null },
        { id: "private-two", participationStatus: "confirmed", collectionStatus: "collected", measurement: null },
        { id: "private-three", participationStatus: "confirmed", collectionStatus: null,
          measurement: toIndividualImpactMeasurement({ individual_waste_kg: 2 }) },
      ] });
    const html = renderToStaticMarkup(<ActionCollectionAttributionsView shares={summarizeCollectionAttributions([...attributions.values()])} />);
    expect(html).toContain("Quotes-parts effectives · déchets NA · mégots NA");
    expect(html).not.toContain("private-");
    expect(attributions.get("private-three")?.wasteKg).toBe(2);
  });

  it("renders unavailable quotes as NA while retaining individual measurement counts", () => {
    const shares = summarizeCollectionAttributions([
      { wasteKind: "individual", wasteKg: 7, cigaretteButtsKind: "unavailable", wasteInconsistent: false, cigaretteButtsInconsistent: false },
      { wasteKind: "unavailable", cigaretteButtsKind: "unavailable", wasteInconsistent: false, cigaretteButtsInconsistent: false },
    ]);
    const html = renderToStaticMarkup(<ActionCollectionAttributionsView shares={shares} />);
    expect(html).toContain("Quotes-parts effectives · déchets NA · mégots NA");
    expect(html).toContain("Mesures individuelles · déchets 1 · mégots 0");
  });

  it("labels risk, conditional benefits, missing shares and independent routes", () => {
    const balance = buildActionCollectionBalance({ wasteKg: 3, cigaretteButts: 2, wasteBreakdown: {
      collectionDeclaration: { version: 1, mode: "simple", simpleKg: { recyclablesKg: 0, glassKg: 3, householdWasteKg: 0 },
        detailedKg: {}, remainderKg: null, specialKg: null,
        wasteRouting: { ...UNKNOWN_COLLECTION_ROUTING, status: "planned", destination: "other", destinationName: "Collecteur", treatment: "material" },
        buttsRouting: UNKNOWN_COLLECTION_ROUTING },
    } });
    expect(balance).not.toBeNull();
    if (!balance) throw new Error("Missing balance");
    const html = renderToStaticMarkup(<ActionCollectionBalanceView balance={balance} />);
    expect(html).toContain("1 000 L");
    expect(html).toContain("ne mesure pas une économie d’eau");
    expect(html).toContain("projection conditionnelle");
    expect(html).toContain("Collecteur");
    expect(html).toContain("Inconnue");
    expect(html).toContain("Quotes-parts attribuées");
    expect(html).toContain("NA");
  });

  it("renders a live draft without treating empty fields as zero", () => {
    const form = { ...initialState, collectionDeclaration: createCollectionDraft() };
    const html = renderToStaticMarkup(<ActionCollectionLiveBalance form={form} butts={null} />);
    expect(html).toContain("Déchets hors mégots · NA");
    expect(renderToStaticMarkup(<ActionCollectionLiveBalance form={{ ...form, collectionDeclaration: null }} butts={null} />)).toBe("");
  });

  it("shows indicative productivity and street savings for a complete live draft", () => {
    const form = { ...initialState, collectionDeclaration: createCollectionDraft(),
      wasteRecyclablesKg: "2", wasteGlassKg: "3", wasteHouseholdKg: "5", durationMinutes: "30",
      collectorsCount: "2", collectorsCountProvenance: "user_confirmed" as const };
    const html = renderToStaticMarkup(<ActionCollectionLiveBalance form={form} butts={4} />);
    expect(html).toContain("Déchets hors mégots · 10 kg");
    expect(html).toContain("1/2");
    expect(html).toContain("10 kg/collecteur·h");
    expect(html).toContain("Économie de voirie estimée · 15 €");
    const invalid = renderToStaticMarkup(<ActionCollectionLiveBalance form={{ ...form, durationMinutes: "invalid" }} butts={null} />);
    expect(invalid).toContain("Économie de voirie estimée · NA");
  });
});
