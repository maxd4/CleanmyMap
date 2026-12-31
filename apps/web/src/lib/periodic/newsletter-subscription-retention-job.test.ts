import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

import { runNewsletterSubscriptionRetentionJob } from "./newsletter-subscription-retention-job";
import { stubMissingRetentionRpc } from "./retention-job-test-support";

describe("newsletter subscription retention job", () => {
  beforeEach(() => vi.clearAllMocks());

  it("defers when no reviewed purge RPC is deployed", async () => {
    const rpc = stubMissingRetentionRpc(getSupabaseServerClientMock, "purge_expired_newsletter_subscriptions");

    await expect(runNewsletterSubscriptionRetentionJob()).resolves.toMatchObject({
      status: "deferred",
      reason: "dependency_unavailable",
      purgedCount: 0,
    });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc.mock.calls[0]?.[1]).toMatchObject({ p_dry_run: true, p_expected_ids: null });
  });

});
