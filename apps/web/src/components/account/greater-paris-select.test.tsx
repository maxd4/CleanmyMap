import { renderToStaticMarkup } from "react-dom/server";
import { act } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { GreaterParisSelect } from "./greater-paris-select";
import { TerritorySuggestionList } from "./greater-paris-select-suggestions";

describe("GreaterParisSelect", () => {
  it("preserves the public selector façade and arrondissement choices", () => {
    const markup = renderToStaticMarkup(
      <GreaterParisSelect
        value={{
          country: "FR",
          level: "arrondissement",
          label: "Marseille 1er arrondissement",
          subtitle: "Mairie de secteur",
          arrondissement: 1,
          arrondissementCity: "Marseille",
        }}
        onChange={vi.fn()}
        appearance="light"
      />,
    );

    expect(markup).toContain("Territoire");
    expect(markup).toContain("Paris");
    expect(markup).toContain("Lyon");
    expect(markup).toContain("Marseille");
    expect(markup).toContain("Marseille 1er arrondissement");
  });

  it("keeps compact mode as a single search control", () => {
    const markup = renderToStaticMarkup(
      <GreaterParisSelect
        value={null}
        onChange={vi.fn()}
        compact
        placeholder="Rechercher une commune"
      />,
    );

    expect(markup).toContain('placeholder="Rechercher une commune"');
    expect(markup).not.toContain("Niveau de territoire");
  });

  it("exposes an ISO country control and keeps a foreign selection", () => {
    const markup = renderToStaticMarkup(
      <GreaterParisSelect
        value={{
          country: "CA",
          level: "province",
          label: "Québec",
          subtitle: "Canada",
          arrondissement: null,
          arrondissementCity: null,
        }}
        onChange={vi.fn()}
        appearance="light"
      />,
    );

    expect(markup).toContain("Code pays ISO 3166-1");
    expect(markup).toContain('value="CA"');
    expect(markup).toContain("Localité");
    expect(markup).toContain("Québec");
  });

  it("keeps suggestions as native buttons with an activation handler", () => {
    const onPick = vi.fn();
    const suggestion = {
      label: "Montévrain",
      subtitle: "Commune · Code INSEE 77307 · Code postal 77144 · Département Seine-et-Marne (77)",
      latitude: 48.87,
      longitude: 2.76,
      importance: null,
      kind: "commune" as const,
      administrativeLevel: "commune" as const,
      administrativeSource: "geo.api.gouv.fr/communes" as const,
      administrativeCode: "77307",
      departmentCode: "77",
      departmentName: "Seine-et-Marne",
      postalCodes: ["77144"],
    };
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<TerritorySuggestionList
        isOpen
        suggestions={[suggestion]}
        isLoading={false}
        errorMessage={null}
        trimmedQuery="Montevrain"
        compact
        isLight
        selectedLevelLabel="Commune"
        onPick={onPick}
      />);
    });

    const option = renderer.root.findAllByType("button")[0];
    const optionProps = option.props as { type?: string; onClick?: () => void };
    expect(optionProps.type).toBe("button");
    if (!optionProps.onClick) throw new Error("Suggestion button has no activation handler");
    act(optionProps.onClick);
    expect(onPick).toHaveBeenCalledWith(suggestion);
    act(() => renderer.unmount());
  });
});
