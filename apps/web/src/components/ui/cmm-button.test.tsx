import { readFileSync } from "node:fs";
import Link from "next/link";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import {
  CmmButton,
  CmmButtonGroup,
  type ButtonSize,
  type ButtonTone,
  type ButtonVariant,
  type ButtonWidth,
} from "./cmm-button";

const css = [
  readFileSync(new URL("../../styles/tokens.css", import.meta.url), "utf8"),
  readFileSync(new URL("../../styles/actions.css", import.meta.url), "utf8"),
  readFileSync(new URL("../../styles/display-modes.css", import.meta.url), "utf8"),
].join("\n");
const source = readFileSync(new URL("./cmm-button.tsx", import.meta.url), "utf8");
const layoutSource = readFileSync(new URL("../../app/layout.tsx", import.meta.url), "utf8");
const globalStyles = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");

const BUTTON_TONES: ButtonTone[] = [
  "primary",
  "secondary",
  "tertiary",
  "important",
  "critical",
  "destructive",
];
const BUTTON_SIZES: ButtonSize[] = ["sm", "md", "lg"];
const BUTTON_VARIANTS: ButtonVariant[] = ["default", "pill", "ghost"];
const BUTTON_WIDTHS: ButtonWidth[] = ["auto", "wide"];
const BUTTON_CONTRACT_CASES = BUTTON_TONES.flatMap((tone) =>
  BUTTON_SIZES.flatMap((size) =>
    BUTTON_VARIANTS.flatMap((variant) =>
      BUTTON_WIDTHS.map((width) => ({ tone, size, variant, width })),
    ),
  ),
);

