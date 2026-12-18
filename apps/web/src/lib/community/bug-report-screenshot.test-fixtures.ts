import { vi } from "vitest";
import { BUG_REPORT_SCREENSHOT_BUCKET } from "./bug-report-screenshot-contract";

export const feedbackId = "11111111-1111-4111-8111-111111111111";
export const attemptA = "22222222-2222-4222-8222-222222222222";
export const attemptB = "33333333-3333-4333-8333-333333333333";

export function attemptPath(attemptId: string): string {
  return `feedback/${feedbackId}/screenshot/${attemptId}`;
}

export function screenshotRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    screenshot_storage_bucket: BUG_REPORT_SCREENSHOT_BUCKET,
    screenshot_storage_path: attemptPath(attemptA),
    screenshot_original_name: "capture.png",
    screenshot_mime_type: "image/png",
    screenshot_size_bytes: 8,
    screenshot_upload_state: "pending",
    ...overrides,
  };
}

export type ScreenshotUpdate = {
  payload: Record<string, unknown>;
  filters: readonly { type: "eq" | "is"; column: string; value: unknown }[];
};

export function makeSupabase(overrides: {
  row?: Record<string, unknown>;
  info?: Record<string, unknown> | null;
  download?: Blob | null;
  signedUrl?: string;
  beforeUpdate?: (update: ScreenshotUpdate) => Promise<void> | void;
  afterUpdate?: (update: ScreenshotUpdate) => Promise<void> | void;
} = {}) {
  const state = {
    row: {
      id: feedbackId,
      submitted_by_user_id: "owner-1",
      report_type: "bug",
      screenshot_storage_bucket: null,
      screenshot_storage_path: null,
      screenshot_original_name: null,
      screenshot_mime_type: null,
      screenshot_size_bytes: null,
      screenshot_width: null,
      screenshot_height: null,
      screenshot_upload_state: null,
      ...overrides.row,
    } as Record<string, unknown>,
  };
  const storedPaths = new Set<string>();
  if (typeof state.row.screenshot_storage_path === "string") {
    storedPaths.add(state.row.screenshot_storage_path);
  }
  const storageApi = {
    createSignedUploadUrl: vi.fn(async () => ({ data: { token: "upload-token" }, error: null })),
    info: vi.fn(async () => ({ data: overrides.info ?? { size: Number(state.row.screenshot_size_bytes ?? 0) }, error: null })),
    download: vi.fn(async () => ({ data: overrides.download ?? new Blob(), error: null })),
    createSignedUrl: vi.fn(async () => ({ data: { signedUrl: overrides.signedUrl ?? "https://signed.test/screenshot" }, error: null })),
    list: vi.fn(async (prefix: string) => ({
      data: Array.from(storedPaths)
        .filter((path) => path.startsWith(`${prefix}/`))
        .map((path) => ({ name: path.slice(prefix.length + 1) })),
      error: null,
    })),
    remove: vi.fn(async (paths: string[]): Promise<{ data: unknown[] | null; error: Error | null }> => {
      for (const path of paths) storedPaths.delete(path);
      return { data: [], error: null };
    }),
  };
  const storageFrom = vi.fn(() => storageApi);
  function createQuery() {
    const filters: Array<{ type: "eq" | "is"; column: string; value: unknown }> = [];
    let updatePayload: Record<string, unknown> | null = null;
    const matches = () => filters.every((filter) =>
      filter.type === "is"
        ? state.row[filter.column] === filter.value
        : state.row[filter.column] === filter.value,
    );
    const executeUpdate = async () => {
      if (updatePayload) {
        const update = { payload: updatePayload, filters: [...filters] };
        await overrides.beforeUpdate?.(update);
        const matched = matches();
        if (matched) Object.assign(state.row, updatePayload);
        await overrides.afterUpdate?.(update);
        return { data: matched ? { ...state.row } : null, error: null };
      }
      const matched = matches();
      return { data: matched ? { ...state.row } : null, error: null };
    };
    const query = {} as Record<string, ReturnType<typeof vi.fn>> & {
      then?: (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise<unknown>;
    };
    query.select = vi.fn(() => query);
    query.eq = vi.fn((column: string, value: unknown) => {
      filters.push({ type: "eq", column, value });
      return query;
    });
    query.is = vi.fn((column: string, value: unknown) => {
      filters.push({ type: "is", column, value });
      return query;
    });
    query.update = vi.fn((payload: Record<string, unknown>) => {
      updatePayload = payload;
      return query;
    });
    query.maybeSingle = vi.fn(async () => {
      if (updatePayload) return executeUpdate();
      return { data: matches() ? { ...state.row } : null, error: null };
    });
    query.single = vi.fn(async () => {
      if (updatePayload) return executeUpdate();
      return { data: matches() ? { ...state.row } : null, error: null };
    });
    query.then = (resolve, reject) => executeUpdate().then(resolve, reject);
    return query;
  }
  return {
    state,
    storedPaths,
    from: vi.fn(() => createQuery()),
    storage: { from: storageFrom },
    storageApi,
  };
}
