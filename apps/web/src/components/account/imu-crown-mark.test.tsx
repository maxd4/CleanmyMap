import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImuCrownMark } from "./imu-crown-mark";

describe("ImuCrownMark", () => {
  it("renders an accessible decorative crown and IMU label without an identifier", () => {
    const markup = renderToStaticMarkup(<ImuCrownMark />);

    expect(markup).toContain('role="img" aria-label="Repère IMU"');
    expect(markup).toContain(">IMU</span>");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain("CLERK_IMU_OWNER_USER_ID");
    expect(markup).not.toContain("owner");
  });
});
