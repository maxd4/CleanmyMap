import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSettingsEditor, type AccountSettingsInitialData } from "./account-settings-editor";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const viewState = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
const routerRefresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh }) }));

vi.mock("./account-settings-editor.view", () => ({
  AccountSettingsView: (props: Record<string, unknown>) => {
    viewState.current = props;
    return null;
  },
}));

const initialData: AccountSettingsInitialData = {
  firstName: "Marie",
  lastName: "Curie",
  email: "marie@example.com",
  imageUrl: null,
  handle: "marie_curie",
  displayNameMode: "full_name",
  locationPreferences: { residence: null, work: null },
  activityStatus: "active",
  ageBand: "15_or_over",
};

function response(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function lifecycleResponse(overrides: Record<string, unknown> = {}) {
  return response({
    handle: "marie_curie",
    previousHandle: "old_marie",
    previousHandleExpiresAt: "2027-04-01T10:00:00.000Z",
    handleChangedAt: "2027-01-01T10:00:00.000Z",
    nextChangeAt: "2027-01-08T10:00:00.000Z",
    ...overrides,
  });
}

function renderEditor(locale: "fr" | "en" = "fr"): { renderer: ReactTestRenderer; props: () => Record<string, unknown> } {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<AccountSettingsEditor locale={locale} initialData={initialData} />);
  });
  return { renderer, props: () => viewState.current as Record<string, unknown> };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe("AccountSettingsEditor behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewState.current = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects blank identity locally and never sends an incomplete payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue(lifecycleResponse());
    vi.stubGlobal("fetch", fetchMock);
    const editor = renderEditor();

    act(() => {
      (editor.props().setFirstName as (value: string) => void)("   ");
      (editor.props().setLastName as (value: string) => void)("");
    });
    await act(async () => {
      (editor.props().onSaveIdentity as () => void)();
      await flush();
    });

    expect(editor.props().identityState).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/users/profile/handle", expect.objectContaining({ cache: "no-store" }));
    editor.renderer.unmount();
  });

  it("keeps Clerk/Supabase synchronization pending distinct from a hard identity error", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(lifecycleResponse())
      .mockResolvedValueOnce(response({ status: "clerk_updated_supabase_sync_pending" }, 503));
    vi.stubGlobal("fetch", fetchMock);
    const editor = renderEditor();

    await act(async () => {
      (editor.props().onSaveIdentity as () => void)();
      await flush();
    });

    expect(editor.props().identityState).toBe("pending");
    expect(fetchMock).toHaveBeenCalledWith("/api/account/identity", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ firstName: "Marie", lastName: "Curie" }),
    }));
    editor.renderer.unmount();
  });

  it("classifies handle conflicts, validation responses and provider failures separately", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(lifecycleResponse())
      .mockResolvedValueOnce(response({ error: "taken" }, 409))
      .mockResolvedValueOnce(response({ error: "invalid" }, 422))
      .mockResolvedValueOnce(response({ error: "unavailable" }, 503));
    vi.stubGlobal("fetch", fetchMock);
    const editor = renderEditor();

    await act(async () => {
      (editor.props().setHandle as (value: string) => void)("already_taken");
      (editor.props().onConfirmHandle as () => void)();
      await flush();
    });
    expect(editor.props().handleError).toBe("conflict");

    await act(async () => {
      (editor.props().onConfirmHandle as () => void)();
      await flush();
    });
    expect(editor.props().handleError).toBe("validation");

    await act(async () => {
      (editor.props().onConfirmHandle as () => void)();
      await flush();
    });
    expect(editor.props().handleError).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    editor.renderer.unmount();
  });

  it("keeps location states independent and accepts the requested age-band fallback", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(lifecycleResponse())
      .mockResolvedValueOnce(response({ locationPreferences: { residence: null, work: null } }))
      .mockResolvedValueOnce(response({ status: "clerk_updated_supabase_sync_pending" }, 503))
      .mockResolvedValueOnce(response(undefined))
      .mockResolvedValueOnce(response({ error: "unavailable" }, 503));
    vi.stubGlobal("fetch", fetchMock);
    const editor = renderEditor();

    await act(async () => {
      (editor.props().onSaveLocation as (kind: "residence" | "work") => void)("residence");
      await flush();
    });
    expect((editor.props().locationState as Record<string, string>).residence).toBe("saved");

    await act(async () => {
      (editor.props().onSaveLocation as (kind: "residence" | "work") => void)("work");
      await flush();
    });
    expect((editor.props().locationState as Record<string, string>).residence).toBe("saved");
    expect((editor.props().locationState as Record<string, string>).work).toBe("pending");

    await act(async () => {
      (editor.props().onSaveAgeBand as (value: "under_15" | "15_or_over" | "unknown") => void)("unknown");
      await flush();
    });
    expect(editor.props().ageBand).toBe("unknown");
    expect(editor.props().ageBandState).toBe("saved");

    await act(async () => {
      (editor.props().onSaveAgeBand as (value: "under_15" | "15_or_over" | "unknown") => void)("under_15");
      await flush();
    });
    expect(editor.props().ageBandState).toBe("error");
    editor.renderer.unmount();
  });

  it("loads private lifecycle state and submits only after confirmation with the normalized handle", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(lifecycleResponse())
      .mockResolvedValueOnce(response({
        status: "updated",
        handle: "new_handle",
        previousHandle: "marie_curie",
        previousHandleExpiresAt: "2027-04-01T10:00:00.000Z",
        handleChangedAt: "2027-01-02T10:00:00.000Z",
        nextChangeAt: "2027-01-09T10:00:00.000Z",
      }));
    vi.stubGlobal("fetch", fetchMock);
    routerRefresh.mockReset();
    const editor = renderEditor();
    await act(async () => { await flush(); });

    act(() => (editor.props().setHandle as (value: string) => void)("New_Handle"));
    act(() => (editor.props().onSaveHandle as () => void)());
    expect(editor.props().showHandleConfirm).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      (editor.props().onConfirmHandle as () => void)();
      await flush();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/users/profile/handle", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ handle: "new_handle" }),
    }));
    expect(editor.props().handle).toBe("new_handle");
    expect(editor.props().handleLifecycleState).toBe("ready");
    expect(routerRefresh).toHaveBeenCalledTimes(1);
    editor.renderer.unmount();
  });

  it("refreshes canonical state on a cooldown conflict and keeps the returned date", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(lifecycleResponse({ nextChangeAt: null, previousHandle: null, previousHandleExpiresAt: null }))
      .mockResolvedValueOnce(response({ code: "HANDLE_CHANGE_TOO_SOON" }, 409))
      .mockResolvedValueOnce(lifecycleResponse({ nextChangeAt: "2027-01-08T10:00:00.000Z" }));
    vi.stubGlobal("fetch", fetchMock);
    const editor = renderEditor();
    await act(async () => { await flush(); });
    act(() => (editor.props().setHandle as (value: string) => void)("new_handle"));
    await act(async () => {
      (editor.props().onConfirmHandle as () => void)();
      await flush();
    });
    expect(editor.props().handleError).toBe("cooldown");
    expect(editor.props().handleLifecycle).toMatchObject({ nextChangeAt: "2027-01-08T10:00:00.000Z" });
    editor.renderer.unmount();
  });

  it("marks an unreadable temporal contract unavailable instead of inventing dates", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({
      handle: "marie_curie",
      previousHandle: "old_marie",
      previousHandleExpiresAt: null,
      handleChangedAt: "2027-01-01T10:00:00.000Z",
      nextChangeAt: null,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const editor = renderEditor();
    await act(async () => { await flush(); });
    expect(editor.props().handleLifecycleState).toBe("unavailable");
    expect(editor.props().handleLifecycle).toBeNull();
    editor.renderer.unmount();
  });

  it("keeps account erasure and network failures distinct and localizes the confirmation", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(lifecycleResponse({ previousHandle: null, previousHandleExpiresAt: null, nextChangeAt: null, handleChangedAt: null }))
      .mockResolvedValueOnce(response({ code: "ACCOUNT_ERASURE_FROZEN" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    const french = renderEditor("fr");
    await act(async () => { await flush(); });
    expect((french.props().copy as Record<string, string>).handleConfirmTitle).toBe("Confirmer le changement de pseudonyme");
    act(() => (french.props().setHandle as (value: string) => void)("new_handle"));
    await act(async () => {
      (french.props().onConfirmHandle as () => void)();
      await flush();
    });
    expect(french.props().handleError).toBe("erasure");
    french.renderer.unmount();

    const failedFetch = vi.fn()
      .mockResolvedValueOnce(lifecycleResponse({ previousHandle: null, previousHandleExpiresAt: null, nextChangeAt: null, handleChangedAt: null }))
      .mockRejectedValueOnce(new Error("network unavailable"));
    vi.stubGlobal("fetch", failedFetch);
    const english = renderEditor("en");
    await act(async () => { await flush(); });
    expect((english.props().copy as Record<string, string>).handleConfirmTitle).toBe("Confirm handle change");
    act(() => (english.props().setHandle as (value: string) => void)("new_handle"));
    await act(async () => {
      (english.props().onConfirmHandle as () => void)();
      await flush();
    });
    expect(english.props().handleError).toBe("network");
    english.renderer.unmount();
  });
});
