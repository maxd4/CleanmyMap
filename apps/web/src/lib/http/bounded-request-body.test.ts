import { describe, expect, it } from "vitest";
import {
  readBoundedRequestBody,
  readBoundedRequestFormData,
  readBoundedRequestJson,
  RequestBodyTooLargeError,
} from "./bounded-request-body";

describe("bounded request body readers", () => {
  it("rejects a declared oversized body before reading its stream", async () => {
    const request = new Request("https://cleanmymap.test/import", {
      method: "POST",
      headers: { "content-length": "12" },
      body: new ReadableStream<Uint8Array>({
        start() {},
      }),
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    await expect(readBoundedRequestBody(request, 8)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(request.body?.locked).toBe(false);
  });

  it("enforces the actual streamed byte count when the declared length is small", async () => {
    const request = new Request("https://cleanmymap.test/import", {
      method: "POST",
      headers: { "content-length": "1" },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(9));
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    await expect(readBoundedRequestBody(request, 8)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it("parses bounded JSON and multipart forms without trusting their declared length", async () => {
    const json = new Request("https://cleanmymap.test/import", { method: "POST", body: '{"rows":[1]}' });
    await expect(readBoundedRequestJson(json, 32)).resolves.toEqual({ rows: [1] });

    const formData = new FormData();
    formData.set("file", new File(["synthetic"], "sample.csv", { type: "text/csv" }));
    formData.set("divisionId", "division-1");
    const formRequest = new Request("https://cleanmymap.test/import", { method: "POST", body: formData });
    const parsed = await readBoundedRequestFormData(formRequest, 4096);
    expect(parsed.get("divisionId")).toBe("division-1");
    expect(parsed.get("file")).toMatchObject({ name: "sample.csv", size: 9 });
  });
});
