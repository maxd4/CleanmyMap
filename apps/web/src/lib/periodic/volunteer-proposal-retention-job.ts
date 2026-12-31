import { createBoundedRetentionJob } from "./bounded-retention-rpc";

export const runVolunteerProposalRetentionJob = createBoundedRetentionJob("purge_expired_spogomi_volunteer_help_proposals");
