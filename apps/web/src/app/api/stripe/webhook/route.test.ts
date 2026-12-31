import { beforeEach, describe, expect, it, vi } from "vitest";

const constructEventMock = vi.hoisted(() => vi.fn());
const rpcMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "stripe-signature": "sig_test" }),
}));
vi.mock("@/lib/env", () => ({
  env: { STRIPE_SECRET_KEY: "sk_test_local", STRIPE_WEBHOOK_SECRET: "whsec_test" },
}));
vi.mock("@/lib/services/stripe", () => ({
  getStripeClient: () => ({ webhooks: { constructEvent: constructEventMock } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: () => ({ rpc: rpcMock }),
}));

import { POST } from "./route";

beforeEach(() => vi.clearAllMocks());

const post = () => POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: "{}" }));
const checkoutEvent = (overrides: Record<string, unknown> = {}) => ({
  id: "evt_checkout_1",
  type: "checkout.session.completed",
  created: 1_750_000_000,
  data: {
    object: {
      id: "cs_test_1",
      payment_status: "paid",
      amount_total: 2500,
      currency: "eur",
      payment_intent: "pi_test_1",
      metadata: { funding_category: "equipment" },
      ...overrides,
    },
  },
});

describe("POST /api/stripe/webhook", () => {
  it("rejects an invalid signature without mutation", async () => {
    constructEventMock.mockImplementationOnce(() => { throw new Error("bad signature"); });
    const response = await post();
    expect(response.status).toBe(400);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("applies a verified paid Checkout event through the idempotent funding RPC", async () => {
    constructEventMock.mockReturnValueOnce(checkoutEvent());
    rpcMock.mockResolvedValueOnce({ data: true, error: null });

    const response = await post();
    expect(response.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("apply_funding_checkout", expect.objectContaining({
      p_event_id: "evt_checkout_1",
      p_session_id: "cs_test_1",
      p_payment_intent_id: "pi_test_1",
      p_category: "equipment",
      p_amount_total_cents: 2500,
      p_currency: "eur",
    }));
  });

  it("accepts a verified asynchronous success only after Stripe marks it paid", async () => {
    constructEventMock.mockReturnValueOnce({
      ...checkoutEvent(),
      id: "evt_async_success_1",
      type: "checkout.session.async_payment_succeeded",
    });
    rpcMock.mockResolvedValueOnce({ data: true, error: null });

    expect((await post()).status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("apply_funding_checkout", expect.objectContaining({
      p_event_id: "evt_async_success_1",
      p_session_id: "cs_test_1",
    }));
  });

  it.each([
    ["currency mismatch", { currency: "usd" }],
    ["missing currency", { currency: null }],
    ["non-positive amount", { amount_total: 0 }],
    ["non-integer amount", { amount_total: 2500.5 }],
  ])("rejects a Checkout %s before persistence", async (_label, overrides) => {
    constructEventMock.mockReturnValueOnce(checkoutEvent(overrides));

    expect((await post()).status).toBe(500);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("does not write an unpaid completed session while asynchronous payment is pending", async () => {
    constructEventMock.mockReturnValueOnce(checkoutEvent({ payment_status: "unpaid" }));

    expect((await post()).status).toBe(200);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("treats a duplicate event as an idempotent no-op reported by the RPC", async () => {
    constructEventMock.mockReturnValueOnce(checkoutEvent());
    rpcMock.mockResolvedValueOnce({ data: false, error: null });

    expect((await post()).status).toBe(200);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a refund arriving before its payment retryable", async () => {
    constructEventMock.mockReturnValueOnce({
      id: "evt_refund_early",
      type: "charge.refunded",
      created: 1_750_000_000,
      data: { object: { payment_intent: "pi_test_1", amount: 2500, amount_refunded: 2500, currency: "eur" } },
    });
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "Funding contribution not found for refund" } });

    expect((await post()).status).toBe(500);
    expect(rpcMock).toHaveBeenCalledWith("apply_funding_refund", expect.objectContaining({
      p_event_id: "evt_refund_early",
      p_payment_intent_id: "pi_test_1",
      p_amount_refunded_cents: 2500,
      p_currency: "eur",
    }));
  });

  it.each([
    ["currency mismatch", { currency: "usd" }],
    ["over-refund", { amount_refunded: 2501 }],
    ["non-integer refund", { amount_refunded: 99.5 }],
  ])("rejects a refund %s before persistence", async (_label, overrides) => {
    constructEventMock.mockReturnValueOnce({
      id: "evt_refund_invalid",
      type: "charge.refunded",
      created: 1_750_000_000,
      data: {
        object: {
          payment_intent: "pi_test_1",
          amount: 2500,
          amount_refunded: 2500,
          currency: "eur",
          ...overrides,
        },
      },
    });

    expect((await post()).status).toBe(500);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("passes the absolute refund total to the locked, idempotent RPC", async () => {
    constructEventMock.mockReturnValueOnce({
      id: "evt_refund_1",
      type: "charge.refunded",
      created: 1_750_000_000,
      data: { object: { payment_intent: "pi_test_1", amount: 2500, amount_refunded: 2500, currency: "eur" } },
    });
    rpcMock.mockResolvedValueOnce({ data: true, error: null });

    expect((await post()).status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("apply_funding_refund", expect.objectContaining({
      p_event_id: "evt_refund_1",
      p_payment_intent_id: "pi_test_1",
      p_amount_refunded_cents: 2500,
      p_currency: "eur",
    }));
  });
});
