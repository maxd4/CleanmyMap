import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdminAccessMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/authz", () => ({ requireAdminAccess: requireAdminAccessMock }));

import {
  cleanupBugReportScreenshotAttempt,
  createBugReportScreenshotUploadIntent,
  deleteBugReportScreenshot,
  finalizeBugReportScreenshot,
} from "./bug-report-screenshot";
import { BUG_REPORT_SCREENSHOT_BUCKET } from "./bug-report-screenshot-contract";
import { feedbackId, attemptA, attemptB, attemptPath, screenshotRow, makeSupabase } from "./bug-report-screenshot.test-fixtures";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("bug report screenshot concurrency contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminAccessMock.mockResolvedValue({ ok: false, status: 403, error: "Forbidden" });
  });

  it("does not let cleanup remove A after finalization has won its transition", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const failedUpdateEntered = deferred<void>();
    const releaseFailedUpdate = deferred<void>();
    let failedUpdateObserved = false;
    const supabase = makeSupabase({
      row: screenshotRow({ screenshot_size_bytes: png.byteLength }),
      info: { size: png.byteLength },
      download: new Blob([png]),
      beforeUpdate: async ({ payload }) => {
        if (payload.screenshot_upload_state === "failed" && !failedUpdateObserved) {
          failedUpdateObserved = true;
          failedUpdateEntered.resolve();
          await releaseFailedUpdate.promise;
        }
      },
    });
    const cleanup = cleanupBugReportScreenshotAttempt(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA });
    await failedUpdateEntered.promise;
    await expect(finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).resolves.toMatchObject({ screenshot: { uploadState: "ready" } });
    releaseFailedUpdate.resolve();
    await expect(cleanup).rejects.toMatchObject({ code: "not_found" });
    expect(supabase.storageApi.remove).not.toHaveBeenCalled();
    expect(supabase.state.row.screenshot_upload_state).toBe("ready");
  });

  it("does not let finalization reach ready after cleanup has won its transition", async () => {
    const failedUpdateEntered = deferred<void>();
    const releaseFailedUpdate = deferred<void>();
    let failedUpdateObserved = false;
    const supabase = makeSupabase({
      row: screenshotRow(),
      afterUpdate: async ({ payload }) => {
        if (payload.screenshot_upload_state === "failed" && !failedUpdateObserved) {
          failedUpdateObserved = true;
          failedUpdateEntered.resolve();
          await releaseFailedUpdate.promise;
        }
      },
    });
    const cleanup = cleanupBugReportScreenshotAttempt(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA });
    await failedUpdateEntered.promise;
    await expect(finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).rejects.toMatchObject({ code: "not_found" });
    releaseFailedUpdate.resolve();
    await cleanup;
    expect(supabase.state.row.screenshot_upload_state).toBeNull();
    expect(supabase.storageApi.remove).toHaveBeenCalledWith([attemptPath(attemptA)]);
  });

  it("keeps a ready capture when one of two finalizations fails validation", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const failedUpdateEntered = deferred<void>();
    const releaseFailedUpdate = deferred<void>();
    const readyUpdateEntered = deferred<void>();
    let failedUpdateObserved = false;
    let readyUpdateObserved = false;
    const supabase = makeSupabase({
      row: screenshotRow({ screenshot_size_bytes: png.byteLength }),
      info: { size: png.byteLength },
      download: new Blob([png]),
      beforeUpdate: async ({ payload }) => {
        if (payload.screenshot_upload_state === "failed" && !failedUpdateObserved) {
          failedUpdateObserved = true;
          failedUpdateEntered.resolve();
          await releaseFailedUpdate.promise;
        }
      },
      afterUpdate: ({ payload }) => {
        if (payload.screenshot_upload_state === "ready" && !readyUpdateObserved) {
          readyUpdateObserved = true;
          readyUpdateEntered.resolve();
        }
      },
    });
    supabase.storageApi.download.mockImplementationOnce(async () => ({ data: new Blob(["invalid"]), error: null })).mockImplementationOnce(async () => ({ data: new Blob([png]), error: null }));
    const finalizations = [
      finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA }),
      finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA }),
    ];
    await failedUpdateEntered.promise;
    await readyUpdateEntered.promise;
    releaseFailedUpdate.resolve();
    const results = await Promise.allSettled(finalizations);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({ status: "rejected", reason: { code: "storage_invalid" } });
    expect(supabase.state.row.screenshot_upload_state).toBe("ready");
    expect(supabase.storageApi.remove).not.toHaveBeenCalled();
  });

  it("does not let a stale finalization replace a newer ready attempt", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const oldPath = attemptPath(attemptA);
    const newPath = attemptPath(attemptB);
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: oldPath, screenshot_original_name: "old.png", screenshot_size_bytes: png.byteLength }), info: { size: png.byteLength }, download: new Blob([png]) });
    supabase.storageApi.info.mockImplementationOnce(async () => {
      Object.assign(supabase.state.row, { screenshot_storage_path: newPath, screenshot_original_name: "new.png", screenshot_upload_state: "ready" });
      return { data: { size: png.byteLength }, error: null };
    });
    await expect(finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).rejects.toMatchObject({ code: "storage_error" });
    expect(supabase.state.row).toMatchObject({ screenshot_storage_path: newPath, screenshot_upload_state: "ready", screenshot_original_name: "new.png", screenshot_size_bytes: png.byteLength });
    expect(supabase.storageApi.remove).toHaveBeenCalledWith([oldPath]);
  });

  it("ignores a late finalization for A while B is pending", async () => {
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: attemptPath(attemptB), screenshot_original_name: "b.png", screenshot_size_bytes: 12 }) });
    await expect(finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).rejects.toMatchObject({ code: "not_found" });
    expect(supabase.state.row).toMatchObject({ screenshot_storage_path: attemptPath(attemptB), screenshot_upload_state: "pending", screenshot_size_bytes: 12 });
    expect(supabase.storageApi.info).not.toHaveBeenCalled();
    expect(supabase.storageApi.download).not.toHaveBeenCalled();
    expect(supabase.storageApi.remove).not.toHaveBeenCalled();
  });

  it("ignores a late finalization for A after B is ready", async () => {
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: attemptPath(attemptB), screenshot_original_name: "b.png", screenshot_size_bytes: 12, screenshot_upload_state: "ready" }) });
    await expect(finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).rejects.toMatchObject({ code: "not_found" });
    expect(supabase.state.row).toMatchObject({ screenshot_storage_path: attemptPath(attemptB), screenshot_upload_state: "ready", screenshot_original_name: "b.png", screenshot_size_bytes: 12 });
    expect(supabase.storageApi.info).not.toHaveBeenCalled();
    expect(supabase.storageApi.remove).not.toHaveBeenCalled();
  });

  it("cleans a failed attempt only when its path is still current", async () => {
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: attemptPath(attemptA), screenshot_original_name: "a.png", screenshot_size_bytes: 12, screenshot_upload_state: "failed" }) });
    await expect(cleanupBugReportScreenshotAttempt(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).resolves.toBeUndefined();
    expect(supabase.storageApi.remove).toHaveBeenCalledWith([attemptPath(attemptA)]);
    expect(supabase.state.row).toMatchObject({ screenshot_storage_path: null, screenshot_upload_state: null });
  });

  it("does not let late cleanup for A touch pending or ready B", async () => {
    for (const state of ["pending", "ready"] as const) {
      const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: attemptPath(attemptB), screenshot_original_name: "b.png", screenshot_size_bytes: 12, screenshot_upload_state: state }) });
      await expect(cleanupBugReportScreenshotAttempt(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).rejects.toMatchObject({ code: "not_found" });
      expect(supabase.state.row).toMatchObject({ screenshot_storage_path: attemptPath(attemptB), screenshot_upload_state: state, screenshot_original_name: "b.png", screenshot_size_bytes: 12 });
      expect(supabase.storageApi.remove).not.toHaveBeenCalled();
    }
  });

  it("does not let cleanup of A clear a later B after A became failed", async () => {
    const oldPath = attemptPath(attemptA);
    const failedUpdateEntered = deferred<void>();
    const releaseFailedUpdate = deferred<void>();
    let failedUpdateObserved = false;
    const supabase = makeSupabase({
      row: screenshotRow({ screenshot_storage_path: oldPath, screenshot_original_name: "a.png", screenshot_size_bytes: 8 }),
      afterUpdate: async ({ payload }) => {
        if (payload.screenshot_upload_state === "failed" && !failedUpdateObserved) {
          failedUpdateObserved = true;
          failedUpdateEntered.resolve();
          await releaseFailedUpdate.promise;
        }
      },
    });
    const cleanup = cleanupBugReportScreenshotAttempt(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA });
    await failedUpdateEntered.promise;
    const intent = await createBugReportScreenshotUploadIntent(supabase as never, { userId: "owner-1", feedbackId, originalName: "b.png", mimeType: "image/png", sizeBytes: 12 });
    const newPath = (intent as { path: string }).path;
    Object.assign(supabase.state.row, { screenshot_original_name: "b.png", screenshot_size_bytes: 12, screenshot_upload_state: "ready", screenshot_storage_path: newPath });
    supabase.storedPaths.add(newPath);
    releaseFailedUpdate.resolve();
    await cleanup;
    expect(supabase.state.row).toMatchObject({ screenshot_storage_path: newPath, screenshot_upload_state: "ready", screenshot_original_name: "b.png", screenshot_size_bytes: 12 });
    expect(supabase.storedPaths.has(newPath)).toBe(true);
    expect(supabase.storageApi.remove).not.toHaveBeenCalledWith([newPath]);
  });

  it("keeps a failed state explicit when Storage cleanup fails", async () => {
    const path = attemptPath(attemptA);
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: path }) });
    supabase.storageApi.remove.mockImplementation(async () => ({ data: null, error: new Error("storage unavailable") }));
    await expect(cleanupBugReportScreenshotAttempt(supabase as never, { userId: "owner-1", feedbackId, attemptId: attemptA })).rejects.toMatchObject({ code: "storage_error" });
    expect(supabase.state.row).toMatchObject({ screenshot_storage_path: path, screenshot_upload_state: "failed" });
  });

  it("rejects absent or malformed attempt identifiers before Storage access", async () => {
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: attemptPath(attemptB) }) });
    await expect(finalizeBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId, attemptId: "not-an-attempt" })).rejects.toMatchObject({ code: "validation" });
    await expect(cleanupBugReportScreenshotAttempt(supabase as never, { userId: "owner-1", feedbackId, attemptId: undefined as never })).rejects.toMatchObject({ code: "validation" });
    expect(supabase.storageApi.info).not.toHaveBeenCalled();
    expect(supabase.storageApi.remove).not.toHaveBeenCalled();
  });

  it("removes the Storage object before clearing the attachment reference", async () => {
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: attemptPath(attemptA), screenshot_upload_state: "ready" }) });
    await deleteBugReportScreenshot(supabase as never, { userId: "owner-1", feedbackId });
    expect(supabase.state.row.screenshot_storage_path).toBeNull();
    expect(supabase.storage.from).toHaveBeenCalledWith(BUG_REPORT_SCREENSHOT_BUCKET);
    expect(supabase.storageApi.list).toHaveBeenCalled();
  });

  it("cleans orphaned attempt objects when the feedback is deleted", async () => {
    const orphanPath = attemptPath(attemptB);
    const supabase = makeSupabase({ row: screenshotRow({ screenshot_storage_path: orphanPath, screenshot_upload_state: "failed" }) });
    await expect((await import("./bug-report-screenshot")).removeBugReportScreenshotForDeletedReport(supabase as never, feedbackId)).resolves.toBeUndefined();
    expect(supabase.storageApi.remove).toHaveBeenCalledWith([orphanPath]);
  });
});
