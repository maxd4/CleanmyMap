import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AUTH_CLERK_SIGN_IN_APPEARANCE,
  AUTH_CLERK_SIGN_UP_APPEARANCE,
  AUTH_CLERK_USER_PROFILE_APPEARANCE,
  AuthPageShell,
} from "./auth-page-shell";

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const channels = color.replace("#", "").match(/.{2}/g)!.map((channel) => Number.parseInt(channel, 16) / 255);
    const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("AuthPageShell", () => {
  it.each([
    ["sign-in", "Retrouvez votre espace d’action", "/sign-up"],
    ["sign-up", "Rejoignez la communauté écologique", "/sign-in"],
  ] as const)("keeps the %s route in the shared sober two-column auth composition", (variant, title, switchHref) => {
    const markup = renderToStaticMarkup(
      <AuthPageShell variant={variant}>
        <p>Clerk surface</p>
      </AuthPageShell>,
    );

    expect(markup).toContain(`data-auth-page="${variant}"`);
    expect(markup).toContain(title);
    expect(markup).toContain("max-w-[1060px]");
    expect(markup).toContain("lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)]");
    expect(markup).not.toContain('class="rounded-2xl border border-emerald-100 bg-white');
    expect(markup).not.toContain("Bénéfices CleanMyMap");
    expect(markup).toContain(`href="${switchHref}"`);
    expect(markup).toContain('href="/conditions-generales-utilisation"');
    expect(markup).toContain('href="/politique-confidentialite"');
    expect(markup).toContain(">Accueil</span>");
    expect(markup).toContain("logo-grand-sombre.png");
    expect(markup).toContain("logo-court.png");
    expect(markup).not.toContain("<h1");
    expect(markup).not.toContain("bg-slate-950");
    expect(markup).not.toContain("bg-indigo");
    if (variant === "sign-in") {
      expect(markup).toContain("bg-amber-50/50");
      expect(markup).toContain("bg-[linear-gradient(160deg,#78350f_0%,#a16207_100%)]");
      expect(markup).toContain('class="text-sm leading-relaxed text-white"');
      expect(markup).not.toContain("emerald");
    } else {
      expect(markup).toContain("bg-emerald-50/40");
      expect(markup).toContain("bg-[linear-gradient(160deg,#052e22_0%,#064e3b_100%)]");
      expect(markup).not.toContain("amber");
    }
  });

  it("keeps independent gold sign-in and emerald sign-up Clerk appearances", () => {
    for (const appearance of [AUTH_CLERK_SIGN_IN_APPEARANCE, AUTH_CLERK_SIGN_UP_APPEARANCE]) {
      expect(appearance.elements.footerAction).toContain("hidden");
      expect(appearance.elements.logoBox).toContain("hidden");
      expect(appearance.elements.headerSubtitle).not.toContain("hidden");
    }
    expect(AUTH_CLERK_SIGN_IN_APPEARANCE.variables.colorPrimary).toBe("#9a5d00");
    expect(AUTH_CLERK_SIGN_IN_APPEARANCE.elements.formButtonPrimary).toContain("bg-amber-700");
    expect(AUTH_CLERK_SIGN_UP_APPEARANCE.variables.colorPrimary).toBe("#047857");
    expect(AUTH_CLERK_SIGN_UP_APPEARANCE.elements.formButtonPrimary).toContain("bg-emerald-600");
    expect(AUTH_CLERK_SIGN_IN_APPEARANCE.elements.formFieldInput).toContain("border-amber-300");
    expect(AUTH_CLERK_SIGN_UP_APPEARANCE.elements.formFieldInput).toContain("border-slate-200");
    expect(AUTH_CLERK_USER_PROFILE_APPEARANCE.variables.borderRadius).toBe("0.75rem");
    expect(contrastRatio(AUTH_CLERK_SIGN_IN_APPEARANCE.variables.colorPrimary, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(AUTH_CLERK_SIGN_UP_APPEARANCE.variables.colorPrimary, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(AUTH_CLERK_USER_PROFILE_APPEARANCE.variables.colorPrimary, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});
