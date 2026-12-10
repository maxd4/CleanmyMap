import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { initialState } from "../model";
import {
  buildActionDeclarationExportPreviewDataUrl,
  buildActionDeclarationExportFilename,
  buildActionDeclarationShareText,
  getActionDeclarationExportTargets,
} from "@/lib/actions/exports/export-form-media";
import { normalizeActionDeclarationExportForm } from "@/lib/actions/exports/export-form-contract";
import {
  createActionDeclarationExportHistoryEntry,
  mergeActionDeclarationExportHistory,
} from "@/lib/actions/exports/export-form-history";
import {
  getActionDeclarationExportBundleImageTargets,
} from "@/lib/actions/exports/export-form-bundle";
import { ActionDeclarationExportPicker } from "./action-declaration-export-picker";
import { QaPreviewProvider } from "../qa-preview-context";

describe("ActionDeclarationExportPicker", () => {
  it("renders the main export choices", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionDeclarationExportPicker, {
        isOpen: true,
        onClose: () => undefined,
        form: {
          ...initialState,
          actionDate: "2026-05-20",
          associationName: "Association de test",
          locationLabel: "Quai de Seine",
        },
        actorName: "Alex",
      }),
    );

    expect(markup).toContain("Choisissez le format de sortie");
    expect(markup).toContain("Fichier PDF");
    expect(markup).toContain("PNG");
    expect(markup).toContain("Story Instagram");
    expect(markup).toContain("Publication Facebook");
    expect(markup).toContain("Publication X / Twitter");
  });

  it("disables export and sharing actions in QA preview", () => {
    const markup = renderToStaticMarkup(
      React.createElement(QaPreviewProvider, { value: true },
        React.createElement(ActionDeclarationExportPicker, {
          isOpen: true,
          onClose: () => undefined,
          form: initialState,
          actorName: "Alex",
        }),
      ),
    );

    const buttons = [...markup.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gu)].map(([button]) => button);
    expect(markup).toContain("role=\"status\"");
    expect(markup).toContain("Les aperçus et la sélection des formats restent disponibles.");
    for (const button of buttons.filter((item) => ["Copier la légende", "Télécharger les", "Ouvrir le PDF", "Partager natif", "Copier le lien", "Copier le texte"].some((label) => item.includes(label)))) {
      expect(button).toMatch(/\sdisabled(?:="")?/u);
    }
  });

  it("exposes the expected export targets and filenames", () => {
    const targets = getActionDeclarationExportTargets();
    expect(targets.map((target) => target.id)).toEqual([
      "pdf",
      "png",
      "story-instagram",
      "publication-facebook",
      "publication-x",
    ]);
    expect(targets.map((target) => target.label)).toEqual([
      "Fichier PDF",
      "PNG",
      "Story Instagram",
      "Publication Facebook",
      "Publication X / Twitter",
    ]);

    expect(
      buildActionDeclarationExportFilename(
        {
          ...initialState,
          actionDate: "2026-05-20",
        },
        "pdf",
      ),
    ).toBe("cleanmymap-declaration-2026-05-20-pdf.pdf");

    expect(
      buildActionDeclarationExportFilename(
        {
          ...initialState,
          actionDate: "2026-05-20",
        },
        "story-instagram",
      ),
    ).toBe("cleanmymap-declaration-2026-05-20-story-instagram.png");
  });

  it("keeps the pure SVG preview contract for image presets", () => {
    const dataUrl = buildActionDeclarationExportPreviewDataUrl(initialState, "Bénévole", "png");
    expect(dataUrl).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(decodeURIComponent(dataUrl.split(",", 2)[1] ?? "")).toContain('width="1080" height="1080"');
  });

  it("derives the current export total from the three categories and clears incomplete totals", () => {
    const form = {
      ...initialState,
      volunteersCount: "8",
      adultCount: "2",
      retiredCount: "1",
      childrenCount: "1",
    };
    const normalized = normalizeActionDeclarationExportForm(form);
    expect(normalized.volunteersCount).toBe("4");

    const incomplete = normalizeActionDeclarationExportForm({
      ...form,
      adultCount: "",
      volunteersCount: "8",
    });
    expect(incomplete.volunteersCount).toBe("");

    const historyEntry = createActionDeclarationExportHistoryEntry({
      filename: "current.png",
      label: "PNG",
      sourceLabel: "Réseaux sociaux",
      targetId: "png",
      actorName: "Alex",
      form,
    });
    expect(historyEntry.form.volunteersCount).toBe("4");
  });

  it("uses the canonical total in the export preview instead of the stale form total", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ActionDeclarationExportPicker, {
        isOpen: true,
        onClose: () => undefined,
        form: {
          ...initialState,
          actionDate: "2026-05-20",
          volunteersCount: "8",
          adultCount: "2",
          retiredCount: "1",
          childrenCount: "1",
        },
        actorName: "Alex",
      }),
    );

    expect(markup).toContain(">4</dd>");
    expect(markup).not.toContain(">8</dd>");
  });

  it("builds a useful share caption", () => {
    const text = buildActionDeclarationShareText({
      form: {
        ...initialState,
        actionDate: "2026-05-20",
        locationLabel: "Quai de Seine",
        wasteKg: "12.5",
        volunteersCount: "8",
        associationName: "Association de test",
      },
      actorName: "Alex",
      exportLabel: "Story Instagram",
    });

    expect(text).toContain("Story Instagram avec CleanMyMap");
    expect(text).toContain("Date: 20 mai 2026");
    expect(text).toContain("Quai de Seine");
    expect(text).toContain("12.5 kg collectés");
    expect(text).toContain("8 bénévoles mobilisés");
    expect(text).toContain("Déclaré par Alex");
    expect(text).toContain("#CleanMyMap");
  });

  it("builds bundle image targets in bundle order", () => {
    expect(
      getActionDeclarationExportBundleImageTargets("social").map((target) => target.id),
    ).toEqual([
      "story-instagram",
      "png",
      "publication-facebook",
      "publication-x",
    ]);

    expect(
      getActionDeclarationExportBundleImageTargets("institutionnel").map((target) => target.id),
    ).toEqual([
      "publication-facebook",
      "png",
    ]);
  });

  it("keeps export history most recent first and capped", () => {
    const current = createActionDeclarationExportHistoryEntry({
      filename: "current.png",
      label: "PNG",
      sourceLabel: "Réseaux sociaux",
      targetId: "png",
      actorName: "Alex",
      form: initialState,
    });
    current.id = "CURRENT";

    const previous = Array.from({ length: 9 }, (_, index) => {
      const entry = createActionDeclarationExportHistoryEntry({
        filename: `old-${index}.png`,
        label: `PNG ${index}`,
        sourceLabel: "Réseaux sociaux",
        targetId: "png",
        actorName: "Alex",
        form: initialState,
      });
      entry.id = `OLD-${index}`;
      return entry;
    });

    const merged = mergeActionDeclarationExportHistory(previous, [current]);

    expect(merged[0]?.id).toBe("CURRENT");
    expect(merged).toHaveLength(8);
    expect(merged.map((entry) => entry.id)).toContain("OLD-0");
  });
});
