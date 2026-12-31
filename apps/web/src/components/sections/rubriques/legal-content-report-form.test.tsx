import { afterEach, describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { LegalContentReportForm } from "./legal-content-report-form";

describe("LegalContentReportForm context prefill", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prefills validated HTTP(S) content context from the query string", async () => {
    vi.stubGlobal("window", { location: { search: "?contentUrl=https%3A%2F%2Fcleanmymap.fr%2Factions%2Fmap%3FactionId%3Da1&contentType=Action%20publique&contentId=a1" } });
    let renderer: ReactTestRenderer | undefined;

    await act(async () => {
      renderer = create(<LegalContentReportForm />);
      await Promise.resolve();
    });
    expect(renderer?.root.findByProps({ name: "contentUrl" }).props.defaultValue).toBe("https://cleanmymap.fr/actions/map?actionId=a1");
    expect(renderer?.root.findByProps({ name: "contentType" }).props.defaultValue).toBe("Action publique");
    expect(renderer?.root.findByProps({ name: "contentId" }).props.defaultValue).toBe("a1");
    await act(async () => renderer?.unmount());
  });

  it.each(["javascript%3Aalert(1)", "https%3A%2F%2F%5Bmalformed"]) (
    "ignores unsafe or malformed content URLs while retaining safe optional context: %s",
    async (encodedContentUrl) => {
      vi.stubGlobal("window", { location: { search: `?contentUrl=${encodedContentUrl}&contentType=Action%20publique&contentId=a1` } });
      let renderer: ReactTestRenderer | undefined;

      await act(async () => {
        renderer = create(<LegalContentReportForm />);
        await Promise.resolve();
      });
      expect(renderer?.root.findByProps({ name: "contentUrl" }).props.defaultValue).toBe("");
      expect(renderer?.root.findByProps({ name: "contentType" }).props.defaultValue).toBe("Action publique");
      expect(renderer?.root.findByProps({ name: "contentId" }).props.defaultValue).toBe("a1");
      await act(async () => renderer?.unmount());
    },
  );
});
