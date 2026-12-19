import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";
import { AppError } from "@/lib/errors/app-errors";
import type { CommunityEventItem } from "@/lib/community/http";
import { EventArticlePast, EventArticleUpcoming, EventListStates } from "./community-events-components";
import { JoinCommunityEventsPanel } from "../rejoindre-une-action/rejoindre-une-action.community-events";

vi.mock("@/components/ui/qrcode-dialog", () => ({
  QRCodeDialog: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? <button type="button" onClick={onClose}>Close QR</button> : null,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

function makeEvent(canEditOwnOps: boolean): CommunityEventItem {
  return {
    id: "event-1",
    createdAt: "2026-09-10T08:00:00.000Z",
    organizerClerkId: null,
    canEditOwnOps,
    title: "Collecte publique",
    eventDate: "2026-09-10",
    locationLabel: "Paris",
    location: { label: "Paris", latitude: null, longitude: null, source: null },
    description: null,
    capacityTarget: null,
    attendanceCount: null,
    postMortem: null,
    cleanupObjective: null,
    cleanupZone: null,
    cleanupLogisticsNeeds: null,
    cleanupSupportLevel: null,
    cleanupWasteTypesExpected: [],
    rsvpCounts: { yes: 0, maybe: 0, no: 0, total: 0 },
    myRsvpStatus: null,
  };
}

const opsDraft = { attendanceCount: "", postMortem: "" };

describe("community event ownership rendering", () => {
  it("shows the loading state and an actionable retry after a read error", () => {
    const loading = renderToStaticMarkup(
      React.createElement(EventListStates, {
        eventsLoading: true,
        eventsLoadError: null,
      }),
    );
    const failure = renderToStaticMarkup(
      React.createElement(EventListStates, {
        eventsLoading: false,
        eventsLoadError: new AppError({ kind: "network", message: "offline", status: 503 }),
        onRetry: () => undefined,
      }),
    );

    expect(loading).toContain("Missions en cours de chargement");
    expect(failure).toContain("Impossible d’afficher les missions");
    expect(failure).toContain("Réessayer");
  });

  it("renders the organizer follow-up from canEditOwnOps", () => {
    const markup = renderToStaticMarkup(
      React.createElement(EventArticlePast, {
        event: makeEvent(true),
        isUpdating: false,
        getOpsDraft: () => opsDraft,
        updateOpsDraft: () => undefined,
        onSaveEventOps: async () => undefined,
      }),
    );

    expect(markup).toContain("Suivi de ma mission");
  });

  it("does not expose the organizer follow-up to a non-owner", () => {
    const markup = renderToStaticMarkup(
      React.createElement(EventArticlePast, {
        event: makeEvent(false),
        isUpdating: false,
        getOpsDraft: () => opsDraft,
        updateOpsDraft: () => undefined,
        onSaveEventOps: async () => undefined,
      }),
    );

    expect(markup).not.toContain("Suivi de ma mission");
    expect(markup).not.toContain("Enregistrer le suivi");
  });

  it("keeps the public error message independent of authentication", () => {
    const markup = renderToStaticMarkup(
      React.createElement(EventListStates, {
        eventsLoading: false,
        eventsLoadError: new AppError({
          kind: "permission",
          message: "Unauthorized",
          status: 401,
        }),
      }),
    );

    expect(markup).toContain("Les missions ne sont pas disponibles pour le moment.");
    expect(markup).not.toContain("nécessite une connexion");
  });

  it("exposes a real join-page link and preserves the personal RSVP label", () => {
    const markup = renderToStaticMarkup(
      React.createElement(EventArticleUpcoming, {
        event: { ...makeEvent(false), eventDate: "2099-09-10", myRsvpStatus: "maybe" },
        locale: "fr",
        onRsvp: async () => undefined,
        rsvpLoading: false,
        onShare: () => undefined,
      }),
    );

    expect(markup).toContain('href="/sections/rejoindre-une-action?tab=future&amp;communityEventId=event-1"');
    expect(markup).toContain("Voir l&#x27;événement");
    expect(markup).toContain("Peut-être");
  });

  it("exposes one keyboard-operable continuation action and keeps it busy while loading", () => {
    const markup = renderToStaticMarkup(
      React.createElement(JoinCommunityEventsPanel, {
        fr: true,
        events: [],
        loading: false,
        error: null,
        focusedEventId: null,
        hasMore: true,
        loadingMore: true,
        onLoadMore: async () => undefined,
        tab: "future",
      }),
    );

    expect(markup).not.toContain("Afficher plus d’événements");
    expect(markup).toContain("Chargement…");
    expect(markup).toContain('data-cmm-button-loading="true"');
    expect(markup).toContain('disabled=""');
  });

  it("renders English upcoming and past event states with their separate actions", () => {
    const upcoming = renderToStaticMarkup(
      React.createElement(JoinCommunityEventsPanel, {
        fr: false,
        events: [{ ...makeEvent(false), eventDate: "2099-09-10", description: "Local cleanup", cleanupObjective: "Clear litter", cleanupSupportLevel: "moyen" }],
        loading: false,
        error: null,
        focusedEventId: "event-1",
        onRsvp: async () => undefined,
        tab: "future",
        mutationError: null,
        successMessage: "Your RSVP was saved",
      }),
    );
    const past = renderToStaticMarkup(
      React.createElement(JoinCommunityEventsPanel, {
        fr: false,
        events: [{ ...makeEvent(false), myRsvpStatus: "yes" }],
        loading: false,
        error: null,
        focusedEventId: null,
        tab: "past",
      }),
    );

    expect(upcoming).toContain("Upcoming community missions");
    expect(upcoming).toContain("Your RSVP was saved");
    expect(upcoming).toContain("Participer");
    expect(upcoming).toContain("Clear litter");
    expect(past).toContain("Past community events");
    expect(past).toContain("RSVP : Je participe");
    expect(past).not.toContain("Participate");
  });

  it("delegates RSVP, QR sharing, organizer edits and save actions to their owners", async () => {
    const calls: string[] = [];
    let upcoming: ReturnType<typeof create> | null = null;
    act(() => {
      upcoming = create(
        React.createElement(EventArticleUpcoming, {
          event: { ...makeEvent(false), eventDate: "2099-09-10" },
          locale: "en",
          onRsvp: async (_eventId, status) => { calls.push(status); },
          rsvpLoading: false,
          onShare: () => { calls.push("share-upcoming"); },
        }),
      );
    });
    const click = async (root: ReturnType<typeof create>, label: string) => {
      const button = root.root.findAllByType("button").find((candidate) => candidate.children.join("") === label);
      expect(button, `button ${label}`).toBeDefined();
      await act(() => button!.props.onClick?.());
    };

    await click(upcoming!, "I can help");
    await click(upcoming!, "Decline");
    await click(upcoming!, "Participer");
    await click(upcoming!, "QR Code");

    const draftUpdates: unknown[] = [];
    let past: ReturnType<typeof create> | null = null;
    act(() => {
      past = create(
        React.createElement(EventArticlePast, {
          event: { ...makeEvent(true), eventDate: "2026-09-10" },
          isUpdating: false,
          getOpsDraft: () => opsDraft,
          updateOpsDraft: (_event, patch) => { draftUpdates.push(patch); },
          onSaveEventOps: async () => { calls.push("save-past"); },
          onShare: () => { calls.push("share-past"); },
        }),
      );
    });
    await click(past!, "QR Code");
    await act(() => past!.root.findByType("input").props.onChange({ target: { value: "12" } }));
    await act(() => past!.root.findByType("textarea").props.onChange({ target: { value: "Good turnout" } }));
    await click(past!, "Enregistrer le suivi");

    expect(calls).toEqual(["maybe", "no", "yes", "share-upcoming", "share-past", "save-past"]);
    expect(draftUpdates).toEqual([{ attendanceCount: "12" }, { postMortem: "Good turnout" }]);
  });

  it("supports retry, pagination and closing the event QR dialog", async () => {
    const calls: string[] = [];
    let panel: ReturnType<typeof create> | null = null;
    act(() => {
      panel = create(
        React.createElement(JoinCommunityEventsPanel, {
          fr: true,
          events: [{ ...makeEvent(false), eventDate: "2099-09-10" }],
          loading: false,
          error: new AppError({ kind: "network", message: "offline", status: 503 }),
          focusedEventId: "event-1",
          onRsvp: async () => undefined,
          onRetry: () => { calls.push("retry"); },
          hasMore: true,
          onLoadMore: () => { calls.push("more"); },
          tab: "future",
        }),
      );
    });
    const click = async (label: string) => {
      const button = panel!.root.findAllByType("button").find((candidate) => candidate.children.join("") === label);
      expect(button, `button ${label}`).toBeDefined();
      await act(() => button!.props.onClick?.());
    };

    await click("Réessayer");
    await click("Afficher plus d’événements");
    await click("QR Code");
    expect(panel!.root.findAllByType("button").some((button) => button.children.join("") === "Close QR")).toBe(true);
    await click("Close QR");

    expect(calls).toEqual(["retry", "more"]);
    expect(panel!.root.findAllByType("button").some((button) => button.children.join("") === "Close QR")).toBe(false);
  });
});
