/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenDataSection } from "./open-data-section";

const preferences = vi.hoisted(() => ({ useSitePreferences: vi.fn(() => ({ locale: "fr" })) }));
vi.mock("@/components/ui/site-preferences-provider", () => preferences);
vi.mock("@/components/ui/cmm-button", () => ({ CmmButton: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/components/ui/cmm-card", () => ({ CmmCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/cmm-disclosure", () => ({ CmmDisclosure: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/sections/rubriques/shared", () => ({ SectionShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("./open-data-explorer", () => ({ OpenDataExplorer: () => <div>explorer</div> }));

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); host?.remove(); root = undefined; });

describe("OpenDataSection", () => {
  it("renders canonical report CTAs and the public dataset contract in French and English", async () => {
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => root!.render(<OpenDataSection />));
    expect(host.querySelector('a[href="/reports?tab=empreinte-ia"]')?.textContent).toContain("Mon empreinte IA");
    expect(host.querySelector('a[href="/reports?tab=quotas"]')?.textContent).toContain("Quotas des services");
    expect(host.querySelector('a[href="/reports"]')?.textContent).toContain("Consulter les rapports");
    expect(host.textContent).toContain("post_action_complete");
    preferences.useSitePreferences.mockReturnValue({ locale: "en" } as never);
    await act(async () => root!.render(<OpenDataSection />));
    expect(host.querySelector('a[href="/reports?tab=empreinte-ia"]')?.textContent).toContain("My AI footprint");
    expect(host.querySelector('a[href="/reports?tab=quotas"]')?.textContent).toContain("Service quotas");
    expect(host.querySelector('a[href="/reports"]')?.textContent).toContain("View reports");
    expect(host.textContent).toContain("Data dictionary");
  });
});
