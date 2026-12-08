import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/preview/actions/new" }));

import { RootLayoutHead } from "./root-layout-head";
import { RootLayoutProviders } from "./root-layout-providers";

describe("local QA root shell", () => {
  it("does not mount authentication, analytics, preferences, or their browser initializer", () => {
    const markup = renderToStaticMarkup(
      <RootLayoutProviders clerkRuntime={{ publishableKey: "synthetic" }}>
        <p>QA form</p>
      </RootLayoutProviders>,
    );
    const head = renderToStaticMarkup(<RootLayoutHead />);

    expect(markup).toContain("QA form");
    expect(markup).not.toContain("Aller au contenu principal");
    expect(head).toBe("");
  });
});
