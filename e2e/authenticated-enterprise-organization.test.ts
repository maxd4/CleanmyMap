import { test } from "@playwright/test";
import { exerciseEnterpriseOrganization } from "./enterprise-organization-scenario";

test.use({ actionTimeout: 20_000 });
test("two Clerk Development accounts share only their authorized organization workspace", async ({ page, browser }) => {
  await exerciseEnterpriseOrganization({ page, browser }, false);
});
