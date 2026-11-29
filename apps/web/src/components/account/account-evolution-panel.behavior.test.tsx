// @vitest-environment jsdom

import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import useSWR, { SWRConfig, unstable_serialize, useSWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountEvolutionPanel } from "./account-evolution-panel";

vi.mock("@/components/sections/rubriques/promotion-request-form", () => ({
  PromotionRequestForm: ({ onSubmitted }: { onSubmitted?: () => void | Promise<void> }) => {
    (globalThis as typeof globalThis & { __promotionRequestSubmitted?: () => void | Promise<void> }).__promotionRequestSubmitted = onSubmitted;
    return <div data-testid="promotion-request-form" />;
  },
}));

const keyFor = (userId: string) => ["account-promotion-requests", userId] as const;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function MutatorCapture({ onReady }: { onReady: (mutate: ReturnType<typeof useSWRConfig>["mutate"]) => void }) {
  const { mutate } = useSWRConfig();
  React.useEffect(() => onReady(mutate), [mutate, onReady]);
  return null;
}

function CacheValue({ userId }: { userId: string }) {
  const { data } = useSWR<boolean>(keyFor(userId), null, { revalidateOnMount: false });
  return <output data-testid={`cache-${userId}`}>{String(data)}</output>;
}

function Panel({ userId, initialStatusAvailable = false }: { userId: string; initialStatusAvailable?: boolean }) {
  return (
    <AccountEvolutionPanel
      userId={userId}
      currentRole="benevole"
      activeRole="benevole"
      initialRequest={null}
      initialStatusAvailable={initialStatusAvailable}
    />
  );
}

function jsonResponse(status: "pending_owner_review" | "rejected"): Response {
  return {
    ok: true,
    json: async () => ({ items: [{
      createdAt: "2026-11-01T00:00:00.000Z",
      requestedRole: "elu",
      status,
      reviewedAt: null,
    }] }),
  } as Response;
}

