import { test } from "@playwright/test";
import { exerciseEnterpriseOrganization } from "./enterprise-organization-scenario";

test.use({ actionTimeout: 20_000 });
test("Clerk Development accounts verify organization collections and roster scopes", async ({ page, browser }) => {
  await exerciseEnterpriseOrganization({ page, browser }, true);
});
