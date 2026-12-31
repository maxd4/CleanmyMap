import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountErasureFlow } from "./account-erasure-flow";

const state = vi.hoisted(() => ({ fetch: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>() }));
vi.mock("@clerk/nextjs", () => ({
  useReverification: (callback: () => Promise<unknown>) => callback,
}));
vi.mock("@/components/ui/cmm-dialog", () => ({
  CmmDialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? <div role="dialog">{children}</div> : null,
}));

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function button(renderer: TestRenderer.ReactTestRenderer, label: string) {
  const found = renderer.root.findAllByType("button").find((node) => node.children.join("") === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

function callTestHandler(node: TestRenderer.ReactTestInstance, handler: string, ...args: unknown[]) {
  const props = node.props as Record<string, unknown>;
  const callback = props[handler];
  if (typeof callback !== "function") throw new TypeError(`Missing ${handler} handler.`);
  const typedCallback = callback as (...values: unknown[]) => unknown;
  return typedCallback(...args);
}

describe("account erasure UI flow", () => {
  beforeEach(() => {
    state.fetch.mockReset();
    state.fetch.mockImplementation(async (input) => {
      const path = String(input);
      if (path.endsWith("/prepare")) return new Response(JSON.stringify({ token: "challenge-token", expiresAt: "2099-01-01T00:00:00.000Z", operation: "account_erasure_request" }), { status: 201 });
      if (path.endsWith("/confirm")) return new Response(JSON.stringify({ requestId: "request-a", notificationStatus: "sent", deletionProcessed: false, message: "not deleted" }), { status: 201 });
      return new Response(JSON.stringify({ cancelled: true, requestId: "request-a", deletionProcessed: false }), { status: 200 });
    });
    vi.stubGlobal("fetch", state.fetch);
  });

  it("keeps the first surface mutation-free, confirms English through reverified server contract, and never claims deletion", async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<AccountErasureFlow locale="en" />); });
    expect(state.fetch).not.toHaveBeenCalled();
    await act(async () => { await callTestHandler(button(renderer, "Delete my account"), "onClick"); });
    expect(renderer.root.findAllByProps({ role: "dialog" })).toHaveLength(1);
    await act(async () => { await callTestHandler(button(renderer, "Continue"), "onClick"); });
    expect(state.fetch).toHaveBeenCalledWith("/api/account/deletion-request/prepare", expect.anything());
    const field = renderer.root.findByProps({ id: "account-erasure-confirmation" });
    expect(field.props.autoFocus).not.toBe(true);
    let prevented = false;
    await act(async () => { callTestHandler(field, "onKeyDown", { key: "Enter", preventDefault: () => { prevented = true; } }); });
    expect(prevented).toBe(true);
    await act(async () => { callTestHandler(field, "onChange", { target: { value: "DELETE MY ACCOUNT" } }); });
    await act(async () => { await callTestHandler(button(renderer, "Submit request"), "onClick"); });
    expect(state.fetch).toHaveBeenCalledWith("/api/account/deletion-request/confirm", expect.objectContaining({ body: JSON.stringify({ confirmation: "DELETE MY ACCOUNT", token: "challenge-token" }) }));
    expect(renderer.root.findAll((node) => node.children.join("").includes("Deletion performed: no.")).length).toBeGreaterThan(0);
  });
});
