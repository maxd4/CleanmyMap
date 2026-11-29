import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useChatShellRuntimeContext } from "./use-chat-shell-runtime-context";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), user: vi.fn(), swr: vi.fn(), surface: { active: true }, client: vi.fn(), tokenProvider: vi.fn(),
}));
vi.mock("@clerk/nextjs", () => ({ useAuth: mocks.auth, useUser: mocks.user }));
vi.mock("swr", () => ({ default: mocks.swr }));
vi.mock("../chat-surface-activity-context", () => ({ useChatSurfaceActivity: () => mocks.surface.active }));
vi.mock("@/lib/account/current-account-identity", () => ({ fetchCurrentAccountIdentity: vi.fn() }));
vi.mock("@/lib/clerk-supabase-token", () => ({ buildClerkSupabaseAccessTokenProvider: mocks.tokenProvider }));
vi.mock("@/lib/supabase/client", () => ({ getSupabaseBrowserClient: mocks.client }));

function render(selectedZone = "", enabled = true) {
  let value!: ReturnType<typeof useChatShellRuntimeContext>;
  let tree!: ReturnType<typeof create>;
  function Probe() { value = useChatShellRuntimeContext({ selectedZone, initialArrondissement: 4, enabled }); return null; }
  act(() => { tree = create(<Probe />); });
  return { value, unmount: () => act(() => tree.unmount()) };
}

describe("useChatShellRuntimeContext behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.surface.active = true;
    mocks.auth.mockReturnValue({ getToken: vi.fn(), isLoaded: true, isSignedIn: true });
    mocks.user.mockReturnValue({ user: { id: "member-1", fullName: "Camille", username: "camille", publicMetadata: { territoryArrondissement: 3 } } });
    mocks.swr.mockReturnValue({ data: { userId: "member-1", activeRole: "benevole", displayName: "Camille M.", handle: "camille-m" } });
    mocks.tokenProvider.mockReturnValue(vi.fn());
    mocks.client.mockReturnValue({ from: vi.fn() });
  });

  it("uses signed-in identity, profile territory, and a selected-zone override", () => {
    const profile = render();
    expect(profile.value).toMatchObject({ userId: "member-1", currentRoleLabel: "benevole", profileDefaultZone: "3e arrondissement", effectiveZone: "3e arrondissement", territoryFocus: 4, isProfileDefaultZone: true, senderDisplayName: "Camille M.", senderHandle: "camille-m" });
    profile.unmount();
    const selected = render("Centre de Paris");
    expect(selected.value).toMatchObject({ effectiveZone: "Centre de Paris", territoryFocus: null, isProfileDefaultZone: false });
    selected.unmount();
  });

  it("does not trust a mismatched identity, queries only active enabled signed-in surfaces, and falls back to Clerk display data", () => {
    mocks.swr.mockReturnValue({ data: { userId: "another-member", activeRole: "admin" } });
    const mismatch = render();
    expect(mismatch.value.currentRoleLabel).toBeNull();
    expect(mismatch.value.senderDisplayName).toBe("Camille");
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toEqual(["current-account-identity", "member-1"]);
    mismatch.unmount();
    mocks.surface.active = false;
    const inactive = render();
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toBeNull();
    expect(inactive.value.currentRoleLabel).toBeNull();
    inactive.unmount();
    mocks.surface.active = true;
    render("", false);
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toBeNull();
  });

  it("falls back safely without a user and tolerates browser-client construction failure", () => {
    mocks.auth.mockReturnValue({ getToken: vi.fn(), isLoaded: false, isSignedIn: false });
    mocks.user.mockReturnValue({ user: undefined });
    mocks.client.mockImplementationOnce(() => { throw new Error("browser client unavailable"); });
    mocks.swr.mockReturnValue({ data: null });
    const state = render();
    expect(state.value).toMatchObject({ currentAccountIdentity: null, currentRoleLabel: null, effectiveZone: "", isSignedIn: false, isLoaded: false, senderDisplayName: "Moi", senderHandle: "moi", supabase: null, userId: undefined });
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toBeNull();
    state.unmount();
  });
});
