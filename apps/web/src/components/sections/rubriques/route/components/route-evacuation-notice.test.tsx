import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RouteEvacuationNotice } from "./route-evacuation-notice";
import { resolveRouteEvacuationReferences } from "@/lib/route/route-evacuation-reference";

describe("RouteEvacuationNotice", () => {
  it("explique l’absence de source autorisée sans afficher de faux point", () => {
    const markup = renderToStaticMarkup(React.createElement(RouteEvacuationNotice, {
      resolution: resolveRouteEvacuationReferences({ latitude: 48.8566, longitude: 2.3522 }, []),
      fr: true,
    }));
    expect(markup).toContain('data-route-evacuation-status="unavailable"');
    expect(markup).toContain("Aucun point versionné et autorisé");
    expect(markup).toContain("hors tracé");
    expect(markup).not.toContain("Point undefined");
  });

  it("affiche le libellé, la distance et la provenance d’un repère autorisé", () => {
    const resolution = resolveRouteEvacuationReferences(
      { latitude: 48.8566, longitude: 2.3522 },
      [{
        id: "authorized-1",
        label: "Point de remise validé",
        latitude: 48.8566,
        longitude: 2.353,
        provenance: { label: "Convention municipale", url: "https://example.test/source", updatedAt: "2026-12-01" },
      }],
    );
    const markup = renderToStaticMarkup(React.createElement(RouteEvacuationNotice, { resolution, fr: true }));
    expect(markup).toContain('data-route-evacuation-status="available"');
    expect(markup).toContain("Point de remise validé");
    expect(markup).toContain("Convention municipale");
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain('aria-describedby="cmm-new-tab-hint"');
    expect(markup).toContain("hors tracé");
    const englishMarkup = renderToStaticMarkup(React.createElement(RouteEvacuationNotice, { resolution, fr: false }));
    expect(englishMarkup).toContain("View source");
    expect(englishMarkup).toContain('target="_blank"');
    expect(englishMarkup).toContain('rel="noopener noreferrer"');
    expect(englishMarkup).toContain('aria-describedby="cmm-new-tab-hint"');
  });
});
