import { createRateLimitedHandler } from "@/lib/rate-limit/api-wrapper";
import { fundingDisabledResponse } from "@/lib/funding/disabled-response";

export const runtime = "nodejs";

export const GET = createRateLimitedHandler({ GET: async () => fundingDisabledResponse() });
