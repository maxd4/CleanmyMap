import { createRateLimitedHandler } from "@/lib/rate-limit/api-wrapper";
import { fundingDisabledResponse } from "@/lib/funding/disabled-response";

export const runtime = "nodejs";

export const POST = createRateLimitedHandler({ POST: async () => fundingDisabledResponse() }, { customLimit: 12, customWindow: 60 });
