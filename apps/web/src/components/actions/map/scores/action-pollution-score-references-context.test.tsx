import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { ActionPollutionScoreReferencesProvider, useActionPollutionScoreReferences } from "./action-pollution-score-references-context";

function HookConsumer() {
  const { references, collectionReferences, isLoading, error } = useActionPollutionScoreReferences();

  return (
    <div>
      <output data-field="references">
        {references ? JSON.stringify(references.global) : "null"}
      </output>
      <output data-field="collection-references">
        {collectionReferences ? JSON.stringify(collectionReferences) : "null"}
      </output>
      <output data-field="is-loading">{String(isLoading)}</output>
      <output data-field="error">{error === null ? "null" : error}</output>
    </div>
  );
}

describe("action pollution score references context", () => {
  it("stays explicitly unavailable outside the provider instead of using old defaults", () => {
    const html = renderToString(<HookConsumer />);

    expect(html).toContain('data-field="references">null');
    expect(html).toContain('data-field="collection-references">null');
    expect(html).toContain('data-field="is-loading">false');
    expect(html).toContain('data-field="error">null');
  });

  it("does not fetch shared references when the local QA form disables the provider", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(
        <ActionPollutionScoreReferencesProvider enabled={false}>
          <HookConsumer />
        </ActionPollutionScoreReferencesProvider>,
      );
      await Promise.resolve();
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    renderer.unmount();
    fetchSpy.mockRestore();
  });
});
