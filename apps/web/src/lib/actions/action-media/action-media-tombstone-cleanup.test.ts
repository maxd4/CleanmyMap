import { describe, expect, it, vi } from "vitest";
import { listActionMedia } from "./action-media";

function makeTableQuery(result: { data?: unknown; error?: unknown }) {
  const query = {} as {
    select: () => typeof query;
    eq: () => typeof query;
    is: () => typeof query;
    in: () => typeof query;
    or: () => typeof query;
    order: () => typeof query;
    maybeSingle: () => Promise<typeof result>;
    then: (resolve: (value: typeof result) => unknown) => Promise<unknown>;
  };
  query.select = () => query;
  query.eq = () => query;
  query.is = () => query;
  query.in = () => query;
  query.or = () => query;
  query.order = () => query;
  query.maybeSingle = async () => result;
  query.then = (resolve) => Promise.resolve(result).then(resolve);
  return query;
}

describe("action media completed tombstone lookup", () => {
  it("hides a completed tombstone when Storage .info returns a 404 not-found error", async () => {
    const storageInfo = vi.fn(async () => ({ data: null, error: { status: 404, statusCode: "404" } }));
    const createSignedUrl = vi.fn();
    const removedRow = {
      id: "media-1",
      action_id: "action-1",
      uploader_clerk_id: "user-1",
      storage_bucket: "action-media",
      storage_path: "action-1/route/media-1.jpg",
      mime_type: "image/jpeg",
      size_bytes: 1024,
      purpose: "route_reference",
      upload_state: "failed",
      failure_reason: "user_removed",
      cleanup_state: null,
      cleanup_attempts: 0,
      created_at: "2026-06-01T10:00:00.000Z",
    };

    const tables: Record<string, ReturnType<typeof makeTableQuery>> = {
      actions: makeTableQuery({
        data: { id: "action-1", created_by_clerk_id: "user-1", action_phase: "pre_action", status: "approved", access_mode: "public" },
        error: null,
      }),
      action_organizers: makeTableQuery({ data: [{ organizer_clerk_id: "user-1" }], error: null }),
      action_form_editors: makeTableQuery({ data: [{ clerk_user_id: "user-1" }], error: null }),
      action_media: makeTableQuery({ data: [removedRow], error: null }),
    };

    const supabase = {
      from: (table: string) => tables[table],
      storage: { from: () => ({ info: storageInfo, createSignedUrl }) },
    };

    const items = await listActionMedia(supabase as never, {
      actionId: "action-1",
      userId: "user-1",
      identity: { userId: "user-1", activeRole: "admin" } as never,
      purpose: "route_reference",
    });

    expect(items).toEqual([]);
    expect(storageInfo).toHaveBeenCalledWith(removedRow.storage_path);
    expect(createSignedUrl).not.toHaveBeenCalled();
  });
});
