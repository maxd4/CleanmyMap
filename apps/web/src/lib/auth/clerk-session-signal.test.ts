import { describe, expect, it } from "vitest";
import { hasClerkSessionSignal } from "./clerk-session-signal";

describe("hasClerkSessionSignal", () => {
  it("recognizes Clerk session cookies and authorization headers", () => {
    for (const cookie of [
      "__session=session-signal",
      "__client=client-signal",
      "__clerk_db_jwt=jwt-signal",
      "__clerk_db_jwt_abc=jwt-signal",
      "__clerk_handshake=handshake-signal",
      "other=value; __session=session-signal",
    ]) {
      expect(hasClerkSessionSignal(new Headers({ cookie }))).toBe(true);
    }
    expect(hasClerkSessionSignal(new Headers({ authorization: "Bearer token" }))).toBe(true);
  });

  it("does not treat unrelated cookies as a Clerk session signal", () => {
    expect(hasClerkSessionSignal(new Headers({ cookie: "theme=dark; locale=fr" }))).toBe(false);
    expect(hasClerkSessionSignal(new Headers())).toBe(false);
  });
});
