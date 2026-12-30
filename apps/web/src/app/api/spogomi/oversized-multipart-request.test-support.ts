export function oversizedMultipartRequest(url: string) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=unused", "content-length": "1" },
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(6 * 1024 * 1024 + 1));
        controller.close();
      },
    }),
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}
