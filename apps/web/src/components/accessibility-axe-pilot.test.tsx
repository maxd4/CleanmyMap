// @vitest-environment jsdom

import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import axe from "axe-core";
import { MapEmptyState } from "./actions/map-feed/_layouts/map-empty-state";
import { TrashSpotterObservationForm } from "./actions/quick-signalement-form";
import { FeedbackDiscoveryCallout } from "./navigation/feedback-discovery-callout";

vi.mock("next/link", () => ({
  default: ({ children, href, prefetch, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => {
    const anchorProps = { ...props, prefetch };
    delete anchorProps.prefetch;
    return <a href={href} {...anchorProps}>{children}</a>;
  },
}));
vi.mock("@/hooks/use-submission-lock", () => ({ useSubmissionLock: () => ({ acquire: vi.fn(() => true), release: vi.fn() }) }));
vi.mock("@/lib/actions/signalement/signalement-media-client", () => ({ createSignalementEvidenceUploadItem: (file: File) => ({ file, id: file.name }), uploadSignalementEvidence: vi.fn() }));
vi.mock("@/lib/browser/geolocation", () => ({ canRequestGeolocation: () => false }));
vi.mock("./actions/action-drawing-map", () => ({ ActionDrawingMap: () => null }));
vi.mock("./actions/clean-place-observation-fields", () => ({ CleanPlaceObservationFields: () => null }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const COMPONENT_RULES = [
  "button-name",
  "link-name",
  "label",
  "aria-allowed-attr",
  "aria-required-children",
  "aria-required-parent",
  "landmark-one-main",
  "region",
  "heading-order",
] as const;

const hosts: HTMLDivElement[] = [];
const roots: Root[] = [];

function render(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  hosts.push(host);
  roots.push(root);
  act(() => root.render(node));
  return host;
}

function findButton(host: HTMLElement, label: string) {
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((candidate) => candidate.textContent?.includes(label));
  if (!button) throw new Error(`Expected button containing ${label}`);
  return button;
}

async function scanComponent(host: HTMLElement) {
  return axe.run(host, { runOnly: { type: "rule", values: [...COMPONENT_RULES] } });
}

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("axe-core component pilot", () => {
  it("scans rendered navigation, an interacted form, and deterministic map state", async () => {
    vi.useFakeTimers();
    const navigation = render(<FeedbackDiscoveryCallout isAuthenticated isMenuOpen={false} isPreferencesOpen={false} pathname="/actions/history" />);
    await act(async () => { vi.runOnlyPendingTimers(); });
    vi.useRealTimers();

    const form = render(<TrashSpotterObservationForm initialLocation={{ lat: 48.8566, lng: 2.3522 }} isAuthenticated signInHref="/sign-in" />);
    await act(async () => {
      findButton(form, "Lieu constaté propre").click();
      await Promise.resolve();
    });
    const map = render(<MapEmptyState mode="empty" freshnessLabel={null} hasPartialSource={false} isTruncated={false} partialSourcesLabel="aucune" onResetFilters={() => undefined} onReload={() => undefined} isValidating={false} />);

    const results = [];
    for (const host of [navigation, form, map]) results.push(await scanComponent(host));

    expect(results).toHaveLength(3);
    expect(results.flatMap((result) => result.violations.map(({ id }) => id))).toEqual([]);
    expect(results.flatMap((result) => result.incomplete.map(({ id }) => id))).toEqual([]);
  }, 20000);

  it("detects a controlled missing accessible name", async () => {
    const invalid = render(<button />);
    const result = await axe.run(invalid, { runOnly: { type: "rule", values: ["button-name"] } });
    expect(result.violations.map((violation) => violation.id)).toContain("button-name");
    expect(result.violations[0]?.impact).toBe("critical");
  });
});
