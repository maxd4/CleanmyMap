import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScientificTraceDetails } from "./scientific-trace-details";

describe("ScientificTraceDetails", () => {
  const trace = {
    method: "GENERIC_FALLBACK",
    indicators: {
      operationalKgCo2e: { method: "GENERIC_FALLBACK", qualification: "PROXY", value: null },
    },
    sources: ["ADEME, Base Empreinte, fiche facteur acier, consultée en 2026", "https://example.org/scientific-method"],
  };

  it("localizes indicator labels, methods, qualifications and unavailable values", () => {
    const french = renderToStaticMarkup(<ScientificTraceDetails trace={trace} isFrench />);
    expect(french).toContain("Émissions opérationnelles (kg CO₂e)");
    expect(french).toContain("Repli générique CleanMyMap");
    expect(french).toContain("Indisponible (NA)");

    const english = renderToStaticMarkup(<ScientificTraceDetails trace={trace} isFrench={false} />);
    expect(english).toContain("Operational emissions (kg CO₂e)");
    expect(english).toContain("CleanMyMap generic fallback");
    expect(english).toContain("Unavailable (NA)");
    expect(english).toContain("Proxy");
  });

  it("links valid HTTP sources but keeps bibliography citations as text", () => {
    const markup = renderToStaticMarkup(<ScientificTraceDetails trace={trace} />);
    expect(markup).toContain("href=\"https://example.org/scientific-method\"");
    expect(markup).toContain("ADEME, Base Empreinte, fiche facteur acier, consultée en 2026");
    expect(markup).not.toContain("href=\"ADEME,");
  });
});
