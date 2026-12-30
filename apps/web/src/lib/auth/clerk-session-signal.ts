export function hasClerkSessionSignal(headers: Headers): boolean {
  if (headers.has("authorization")) return true;
  return /(?:^|;\s*)(?:__session|__client|__clerk_db_jwt(?:_[^=;]+)?|__clerk_handshake)=/.test(
    headers.get("cookie") ?? "",
  );
}
