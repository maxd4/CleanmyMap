import { readFile } from "node:fs/promises";
import { isOwnedTemporaryUser, parseManagedUserMetadata } from "./clerk-lifecycle.mjs";

export async function deleteManagedTemporaryUserIfOwned({
  client,
  markerPath,
  expectedRunId,
  expectedCampaignId,
  expectedUserId,
}) {
  if (!client || !markerPath || !expectedRunId || !expectedCampaignId || !expectedUserId) return false;
  const metadata = parseManagedUserMetadata(await readFile(markerPath, "utf8").catch(() => ""));
  if (!metadata || metadata.runId !== expectedRunId || metadata.campaignId !== expectedCampaignId || metadata.userId !== expectedUserId) return false;
  const user = await client.users.getUser(metadata.userId).catch(() => null);
  if (!isOwnedTemporaryUser(metadata, user, { expectedRunId, expectedCampaignId })) return false;
  await client.users.deleteUser(metadata.userId);
  return true;
}
