// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { create, type ReactTestRenderer } from "react-test-renderer";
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

  it("announces a submission error with role alert", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "Impossible d'envoyer la notification." }),
    }));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<LegalContentReportForm />);
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Impossible d'envoyer la notification.");
    await act(async () => root.unmount());
    container.remove();
  });

  it("announces a received notification with a polite status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ trackingId: "report-42" }),
    }));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<LegalContentReportForm />);
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const status = container.querySelector('[role="status"]');
    expect(status?.getAttribute("aria-live")).toBe("polite");
    expect(status?.textContent).toBe("Notification reçue.");
    await act(async () => root.unmount());
    container.remove();
  });
});
