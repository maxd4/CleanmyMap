import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const navigationDirectory = path.dirname(fileURLToPath(import.meta.url));
const sourceDirectory = path.resolve(navigationDirectory, "../..");

describe("global ribbon capture contract", () => {
  it("keeps sticky navigation in normal mode and marks it for capture mode", () => {
    const source = fs.readFileSync(
      path.join(navigationDirectory, "app-navigation-ribbon-shell.tsx"),
      "utf8",
    );

    expect(source).toContain("sticky top-[var(--app-ribbon-top-offset,0rem)]");
    expect(source).toContain("data-cmm-capture-sticky");
    expect(source).toContain("data-cmm-capture-stabilize");
  });

  it("keeps Sommaire in the home block and responsive tree only", () => {
    const source = fs.readFileSync(
      path.join(navigationDirectory, "app-navigation-ribbon-shell.tsx"),
      "utf8",
    );

    expect(source).not.toContain("href={EXPLORER_ROUTE}");
    expect(source).not.toContain("<List");
    expect(source).toContain('data-navigation-group-visibility="responsive"');
    expect(source).toContain('cmm-navigation-group--product xl:hidden');
    expect(source).toContain("<AppNavigationTreeMenu");
  });

  it("keeps the desktop block navigation centered between side controls", () => {
    const source = fs.readFileSync(
      path.join(navigationDirectory, "app-navigation-ribbon-shell.tsx"),
      "utf8",
    );
    expect(source).toContain(
      "xl:grid-cols-[auto_minmax(15rem,1fr)_auto]",
    );
    expect(source).toContain('xl:w-[9rem] 2xl:w-[10rem]');
    expect(source).toContain("<GlobalSearch");
    expect(source).toContain(
      'aria-label={locale === "fr" ? "Navigation par blocs" : "Block navigation"}',
    );
    expect(source).toContain('xl:col-start-1');
    expect(source).toContain('xl:col-start-2');
    expect(source).toContain('xl:col-start-3');
  });

  it("exposes the four visual ribbon levels without duplicating navigation", () => {
    const source = fs.readFileSync(
      path.join(navigationDirectory, "app-navigation-ribbon-shell.tsx"),
      "utf8",
    );
    const menusSource = fs.readFileSync(
      path.join(navigationDirectory, "app-navigation-ribbon-menus.tsx"),
      "utf8",
    );

    expect(source).toContain('data-navigation-group="primary"');
    expect(source).toContain('data-navigation-group="product"');
    expect(source).toContain('data-navigation-group="account"');
    expect(menusSource).toContain('data-navigation-utility-menu="preferences"');
    expect(menusSource).toContain('data-navigation-utility-menu="feedback"');
    expect(source).toContain('aria-label={locale === "fr" ? "Navigation principale" : "Primary navigation"}');
    expect(menusSource).toContain('data-navigation-utility-menu="feedback"');
  });

  it("uses a root capture attribute to make marked chrome static", () => {
    const source = fs.readFileSync(
      path.join(sourceDirectory, "styles/base.css"),
      "utf8",
    );

    expect(source).toContain(
      'html[data-cmm-capture-mode="true"] [data-cmm-capture-sticky]',
    );
    expect(source).toContain("position: static !important");
    expect(source).toContain(
      'html[data-cmm-capture-mode="true"] [data-cmm-capture-stabilize]',
    );
    expect(source).toContain("animation: none !important");
    expect(source).toContain("transition: none !important");
  });

  it("keeps the canonical full-page capture pipeline free of artificial cmmCapture overrides", () => {
    const captureSource = fs.readFileSync(
      path.resolve(
        navigationDirectory,
        "../../../../../documentation/pages_site/screen/capture-pages.mjs",
      ),
      "utf8",
    );
    const initializerSource = fs.readFileSync(
      path.join(sourceDirectory, "components/ui/capture-mode-initializer.tsx"),
      "utf8",
    );

    expect(captureSource).not.toContain('searchParams.set("cmmCapture"');
    expect(initializerSource).toContain('from "@/lib/ui/initializer-scripts"');
    expect(initializerSource).toMatch(
      /export\s*\{[^}]*CAPTURE_MODE_QUERY_PARAM[^}]*\}\s*from\s*["']@\/lib\/ui\/initializer-scripts["']/u,
    );
  });
});