describe("CmmButton", () => {
  it("exposes the canonical tone, size, variant and width contract", () => {
    BUTTON_CONTRACT_CASES.forEach(({ tone, size, variant, width }) => {
      const markup = renderToStaticMarkup(
        <CmmButton tone={tone} size={size} variant={variant} width={width}>
          Action
        </CmmButton>,
      );

      expect(markup).toContain('class="cmm-button"');
      expect(markup).toContain(`data-cmm-button-tone="${tone}"`);
      expect(markup).toContain(`data-cmm-button-size="${size}"`);
      expect(markup).toContain(`data-cmm-button-variant="${variant}"`);
      expect(markup).toContain(`data-cmm-button-width="${width}"`);
    });
  });

  it("supports a wide button spanning two columns in a balanced group", () => {
    const markup = renderToStaticMarkup(
      <CmmButtonGroup layout="two-column">
        <CmmButton>Premier</CmmButton>
        <CmmButton>Deuxième</CmmButton>
        <CmmButton width="wide">Troisième</CmmButton>
      </CmmButtonGroup>,
    );

    expect(markup).toContain('data-cmm-button-group-layout="two-column"');
    expect(markup).toContain('data-cmm-button-width="wide"');
  });

  it("renders a native button with its preserved attributes", () => {
    const markup = renderToStaticMarkup(
      <CmmButton
        ariaLabel="Enregistrer"
        title="Enregistrer les modifications"
        type="submit"
        onClick={() => undefined}
      >
        Enregistrer
      </CmmButton>,
    );

    expect(markup).toMatch(/^<button type="submit"/);
    expect(markup).toContain('aria-label="Enregistrer"');
    expect(markup).toContain('title="Enregistrer les modifications"');
    expect(markup).toContain(">Enregistrer</button>");
  });

  it("keeps links accessible and blocked when disabled", () => {
    const markup = renderToStaticMarkup(
      <CmmButton href="/actions" prefetch tone="secondary" disabled>
        Voir les actions
      </CmmButton>,
    );

    expect(markup).toContain('href="/actions"');
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain('data-cmm-button-disabled="true"');
    expect(source).toContain("event.preventDefault()");
    expect(source).toContain("event.stopPropagation()");
  });

  it("opens external and consultable document links safely with an accessible new-tab name", () => {
    for (const href of ["https://example.test/guide", "//cdn.example.test/guide", "/files/guide.pdf?token=signed", "/docs/development/guide", "/guides/intro.markdown?lang=en"]) {
      const markup = renderToStaticMarkup(
        <CmmButton href={href} ariaLabel="Consulter le document">Consulter</CmmButton>,
      );

      expect(markup).toContain('target="_blank"');
      expect(markup).toContain('rel="noopener noreferrer"');
      expect(markup).toContain('aria-label="Consulter le document (ouvre dans un nouvel onglet)"');
    }
  });

  it("preserves internal, mail and telephone navigation and keeps downloads in the current context", () => {
    for (const href of ["/actions", "#documents", "mailto:a@example.test", "tel:+33123456789"]) {
      const markup = renderToStaticMarkup(<CmmButton href={href}>Ouvrir</CmmButton>);
      expect(markup).not.toContain('target="_blank"');
    }

    const download = renderToStaticMarkup(
      <CmmButton href="https://storage.example.test/report.pdf" download="rapport.pdf">Télécharger</CmmButton>,
    );
    expect(download).toContain('download="rapport.pdf"');
    expect(download).not.toContain('target="_blank"');

    const nativeHandler = renderToStaticMarkup(
      <CmmButton href="mailto:a@example.test" openInNewTab>Contacter</CmmButton>,
    );
    expect(nativeHandler).not.toContain('target="_blank"');

    const asChildDownload = renderToStaticMarkup(
      <CmmButton asChild>
        <a href="/files/manual.pdf" download="manual.pdf">Télécharger</a>
      </CmmButton>,
    );
    expect(asChildDownload).toContain('download="manual.pdf"');
    expect(asChildDownload).not.toContain('target="_blank"');
  });

  it("marks loading controls busy without replacing their label", () => {
    const markup = renderToStaticMarkup(
      <CmmButton loading tone="primary">
        Publier le signalement
      </CmmButton>,
    );

    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('data-cmm-button-loading="true"');
    expect(markup).toContain(">Publier le signalement</button>");
  });

  it("composes asChild while preserving the child element", () => {
    const markup = renderToStaticMarkup(
      <CmmButton asChild tone="tertiary" ariaLabel="Ouvrir le profil">
        <Link href="/profil">Profil</Link>
      </CmmButton>,
    );

    expect(markup).toContain('href="/profil"');
    expect(markup).toContain('class="cmm-button"');
    expect(markup).toContain('aria-label="Ouvrir le profil"');
    expect(markup).toContain('data-cmm-button-tone="tertiary"');
    expect(markup).toContain(">Profil</a>");
  });

  it("applies the external resource policy through asChild", () => {
    const markup = renderToStaticMarkup(
      <CmmButton asChild>
        <Link href="https://example.test/guide">Guide externe</Link>
      </CmmButton>,
    );

    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain("ouvre dans un nouvel onglet");
  });

  it("preserves child rel tokens and secures an explicitly blank child link", () => {
    const markup = renderToStaticMarkup(
      <CmmButton asChild rel="external nofollow">
        <Link href="/profile" target="_blank" rel="ugc" aria-label="Profil">Profil</Link>
      </CmmButton>,
    );

    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="external nofollow ugc noopener noreferrer"');
    expect(markup).toContain('aria-label="Profil (ouvre dans un nouvel onglet)"');
  });

  it("localizes new-tab names to the active French or English preference", () => {
    const french = renderToStaticMarkup(
      <SitePreferencesProvider initialLocale="fr">
        <CmmButton href="https://example.test/guide" ariaLabel="Consulter">Guide</CmmButton>
      </SitePreferencesProvider>,
    );
    const english = renderToStaticMarkup(
      <SitePreferencesProvider initialLocale="en">
        <CmmButton href="https://example.test/guide" ariaLabel="Read">Guide</CmmButton>
      </SitePreferencesProvider>,
    );

    expect(french).toContain('aria-label="Consulter (ouvre dans un nouvel onglet)"');
    expect(english).toContain('aria-label="Read (opens in a new tab)"');
  });

  it("localizes the shared accessible hint according to the document language", () => {
    expect(layoutSource).toContain('<span lang="fr">Ouvre dans un nouvel onglet.</span>');
    expect(layoutSource).toContain('<span lang="en">Opens in a new tab.</span>');
    expect(globalStyles).toContain('html:lang(en) #cmm-new-tab-hint [lang="fr"]');
    expect(globalStyles).toContain('html:not(:lang(en)) #cmm-new-tab-hint [lang="en"]');
  });

  it("defines dimensions, states, modes and reduced-motion behavior in CSS", () => {
    for (const token of [
      "--cmm-button-height-sm: 2.5rem",
      "--cmm-button-height-md: 2.75rem",
      "--cmm-button-height-lg: 3rem",
      "--cmm-button-padding-x-sm: 0.75rem",
      "--cmm-button-padding-x-md: 1rem",
      "--cmm-button-padding-x-lg: 1.25rem",
      "--cmm-button-gap: 0.5rem",
      "--cmm-button-shadow",
      "--cmm-button-transition",
    ]) {
      expect(css).toContain(token);
    }

    expect(css).toContain("--cmm-button-radius: var(--radius-sm);");
    expect(css).toContain("--cmm-button-radius: var(--radius-full);");
    expect(css).toContain('[data-cmm-button-width="wide"]');
    expect(css).toContain('[data-cmm-button-group-layout="two-column"]');
    expect(css).toContain('[data-display-mode="minimaliste"] .cmm-button');
    expect(css).toContain('[data-display-mode="sobre"] .cmm-button');
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("--cmm-button-shadow-hover: var(--shadow-elevated);");
    expect(css).not.toContain("--cmm-button-hover-transform");
    expect(css).not.toContain("--cmm-button-active-transform");
    expect(css).toContain("box-shadow: var(--cmm-button-shadow-hover);");
    expect(css).not.toContain("transform: var(--cmm-button-hover-transform)");
    expect(css).not.toContain("transform: var(--cmm-button-active-transform)");
    expect(source).not.toContain('tone?: ButtonTone | "muted"');
    expect(source).not.toContain("cmm-interactive");
  });
});
