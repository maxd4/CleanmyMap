import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createClerkClient } from "@clerk/backend";

const PAGE_SIZE = 100;
const ROLE_ORDER = ["benevole", "coordinateur", "scientifique", "entreprise", "elu", "admin", "max"];
const CANONICAL_ROLES = new Set(ROLE_ORDER);
const OPEN_ROLES = new Set(["benevole", "coordinateur", "scientifique", "entreprise"]);
const PRIVATE_ROLE_KEYS = ["role", "profile", "activeRole"];

function canonicalRole(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return CANONICAL_ROLES.has(normalized) ? normalized : null;
}

function canKeepActiveRole(activeRole, grantedRole) {
  if (!activeRole) return false;
  if (grantedRole === "max") return true;
  if (grantedRole === "admin") return OPEN_ROLES.has(activeRole) || activeRole === "admin";
  if (grantedRole === "elu") return OPEN_ROLES.has(activeRole) || activeRole === "elu";
  return OPEN_ROLES.has(activeRole);
}

export function planClerkRoleMetadataCleanup(user) {
  const privateValue = user?.privateMetadata;
  const privateMetadata = privateValue !== null && typeof privateValue === "object" && !Array.isArray(privateValue)
    ? privateValue
    : {};
  const publicValue = user?.publicMetadata;
  const publicMetadata = publicValue !== null && typeof publicValue === "object" && !Array.isArray(publicValue)
    ? publicValue
    : {};
  const privatePatch = {};
  for (const key of PRIVATE_ROLE_KEYS) {
    if (Object.hasOwn(privateMetadata, key)) privatePatch[key] = null;
  }

  const role = canonicalRole(publicMetadata.role);
  const publicPatch = {};
  if (role) {
    const rawActiveRole =
      typeof publicMetadata.activeRole === "string"
        ? publicMetadata.activeRole
        : typeof publicMetadata.activeProfile === "string"
          ? publicMetadata.activeProfile
          : null;
    const activeRoleCandidate = canonicalRole(rawActiveRole);
    const activeRole = canKeepActiveRole(activeRoleCandidate, role) ? activeRoleCandidate : role;
    if (publicMetadata.activeRole !== activeRole) publicPatch.activeRole = activeRole;
    if (publicMetadata.profile !== role) publicPatch.profile = role;
  }

  const patch = {};
  if (Object.keys(privatePatch).length > 0) patch.privateMetadata = privatePatch;
  if (Object.keys(publicPatch).length > 0) patch.publicMetadata = publicPatch;
  return {
    patch: Object.keys(patch).length > 0 ? patch : null,
    privateKeysRemoved: Object.keys(privatePatch).length,
    publicAlignments: Object.keys(publicPatch).length,
  };
}

function parseCleanupArguments(argv = []) {
  const options = { apply: false, environment: null, ownerApproved: false, productionConfirmed: false };
  for (const argument of argv) {
    if (argument === "--apply") options.apply = true;
    else if (argument === "--dry-run") options.apply = false;
    else if (argument === "--owner-approved") options.ownerApproved = true;
    else if (argument === "--confirm-production-cleanup") options.productionConfirmed = true;
    else if (argument.startsWith("--environment=")) options.environment = argument.slice("--environment=".length);
    else throw new Error("Argument de nettoyage Clerk non reconnu.");
  }
  return options;
}

function assertApplyAuthorization(options, secretKey) {
  if (!options.apply) return;
  if (!options.ownerApproved) throw new Error("--apply exige --owner-approved.");
  if (options.environment !== "development" && options.environment !== "production") {
    throw new Error("--apply exige --environment=development ou --environment=production.");
  }
  if (options.environment === "production" && !options.productionConfirmed) {
    throw new Error("--apply production exige --confirm-production-cleanup.");
  }
  const expectedPrefix = options.environment === "production" ? "sk_live_" : "sk_test_";
  if (!secretKey.startsWith(expectedPrefix)) {
    throw new Error("La clé Clerk ne correspond pas à l'environnement explicitement confirmé.");
  }
}

export async function runClerkRoleMetadataCleanup({ client, apply = false, log = console.log } = {}) {
  if (!client?.users?.getUserList) throw new Error("Client Clerk indisponible.");
  const counts = { usersAnalyses: 0, usersAToNettoyer: 0, clesPrivateRetirees: 0, alignementsPublic: 0 };
  let startingAfter;

  while (true) {
    const page = await client.users.getUserList({
      limit: PAGE_SIZE,
      ...(startingAfter ? { startingAfter } : {}),
    });
    const users = Array.isArray(page?.data) ? page.data : null;
    if (!users) throw new Error("Réponse de pagination Clerk invalide.");

    for (const user of users) {
      counts.usersAnalyses += 1;
      const plan = planClerkRoleMetadataCleanup(user);
      counts.clesPrivateRetirees += plan.privateKeysRemoved;
      counts.alignementsPublic += plan.publicAlignments;
      if (!plan.patch) continue;
      counts.usersAToNettoyer += 1;
      if (apply) {
        if (typeof user.id !== "string" || !user.id) throw new Error("Utilisateur Clerk sans identifiant exploitable.");
        if (typeof client.users.updateUserMetadata !== "function") throw new Error("Écriture de métadonnées Clerk indisponible.");
        await client.users.updateUserMetadata(user.id, plan.patch);
      }
    }

    if (users.length < PAGE_SIZE) break;
    const nextCursor = users.at(-1)?.id;
    if (typeof nextCursor !== "string" || !nextCursor || nextCursor === startingAfter) {
      throw new Error("Curseur de pagination Clerk invalide.");
    }
    startingAfter = nextCursor;
  }

  log(JSON.stringify(counts));
  return counts;
}

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const options = parseCleanupArguments(argv);
  const secretKey = dependencies.secretKey ?? process.env.CLERK_SECRET_KEY;
  if (typeof secretKey !== "string" || !secretKey.trim()) throw new Error("CLERK_SECRET_KEY manquante.");
  assertApplyAuthorization(options, secretKey);
  const client = dependencies.client ?? createClerkClient({ secretKey: secretKey.trim() });
  return runClerkRoleMetadataCleanup({ client, apply: options.apply, log: dependencies.log });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error("Échec du nettoyage des métadonnées Clerk; aucun détail de compte n'est affiché.");
    process.exitCode = 1;
  });
}
