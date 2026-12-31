import { auth } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import {
  getDevAuthBypassUserId,
  isDevAuthBypassEnabled,
} from "./dev-auth";

export type SafeAuthSession = {
  userId: string | null;
  clerkReachable: boolean;
  state: "authenticated" | "anonymous" | "unavailable";
};

export async function getSafeAuthSession(): Promise<SafeAuthSession> {
  const { host, forwardedHost } = await getRequestHost();
  if (isDevAuthBypassEnabled(host, forwardedHost)) {
    return {
      userId: getDevAuthBypassUserId(),
      clerkReachable: true,
      state: "authenticated",
    };
  }

  try {
    const session = await auth();
    const userId = session.userId ?? null;
    return {
      userId,
      clerkReachable: true,
      state: userId ? "authenticated" : "anonymous",
    };
  } catch (error) {
    const isExpectedDynamicUsage =
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      (error as { digest?: string }).digest === "DYNAMIC_SERVER_USAGE";
    const isMissingClerkMiddlewareContext =
      error instanceof Error &&
      error.message.includes("can't detect usage of clerkMiddleware");

    // Next.js can throw this during static generation when auth() is not allowed.
    // Public-first routes may deliberately skip Clerk middleware for a request
    // with no session signal. That is an anonymous, non-authorizing fallback,
    // not an authentication bypass.
    if (!isExpectedDynamicUsage && !isMissingClerkMiddlewareContext) {
      console.error("Safe auth session fallback triggered", error);
    }

    return {
      userId: null,
      clerkReachable: false,
      state: "unavailable",
    };
  }
}

async function getRequestHost(): Promise<{ host: string | null; forwardedHost: string | null }> {
  try {
    const requestHeaders = await headers();
    return { host: requestHeaders.get("host"), forwardedHost: requestHeaders.get("x-forwarded-host") };
  } catch {
    return { host: null, forwardedHost: null };
  }
}
