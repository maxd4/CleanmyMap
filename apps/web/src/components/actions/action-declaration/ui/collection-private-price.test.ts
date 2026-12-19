import { describe, expect, it } from "vitest";
import { toPrivatePricePayload } from "../collection-draft";

describe("private collection price", () => {
  it("distinguishes unknown, free and paid", () => {
    expect(toPrivatePricePayload({ status: "unknown", euros: "" })).toEqual({ status: "unknown", amountCents: null });
    expect(toPrivatePricePayload({ status: "free", euros: "12" })).toEqual({ status: "free", amountCents: null });
    expect(toPrivatePricePayload({ status: "paid", euros: "12.50" })).toEqual({ status: "paid", amountCents: 1250 });
  });
  it.each(["", "0", "-1", "0.001", "Infinity", "1000000.01"])("rejects invalid paid amount %s", euros => {
    expect(toPrivatePricePayload({ status: "paid", euros })).toBeNull();
  });
});
