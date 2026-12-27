import { isIP } from "node:net";
import { isPublicIpAddress } from "@/lib/security/network-address-policy";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
]);

/**
 * Validates external sync URLs against SSRF: HTTPS only, no credentials,
 * no loopback/link-local/private IP literals or internal hostnames.
 */
export function assertSafeExternalSyncUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL externe invalide.");
  }
  if (parsed.protocol !== "https:" || (parsed.port !== "" && parsed.port !== "443")) {
    throw new Error("La synchronisation externe exige HTTPS sur le port 443.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Les informations d'identification dans l'URL sont interdites.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    throw new Error("Hôte externe non autorisé.");
  }
  const ipHost = host.replace(/^\[|\]$/g, "");
  const ipVersion = isIP(ipHost);
  if (ipVersion !== 0 && !isPublicIpAddress(ipHost)) {
    throw new Error("Adresse réseau privée interdite.");
  }
  return parsed.toString();
}
