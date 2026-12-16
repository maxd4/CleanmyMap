export const PRIVATE_NO_STORE_HEADER = "private, no-store";

export function withPrivateNoStore<T extends Response>(response: T): T {
  response.headers.set("Cache-Control", PRIVATE_NO_STORE_HEADER);
  return response;
}
