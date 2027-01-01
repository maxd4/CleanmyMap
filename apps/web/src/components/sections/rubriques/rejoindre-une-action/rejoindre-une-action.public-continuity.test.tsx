import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildPublicActionReference } from "@/lib/chat/action-sharing";
import { publicAction } from "@/fixtures/public-action";
import { PublicActionContinuity } from "./rejoindre-une-action.public-continuity";

function reference(previousHandle: string | null) {
  return buildPublicActionReference(
    { ...publicAction, action_phase: "post_action_complete" },
    null,
    null,
    {
      participantVisibility: {
        registeredCount: 1,
        profiles: [{ displayName: "alex_courant", handle: "alex_courant", previousHandle, avatarUrl: null }],
      },
    },
  );
}

function renderContinuity(previousHandle: string | null): string {
  const action = reference(previousHandle);
  return renderToStaticMarkup(
    <PublicActionContinuity
      fr
      state={{ actionId: action.id, loading: false, error: null, reference: action }}
    />,
  );
}

describe("PublicActionContinuity participant identity", () => {
  it("renders an active previous handle separately and omits the suffix when absent", () => {
    const activeMarkup = renderContinuity("alex_ancien");
    const absentMarkup = renderContinuity(null);

    expect(activeMarkup).toContain("alex_courant (@alex_courant)");
    expect(activeMarkup).toMatch(/\[ex alex_ancien\]/);
    expect(absentMarkup).toMatch(/alex_courant \(@alex_courant\)(?![\s\S]*\[ex )/);
  });
});
