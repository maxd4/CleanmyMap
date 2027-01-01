import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatActionReferenceCard } from "./chat-action-reference-card";
import type { PublicActionReference } from "@/lib/chat/action-reference-http";

const mocks = vi.hoisted(() => ({ useSWR: vi.fn() }));
vi.mock("swr", () => ({ default: mocks.useSWR }));

function reference(previousHandle: string | null): PublicActionReference {
  return {
    id: "action-1",
    shareKind: "invitation",
    title: "Action partagée",
    actionDate: "2027-01-08",
    eventStartTime: null,
    eventEndTime: null,
    locationLabel: "Parc",
    organizerLabel: "Association",
    participantsExpected: 4,
    durationMinutes: 60,
    objective: null,
    route: null,
    groupJoinEnabled: false,
    participantVisibility: {
      registeredCount: 1,
      profiles: [{
        displayName: "alex_courant",
        handle: "alex_courant",
        previousHandle,
        avatarUrl: null,
      }],
    },
    event: null,
  };
}

function expectParticipantIdentity(markup: string, previousHandle: string | null) {
  expect(markup).toContain("alex_courant");
  if (previousHandle) {
    expect(markup).toContain(`<span class="ml-1 text-slate-500">[ex ${previousHandle}]</span>`);
  } else {
    expect(markup).not.toContain("[ex ");
  }
}

describe("ChatActionReferenceCard public participant identity", () => {
  beforeEach(() => mocks.useSWR.mockReset());

  it("renders an active previous handle separately and omits the suffix when absent", () => {
    mocks.useSWR.mockReturnValue({ data: reference("alex_ancien"), error: undefined, isLoading: false });
    const activeMarkup = renderToStaticMarkup(<ChatActionReferenceCard actionId="action-1" />);
    mocks.useSWR.mockReturnValue({ data: reference(null), error: undefined, isLoading: false });
    const absentMarkup = renderToStaticMarkup(<ChatActionReferenceCard actionId="action-1" />);

    expectParticipantIdentity(activeMarkup, "alex_ancien");
    expectParticipantIdentity(absentMarkup, null);
  });
});
