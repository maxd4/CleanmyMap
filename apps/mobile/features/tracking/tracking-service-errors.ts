export const CLERK_SESSION_REQUIRED_ERROR = "Connexion Clerk requise pour accéder à cette mission.";

export function staleNativeTrackingError(): string {
  return `${CLERK_SESSION_REQUIRED_ERROR} Le suivi GPS appartient à une autre session.`;
}
