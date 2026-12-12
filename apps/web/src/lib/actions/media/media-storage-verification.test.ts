import { describe, expect, it } from "vitest";
import { isMissingMediaStorageObjectError } from "./media-storage-verification";

describe("missing media storage objects", () => {
  it("recognizes the Storage SDK NoSuchKey code", () => {
    expect(isMissingMediaStorageObjectError({ status: 400, statusCode: "404", code: "NoSuchKey" })).toBe(true);
  });

  it("keeps unrelated Storage failures distinct from missing objects", () => {
    expect(isMissingMediaStorageObjectError({ status: 500, statusCode: "500", code: "InternalError" })).toBe(false);
  });
});
