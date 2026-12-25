import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/sections/rubriques/rgpd-request-form", () => ({
  RgpdRequestForm: () => <form aria-label="Demande RGPD et support" />,
}));
vi.mock("@/lib/email-config", () => ({
  resolvePublicContactEmail: () => null,
}));

import ContactPage from "./page";

describe("ContactPage", () => {
  it("keeps the contact routes and account-deletion timing clear", () => {
    const markup = renderToStaticMarkup(<ContactPage />);

    expect(markup).toContain('href="mailto:');
    expect(markup).toContain("Demande RGPD et support");
    expect(markup).toContain("Le traitement est différé.");
    expect(markup).toContain("préparez un courriel modifiable.");
  });
});
