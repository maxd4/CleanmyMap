import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ActionUpdateConflictError,
  persistActionUpdate,
} from "./action-update-persistence";

function createSupabaseUpdateMock(result: {
  data: { id: string; updated_at?: string | null } | null;
  error: unknown;
}) {
  const query = {
    update: vi.fn(),
    eq: vi.fn(),
    select: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  query.update.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.select.mockReturnValue(query);
  const supabase = { from: vi.fn(() => query) } as unknown as SupabaseClient;
  return { supabase, query };
}

describe("persistActionUpdate optimistic concurrency", () => {
  it("skips an empty update without querying Supabase", async () => {
    const { supabase } = createSupabaseUpdateMock({ data: null, error: null });

    await expect(persistActionUpdate({
      supabase,
      actionId: "action-1",
      expectedRevision: "revision-1",
      updateData: {},
    })).resolves.toEqual({ succeeded: false, revision: null });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("requires the expected revision before sending a write", async () => {
    const { supabase } = createSupabaseUpdateMock({ data: null, error: null });

    await expect(persistActionUpdate({
      supabase,
      actionId: "action-1",
      expectedRevision: null,
      updateData: { notes: "mise à jour" },
    })).rejects.toBeInstanceOf(ActionUpdateConflictError);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("uses a compare-and-swap predicate and returns the new revision", async () => {
    const { supabase, query } = createSupabaseUpdateMock({
      data: { id: "action-1", updated_at: "revision-2" },
      error: null,
    });

    await expect(persistActionUpdate({
      supabase,
      actionId: "action-1",
      expectedRevision: "revision-1",
      updateData: { notes: "mise à jour" },
    })).resolves.toEqual({ succeeded: true, revision: "revision-2" });
    expect(supabase.from).toHaveBeenCalledWith("actions");
    expect(query.update).toHaveBeenCalledWith({ notes: "mise à jour" });
    expect(query.eq).toHaveBeenNthCalledWith(1, "id", "action-1");
    expect(query.eq).toHaveBeenNthCalledWith(2, "updated_at", "revision-1");
  });

  it("turns a stale compare-and-swap into a conflict", async () => {
    const { supabase } = createSupabaseUpdateMock({ data: null, error: null });

    await expect(persistActionUpdate({
      supabase,
      actionId: "action-1",
      expectedRevision: "revision-1",
      updateData: { notes: "mise à jour" },
    })).rejects.toBeInstanceOf(ActionUpdateConflictError);
  });

  it("does not expose the database error while reporting a failed write", async () => {
    const { supabase } = createSupabaseUpdateMock({ data: null, error: new Error("private database detail") });

    await expect(persistActionUpdate({
      supabase,
      actionId: "action-1",
      expectedRevision: "revision-1",
      updateData: { notes: "mise à jour" },
    })).rejects.toThrow("Action update failed");
  });
});
