import { createBoundedRetentionJob } from "./bounded-retention-rpc";

export const runNewsletterSubscriptionRetentionJob = createBoundedRetentionJob(
  "purge_expired_newsletter_subscriptions",
);