describe("AccountEvolutionPanel SWR account isolation", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    delete (globalThis as typeof globalThis & { __promotionRequestSubmitted?: () => void | Promise<void> }).__promotionRequestSubmitted;
    vi.unstubAllGlobals();
  });

  it("refreshing account A leaves account B's cached promotion status unchanged", async () => {
    const cache = new Map();
    const provider = () => cache;
    let mutateCache: ReturnType<typeof useSWRConfig>["mutate"] | undefined;
    const captureMutator = (mutate: ReturnType<typeof useSWRConfig>["mutate"]) => { mutateCache = mutate; };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse("pending_owner_review"));
    vi.stubGlobal("fetch", fetchMock);

    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(
        <SWRConfig value={{ provider }}>
          <MutatorCapture onReady={captureMutator} />
          <CacheValue userId="account-a" />
          <CacheValue userId="account-b" />
        </SWRConfig>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await mutateCache?.(keyFor("account-a"), false, { revalidate: false });
      await mutateCache?.(keyFor("account-b"), false, { revalidate: false });
    });

    act(() => {
      root.render(
        <SWRConfig value={{ provider }}>
          <MutatorCapture onReady={captureMutator} />
          <CacheValue userId="account-a" />
          <CacheValue userId="account-b" />
          <Panel userId="account-a" />
        </SWRConfig>,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="cache-account-a"]')?.textContent).toBe("true");
    expect(host.querySelector('[data-testid="cache-account-b"]')?.textContent).toBe("false");
  });

  it("lets the user retry after the promotion status request fails", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("temporary network failure"))
      .mockResolvedValueOnce(jsonResponse("rejected"));
    vi.stubGlobal("fetch", fetchMock);
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(<SWRConfig value={{ provider: () => new Map() }}><Panel userId="account-a" /></SWRConfig>);
    });

    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.textContent).toContain("Le statut de votre demande est indisponible");
    const retryButton = Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Réessayer"));
    expect(retryButton).toBeDefined();

    await act(async () => {
      retryButton!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-testid="promotion-request-form"]')).not.toBeNull();
  });

  it("discards a late response after the panel changes account", async () => {
    let resolveResponse!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { resolveResponse = resolve; })));
    const cache = new Map();
    const provider = () => cache;
    let mutateCache: ReturnType<typeof useSWRConfig>["mutate"] | undefined;
    const captureMutator = (mutate: ReturnType<typeof useSWRConfig>["mutate"]) => { mutateCache = mutate; };
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(
        <SWRConfig value={{ provider }}>
          <MutatorCapture onReady={captureMutator} />
          <CacheValue userId="account-b" />
        </SWRConfig>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await mutateCache?.(keyFor("account-b"), false, { revalidate: false });
    });
    act(() => {
      root.render(
        <SWRConfig value={{ provider }}>
          <MutatorCapture onReady={captureMutator} />
          <CacheValue userId="account-b" />
          <Panel userId="account-a" />
        </SWRConfig>,
      );
    });
    await act(async () => { await Promise.resolve(); });

    act(() => {
      root.render(
        <SWRConfig value={{ provider }}>
          <MutatorCapture onReady={captureMutator} />
          <CacheValue userId="account-b" />
          <Panel userId="account-b" initialStatusAvailable />
        </SWRConfig>,
      );
    });
    expect(host.textContent).not.toContain("Vérification de votre demande…");
    expect(host.querySelector('[data-testid="promotion-request-form"]')).not.toBeNull();
    await act(async () => {
      resolveResponse(jsonResponse("pending_owner_review"));
      await Promise.resolve();
    });

    expect(host.textContent).not.toContain("Demande en cours d’examen");
    expect(host.querySelector('[data-testid="cache-account-b"]')?.textContent).toBe("false");
    expect(host.querySelector('[data-testid="promotion-request-form"]')).not.toBeNull();
  });

  it("ignores a submitted callback retained across account change or unmount", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse("rejected"));
    vi.stubGlobal("fetch", fetchMock);
    const submitted = () => (globalThis as typeof globalThis & { __promotionRequestSubmitted?: () => void | Promise<void> }).__promotionRequestSubmitted;
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(<SWRConfig value={{ provider: () => new Map() }}><Panel userId="account-a" initialStatusAvailable /></SWRConfig>);
    });
    const callbackForA = submitted();
    expect(callbackForA).toBeTypeOf("function");

    act(() => {
      root.render(<SWRConfig value={{ provider: () => new Map() }}><Panel userId="account-b" initialStatusAvailable /></SWRConfig>);
    });
    await act(async () => { await callbackForA?.(); });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Vérification de votre demande…");
    expect(host.querySelector('[data-testid="promotion-request-form"]')).not.toBeNull();

    const callbackForB = submitted();
    act(() => root.unmount());
    await act(async () => { await callbackForB?.(); });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not mutate SWR after the panel unmounts", async () => {
    let resolveResponse!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { resolveResponse = resolve; })));
    const cache = new Map();
    const provider = () => cache;
    let mutateCache: ReturnType<typeof useSWRConfig>["mutate"] | undefined;
    const captureMutator = (mutate: ReturnType<typeof useSWRConfig>["mutate"]) => { mutateCache = mutate; };
    host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(<SWRConfig value={{ provider }}><MutatorCapture onReady={captureMutator} /><Panel userId="account-a" /></SWRConfig>);
    });
    await act(async () => {
      await Promise.resolve();
      await mutateCache?.(keyFor("account-a"), false, { revalidate: false });
    });

    act(() => root.unmount());
    await act(async () => {
      resolveResponse(jsonResponse("pending_owner_review"));
      await Promise.resolve();
    });
    const entry = cache.get(unstable_serialize(keyFor("account-a"))) as { data?: boolean } | undefined;
    expect(entry?.data).toBe(false);
  });
});
