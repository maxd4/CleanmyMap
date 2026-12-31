import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PolitiqueCookiesPage from "./page";

describe("politique cookies table semantics", () => {
  it("gives the retention table an accessible name without changing its columns or data", () => {
    const markup = renderToStaticMarkup(<PolitiqueCookiesPage />);

    expect(markup).toContain(
      '<caption class="sr-only">Durées de conservation des cookies, consentements, sessions et préférences de site</caption>',
    );
    expect(markup.match(/<th scope="col"/g)).toHaveLength(2);
    expect(markup).toContain("Consentement");
    expect(markup).toContain("Cookies analytiques");
    expect(markup).toContain("Sessions d&#x27;authentification");
    expect(markup).toContain("Préférences de site");
  });

  it("distinguishes local functional storage from consent-based analytics storage", () => {
    const markup = renderToStaticMarkup(<PolitiqueCookiesPage />);

    expect(markup).toContain("cmm.weather.selected-location");
    expect(markup).toContain("cleanmymap.funnel.session_id");
    expect(markup).toContain("cleanmymap.theme");
    expect(markup).toContain("cmm_action_draft");
    expect(markup).toContain("cmm:signalement:pending-draft:v1");
    expect(markup).toContain("cleanmymap.action_declaration_export_history.v1");
    expect(markup).toContain("cleanmymap_quiz_srs");
    expect(markup).toContain("stockages de navigation et de parcours analytiques");
  });
});
