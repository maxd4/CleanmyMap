import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@clerk/nextjs/server";
import { loadPublicMemberProfile } from "@/lib/profile-publication";
import { getServerLocale } from "@/lib/server-preferences";
import PublicMemberPage, { generateMetadata } from "./page";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("@/lib/profile-publication", () => ({ loadPublicMemberProfile: vi.fn() }));
vi.mock("@/lib/server-preferences", () => ({ getServerLocale: vi.fn() }));

const profile = {
  profileId: "user-public-1",
  displayName: "Camille",
  handle: "camille_verte",
  previousHandle: null,
  avatarUrl: null,
  bio: null,
  gamification: null,
  activity: null,
  territory: null,
} as NonNullable<Awaited<ReturnType<typeof loadPublicMemberProfile>>>;

async function renderPage() {
  const element = await PublicMemberPage({
    params: Promise.resolve({ handle: profile.handle }),
  });
  return renderToStaticMarkup(element);
}

describe("public member page owner link", () => {
  beforeEach(() => {
    vi.mocked(loadPublicMemberProfile).mockResolvedValue(profile);
    vi.mocked(getServerLocale).mockResolvedValue("fr");
  });

  it("shows the settings link when Clerk identifies the profile owner", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: profile.profileId } as Awaited<ReturnType<typeof auth>>);

    const markup = await renderPage();

    expect(markup).toContain('href="/reglages"');
    expect(markup).toContain("Modifier mon profil");
  });

  it("hides the settings link from another authenticated user", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "another-user" } as Awaited<ReturnType<typeof auth>>);

    const markup = await renderPage();

    expect(markup).not.toContain('href="/reglages"');
    expect(markup).not.toContain("Modifier mon profil");
  });

  it("hides the settings link from anonymous visitors", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as Awaited<ReturnType<typeof auth>>);

    const markup = await renderPage();

    expect(markup).not.toContain('href="/reglages"');
    expect(markup).not.toContain("Modifier mon profil");
  });

  it("shows a generic unavailable state when the public projection cannot be read", async () => {
    vi.mocked(loadPublicMemberProfile).mockRejectedValue(new Error("private SQL detail"));
    vi.mocked(auth).mockResolvedValue({ userId: null } as Awaited<ReturnType<typeof auth>>);

    const markup = await renderPage();
    const metadata = await generateMetadata({ params: Promise.resolve({ handle: profile.handle }) });

    expect(markup).toContain("Ce profil est temporairement indisponible.");
    expect(markup).not.toContain("private SQL detail");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it("keeps unpublished or revoked profiles out of search indexes", async () => {
    vi.mocked(loadPublicMemberProfile).mockResolvedValue(null);

    const metadata = await generateMetadata({ params: Promise.resolve({ handle: profile.handle }) });

    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
