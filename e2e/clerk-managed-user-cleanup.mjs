import { readFile, unlink } from "node:fs/promises";
import { isOwnedTemporaryUser, parseManagedUserMetadata } from "./clerk-lifecycle.mjs";

export const CLERK_CLEANUP_STATUS = Object.freeze({
  DELETE_CONFIRMED: "DELETE_CONFIRMED",
  ALREADY_ABSENT: "ALREADY_ABSENT",
  OWNERSHIP_REFUSED: "OWNERSHIP_REFUSED",
  API_ERROR: "API_ERROR",
  CLEANUP_BLOCKED: "CLEANUP_BLOCKED",
});

function isNotFound(error) {
  return error?.status === 404 || error?.statusCode === 404;
}

export function isManagedUserCleanupConfirmed(result) {
  return result?.status === CLERK_CLEANUP_STATUS.DELETE_CONFIRMED || result?.status === CLERK_CLEANUP_STATUS.ALREADY_ABSENT;
}

export function shouldRemoveManagedUserMarker(result) {
  return isManagedUserCleanupConfirmed(result);
}

export function isCampaignCleanupConfirmed(results) {
  return isManagedUserCleanupConfirmed(results?.managedUser)
    && (!results.managedMember || isManagedUserCleanupConfirmed(results.managedMember));
}

export async function removeConfirmedManagedUserMarkers({ userMarkerPath, memberMarkerPath, results }) {
  if (shouldRemoveManagedUserMarker(results?.managedUser)) await unlink(userMarkerPath).catch((error) => { if (error?.code !== "ENOENT") throw error; });
  if (results?.managedMember && shouldRemoveManagedUserMarker(results.managedMember)) {
    await unlink(memberMarkerPath).catch((error) => { if (error?.code !== "ENOENT") throw error; });
  }
}

export async function deleteManagedTemporaryUserIfOwned({
  client,
  markerPath,
  expectedRunId,
  expectedCampaignId,
  expectedUserId,
}) {
  if (!client?.users || !markerPath) return { status: CLERK_CLEANUP_STATUS.API_ERROR };
  if (!expectedRunId || !expectedCampaignId || !expectedUserId) return { status: CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED };

  let rawMarker;
  try { rawMarker = await readFile(markerPath, "utf8"); }
  catch (error) {
    return { status: error?.code === "ENOENT" ? CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED : CLERK_CLEANUP_STATUS.CLEANUP_BLOCKED };
  }
  const metadata = parseManagedUserMetadata(rawMarker);
  if (!metadata || metadata.runId !== expectedRunId || metadata.campaignId !== expectedCampaignId || metadata.userId !== expectedUserId) {
    return { status: CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED };
  }

  let user;
  try { user = await client.users.getUser(metadata.userId); }
  catch (error) {
    return { status: isNotFound(error) ? CLERK_CLEANUP_STATUS.ALREADY_ABSENT : CLERK_CLEANUP_STATUS.API_ERROR };
  }
  if (!user) return { status: CLERK_CLEANUP_STATUS.ALREADY_ABSENT };
  if (!isOwnedTemporaryUser(metadata, user, { expectedRunId, expectedCampaignId })) {
    return { status: CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED };
  }

  try {
    await client.users.deleteUser(metadata.userId);
    return { status: CLERK_CLEANUP_STATUS.DELETE_CONFIRMED };
  } catch (error) {
    return { status: isNotFound(error) ? CLERK_CLEANUP_STATUS.ALREADY_ABSENT : CLERK_CLEANUP_STATUS.API_ERROR };
  }
}

export async function deleteManagedTemporaryCampaignUsers({
  client,
  userMarkerPath,
  memberMarkerPath,
  expectedRunId,
  expectedCampaignId,
  expectedUserId,
}) {
  const managedUser = await deleteManagedTemporaryUserIfOwned({
    client,
    markerPath: userMarkerPath,
    expectedRunId,
    expectedCampaignId,
    expectedUserId,
  });
  let managedMember = null;
  try {
    const memberRaw = await readFile(memberMarkerPath, "utf8");
    const memberMetadata = parseManagedUserMetadata(memberRaw);
    if (!memberMetadata || memberMetadata.campaignId !== expectedCampaignId) {
      managedMember = { status: CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED };
    } else {
      managedMember = await deleteManagedTemporaryUserIfOwned({
        client,
        markerPath: memberMarkerPath,
        expectedRunId: memberMetadata.runId,
        expectedCampaignId,
        expectedUserId: memberMetadata.userId,
      });
    }
  } catch (error) {
    if (error?.code !== "ENOENT") managedMember = { status: CLERK_CLEANUP_STATUS.CLEANUP_BLOCKED };
  }
  return { managedUser, managedMember };
}
