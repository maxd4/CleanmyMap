import "server-only";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { requireMobileAuthenticatedAccess } from "@/lib/auth/mobile-bearer";

export function requireCollectionDistributionAccess(request: Request) {
  return request.headers.has("authorization")
    ? requireMobileAuthenticatedAccess(request)
    : requireAuthenticatedAccess();
}