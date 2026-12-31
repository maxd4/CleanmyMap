import "server-only";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";

type AccountErasureActor = {
  userId: string;
  sessionId: string;
  source: "web" | "mobile";
  recentlyReverified: boolean;
};

type AccountErasureActorResult =
  | { ok: true; actor: AccountErasureActor }
  | { ok: false; response: Response };

export async function resolveAccountErasureActor(request: Request): Promise<AccountErasureActorResult> {
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  if (/^Bearer\s+\S+$/iu.test(authorization)) {
    try {
      const state = await (await clerkClient()).authenticateRequest(request, { acceptsToken: "session_token" });
      if (!state.isAuthenticated) return { ok: false, response: unauthorizedJsonResponse() };
      const identity = state.toAuth();
      if (!identity.userId || !identity.sessionId) return { ok: false, response: unauthorizedJsonResponse() };
      return {
        ok: true,
        actor: {
          userId: identity.userId,
          sessionId: identity.sessionId,
          source: "mobile",
          recentlyReverified: identity.has({ reverification: "strict" }),
        },
      };
    } catch {
      return { ok: false, response: unauthorizedJsonResponse() };
    }
  }

  const identity = await auth();
  if (!identity.userId || !identity.sessionId) return { ok: false, response: unauthorizedJsonResponse() };
  return {
    ok: true,
    actor: {
      userId: identity.userId,
      sessionId: identity.sessionId,
      source: "web",
      recentlyReverified: identity.has({ reverification: "strict" }),
    },
  };
}
