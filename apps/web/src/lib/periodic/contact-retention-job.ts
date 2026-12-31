import { createBoundedRetentionJob } from "./bounded-retention-rpc";

export const runContactRetentionJob = createBoundedRetentionJob("purge_expired_contact_requests");
