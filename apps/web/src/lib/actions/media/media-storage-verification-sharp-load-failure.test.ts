import { describe, expect, it, vi } from "vitest";

vi.mock("sharp", () => {
  throw new Error("Sharp module load failed");
});

import { verifyMediaStorageObject } from "./media-storage-verification";

describe("verifyMediaStorageObject Sharp load failure", () => {
  it("returns an error before downloading an object when Sharp cannot load", async () => {
    const download = vi.fn(async () => ({ data: null, error: null }));
    const info = vi.fn(async () => ({
      data: { version: "version-1", metadata: { size: 4, mimetype: "image/jpeg" } },
      error: null,
    }));
    const supabase = { storage: { from: vi.fn(() => ({ info, download })) } };

    await expect(verifyMediaStorageObject(supabase as never, {
      bucket: "action-photos",
      storagePath: "action/media.jpg",
      sizeBytes: 4,
      mimeType: "image/jpeg",
    })).resolves.toBe("error");

    expect(download).not.toHaveBeenCalled();
  });
});
