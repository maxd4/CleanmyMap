import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { readUint32Le, verifyMediaStorageObject } from "./media-storage-verification";

let jpeg: Uint8Array;
let png: Uint8Array;
let webp: Uint8Array;

beforeAll(async () => {
  jpeg = await sharp({ create: { width: 3, height: 2, channels: 3, background: "red" } }).jpeg().toBuffer();
  png = await sharp({ create: { width: 3, height: 2, channels: 3, background: "blue" } }).png().toBuffer();
  webp = await sharp({ create: { width: 3, height: 2, channels: 3, background: "green" } }).webp().toBuffer();
});

function makeSupabase(
  bytes: Uint8Array,
  versions: string[] = ["version-1", "version-1"],
  contentType = "image/jpeg",
) {
  let infoCalls = 0;
  const info = vi.fn(async () => ({
    data: {
      version: versions[Math.min(infoCalls++, versions.length - 1)],
      size: bytes.byteLength,
      contentType,
      metadata: { size: bytes.byteLength, mimetype: contentType },
    },
    error: null,
  }));
  const download = vi.fn(async () => ({ data: new Blob([Uint8Array.from(bytes).buffer]), error: null }));
  const from = vi.fn(() => ({ info, download }));
  return { client: { storage: { from } }, info, download, from };
}

describe("verifyMediaStorageObject", () => {
  it("checks Storage metadata and decodes the versioned raster object", async () => {
    const supabase = makeSupabase(jpeg);

    const result = await verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath: "action/media.jpg",
      sizeBytes: jpeg.byteLength,
      mimeType: "image/jpeg",
      width: 3,
      height: 2,
    });

    expect(result).toBe("valid");
    expect(supabase.download).toHaveBeenCalledWith("action/media.jpg", { versionId: "version-1" });
    expect(supabase.info).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["PNG", "image/png", "action/media.png", () => png],
    ["WebP", "image/webp", "action/media.webp", () => webp],
  ])("accepts a decoded %s object when signature, MIME and extension agree", async (_label, mimeType, storagePath, getBytes) => {
    const bytes = getBytes();
    const supabase = makeSupabase(bytes, ["version-1", "version-1"], mimeType);

    await expect(verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath,
      sizeBytes: bytes.byteLength,
      mimeType,
      width: 3,
      height: 2,
    })).resolves.toBe("valid");
  });

  it("rejects bytes whose signature and decoded format disagree with the declared MIME", async () => {
    const supabase = makeSupabase(png);

    const result = await verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath: "action/media.jpg",
      sizeBytes: png.byteLength,
      mimeType: "image/jpeg",
    });

    expect(result).toBe("invalid");
    expect(supabase.download).toHaveBeenCalledOnce();
  });

  it("rejects a deceptive Storage extension and unsupported active SVG before download", async () => {
    const supabase = makeSupabase(jpeg);

    await expect(verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath: "action/media.png",
      sizeBytes: jpeg.byteLength,
      mimeType: "image/jpeg",
    })).resolves.toBe("invalid");
    await expect(verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath: "action/media.svg",
      sizeBytes: jpeg.byteLength,
      mimeType: "image/svg+xml",
    })).resolves.toBe("invalid");

    expect(supabase.download).not.toHaveBeenCalled();
  });

  it("rejects a corrupt object even when it has a JPEG envelope and matching declared metadata", async () => {
    const corruptJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0xff, 0xd9]);
    const supabase = makeSupabase(corruptJpeg);

    const result = await verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath: "action/media.jpg",
      sizeBytes: corruptJpeg.byteLength,
      mimeType: "image/jpeg",
    });

    expect(result).toBe("invalid");
  });

  it("reads WebP RIFF lengths as unsigned and rejects a high-bit invalid size", async () => {
    const highBitLength = Uint8Array.of(0x00, 0x00, 0x00, 0x80);
    expect(readUint32Le(highBitLength, 0)).toBe(0x80000000);

    const malformedWebp = Uint8Array.from(webp);
    malformedWebp[7] = 0x80;
    const supabase = makeSupabase(malformedWebp, ["version-1", "version-1"], "image/webp");

    await expect(verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath: "action/media.webp",
      sizeBytes: malformedWebp.byteLength,
      mimeType: "image/webp",
    })).resolves.toBe("invalid");
  });

  it("rejects an object replaced while its bytes are being validated", async () => {
    const supabase = makeSupabase(jpeg, ["version-before", "version-after"]);

    const result = await verifyMediaStorageObject(supabase.client as never, {
      bucket: "action-photos",
      storagePath: "action/media.jpg",
      sizeBytes: jpeg.byteLength,
      mimeType: "image/jpeg",
    });

    expect(result).toBe("invalid");
    expect(supabase.download).toHaveBeenCalledWith("action/media.jpg", { versionId: "version-before" });
  });
});
