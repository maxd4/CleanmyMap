import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import * as candidateLifecycle from "./candidate-lifecycle.mjs";
import * as safePathTools from "./safe-paths.mjs";
import * as redactionTools from "./diagnostic-redaction.mjs";

const withArtifactLifecycleLock = candidateLifecycle.withArtifactLifecycleLock
  ?? candidateLifecycle.default?.withArtifactLifecycleLock;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;
const redactDiagnosticSecrets = redactionTools.redactDiagnosticSecrets ?? redactionTools.default?.redactDiagnosticSecrets;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const REGISTRY_DIRECTORY = "documentation/operations/audits/browser-anomalies";
export const REGISTRY_FILE = `${REGISTRY_DIRECTORY}/anomalies.json`;
export const README_FILE = `${REGISTRY_DIRECTORY}/README.md`;
export const DIAGNOSTICS_DIRECTORY = "artifacts/ci/playwright-diagnostics";
const STATUSES = new Set(["OPEN", "INVESTIGATING", "BLOCKED", "FIXED", "VERIFIED"]);
const PRIORITIES = new Set(["P0", "P1", "P2", "P3"]);
const CATEGORIES = new Set(["runtime", "compatibility", "accessibility", "responsive", "performance", "test", "infrastructure", "security"]);
const TRANSITIONS = {
  OPEN: new Set(["INVESTIGATING", "BLOCKED", "FIXED"]),
  INVESTIGATING: new Set(["OPEN", "BLOCKED", "FIXED"]),
  BLOCKED: new Set(["OPEN", "INVESTIGATING", "FIXED"]),
  FIXED: new Set(["INVESTIGATING", "VERIFIED"]),
  VERIFIED: new Set(["OPEN", "INVESTIGATING"]),
};
const HISTORICAL_COMPATIBILITY_SHA = "121dbbd30544166ba3e180d549110fe77e534038";
const HISTORICAL_COMPATIBILITY_SOURCE = "documentation/specs/cross-platform-compatibility/README_CODEX.md";

function atomicWrite(filename, contents) {
  mkdirSync(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${process.pid}.${randomUUID()}.tmp`;
  let failure;
  try { writeFileSync(temporary, contents, { flag: "wx" }); renameSync(temporary, filename); }
  catch (error) { failure = { error }; }
  try { unlinkSync(temporary); }
  catch (error) {
    if (error?.code !== "ENOENT") {
      if (failure) throw new AggregateError([failure.error, error], "Atomic write and cleanup failed");
      throw error;
    }
  }
  if (failure) throw failure.error;
}

const historicalFindingDefinitions = [
  {
    key: "compatibility-test-selectors",
    status: "INVESTIGATING", priority: "P2", category: "test", domain: "public-e2e-tests",
    page: "Annuaire, Partenaires et formulaire Terrain", feature: "sélecteurs et données de test navigateur", component: "scénarios E2E publics (fichiers exacts non conservés)",
    browsers: ["chromium", "firefox", "webkit"], expected: "Les parcours ciblés utilisent des sélecteurs présents et des fixtures correspondant à l’état affiché.",
    observed: "Des sélecteurs Annuaire/Partenaires et du formulaire Terrain étaient absents dans les tests publics.",
    diagnosis: "Le rapport historique ne permet pas de trancher entre dérive du test, fixture et contrat de surface.",
  },
  {
    key: "compatibility-firefox-chat-chunk-mime",
    status: "INVESTIGATING", priority: "P2", category: "runtime", domain: "chat-loading",
    page: "Chat", feature: "chargement des chunks JavaScript", component: "chargement des chunks chat (fichier runtime non identifié)",
    browsers: ["firefox"], expected: "Les chunks JavaScript du chat sont servis avec un type MIME exécutable.",
    observed: "Trois chargements de chunk chat Firefox ont été observés en MIME `text/plain`.",
    diagnosis: "Le symptôme HTTP est rapporté, mais sa cause et son rattachement au runtime applicatif ou au serveur candidat ne sont pas établis.",
  },
  {
    key: "compatibility-test-assertions",
    status: "INVESTIGATING", priority: "P3", category: "test", domain: "browser-assertions",
    page: "Navigation et géométrie", feature: "comparaison d’URL et mesure de géométrie", component: "assertions E2E (fichiers exacts non conservés)",
    browsers: ["firefox"], expected: "Les assertions comparent les paramètres URL selon le contrat et tolèrent les écarts géométriques compatibles avec la précision mesurée.",
    observed: "Une comparaison d’ordre de paramètres URL et un écart géométrique inférieur à 0,00002 px ont échoué.",
    diagnosis: "Ces échecs sont compatibles avec une assertion trop stricte ; aucun défaut navigateur n’est démontré.",
  },
  {
    key: "compatibility-navigation-consent-timeouts",
    status: "INVESTIGATING", priority: "P2", category: "infrastructure", domain: "browser-navigation",
    page: "Navigation et consentement", feature: "chargement de pages et contrôle de consentement", component: "scénarios E2E multi-navigateurs (fichiers exacts non conservés)",
    browsers: ["chromium", "firefox", "webkit"], expected: "La navigation et les interactions de consentement terminent dans les délais du scénario.",
    observed: "Des navigations et interactions de consentement ont expiré dans la campagne.",
    diagnosis: "Un timeout est observé, mais les diagnostics disponibles ne permettent pas de distinguer lenteur du test, runner ou défaut runtime.",
  },
  {
    key: "compatibility-feedback-preferences-layers",
    status: "INVESTIGATING", priority: "P2", category: "compatibility", domain: "cross-browser-interactions",
    page: "Feedback et préférences", feature: "interactions Feedback, préférences et calques", component: "scénarios E2E (fichiers exacts non conservés)",
    browsers: ["chromium", "firefox", "webkit"], expected: "Les interactions ciblées restent fonctionnelles dans chaque projet navigateur.",
    observed: "Des interactions Feedback et préférences, ainsi qu’une interaction de calque WebKit, figurent parmi les échecs rapportés.",
    diagnosis: "Le résumé historique ne contient pas les assertions ni les traces nécessaires pour attribuer ces échecs au runtime, aux tests ou à l’infrastructure.",
  },
];

export function historicalCompatibilityFindings() {
  return historicalFindingDefinitions.map((finding) => {
    const id = `BA-${createHash("sha256").update(finding.key).digest("hex").slice(0, 12).toUpperCase()}`;
    return {
      id, status: finding.status, priority: finding.priority, category: finding.category, domain: finding.domain,
      page: finding.page, feature: finding.feature, component: finding.component,
      environments: finding.browsers.map((browser) => ({ browser, os: null, viewport: null, locale: null, theme: null, displayMode: null })),
      expected: finding.expected, observed: finding.observed,
      reproduction: ["Réutiliser le sélecteur du run 121dbbd lorsque le rapport d’exécution correspondant est accessible ; ne pas relancer la matrice complète pour lever la seule incertitude historique."],
      proofs: [{ sha: HISTORICAL_COMPATIBILITY_SHA, scenario: "npm run test:e2e:compat — campagne isolée", reference: HISTORICAL_COMPATIBILITY_SOURCE, signatureId: null }],
      diagnosis: { kind: "HYPOTHESIS", cause: null, hypothesis: finding.diagnosis },
      runtimeFiles: [], proposedFix: "Récupérer la preuve ciblée disponible puis corriger uniquement après attribution causale.",
      firstSeenSha: HISTORICAL_COMPATIBILITY_SHA, lastSeenSha: HISTORICAL_COMPATIBILITY_SHA,
    };
  });
}

export function historicalCompatibilityCampaign(previous = { campaigns: [] }) {
  const campaign = {
    id: "compatibility-2026-12-01-121dbbd",
    sha: HISTORICAL_COMPATIBILITY_SHA,
    outcome: "101/129 PASS, 28 FAIL",
    failedCases: 28,
    failuresByBrowser: { chromium: 6, firefox: 14, webkit: 8 },
    source: HISTORICAL_COMPATIBILITY_SOURCE,
    evidenceLimit: "Le résumé documenté existe, mais aucun diagnostic compact exploitable ni détail par cas n’a été conservé.",
  };
  const campaigns = previous?.campaigns ?? [];
  return campaigns.some((entry) => entry.id === campaign.id) ? campaigns.map((entry) => entry.id === campaign.id ? campaign : entry) : [...campaigns, campaign];
}

const safeText = (value, limit = 500) => {
  if (typeof value !== "string") return null;
  return redactDiagnosticSecrets(value)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted-email]")
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, "[redacted-id]")
    .replace(/(authorization|cookie|token|session|password|secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/https?:\/\/[^\s)]+/g, (value) => {
      try { const url = new URL(value); url.username = ""; url.password = ""; url.search = ""; url.hash = ""; return url.toString(); } catch { return "[redacted-url]"; }
    })
    .replace(/(?:[A-Z]:)?[\\/](?:[^\\/\s:]+[\\/])+([^\\/\s:]+\.(?:spec|test)\.[cm]?[jt]sx?)/gi, "$1")
    .replace(/\s+/g, " ").trim().slice(0, limit);
};

function safeRelativePath(value) {
  if (typeof value !== "string" || !value || value === "unknown") return null;
  const basename = path.posix.basename(value.replaceAll("\\", "/"));
  return /^[\w .()@+-]{1,160}$/u.test(basename) ? basename : null;
}

function domainFor(category, file) {
  if (category === "infrastructure") return "browser-infrastructure";
  if (category === "accessibility") return "accessibility";
  const base = (file ?? "").toLowerCase();
  if (base.includes("contrast") || base.includes("accessibility")) return "accessibility";
  if (base.includes("compat")) return "browser-compatibility";
  return "browser-tests";
}

function classify(failure) {
  if (failure.phase === "runner" || failure.category === "infrastructure") return "infrastructure";
  if (/AXE_WCAG22_AA_VIOLATION/i.test(`${failure.code ?? ""} ${failure.scenario ?? ""} ${failure.detail ?? ""}`)) return "accessibility";
  if (/security|csp|xss|csrf|permission|unauthori[sz]ed|forbidden/i.test(`${failure.scenario ?? ""} ${failure.detail ?? ""}`)) return "security";
  // A failed assertion in a browser test is a test anomaly until runtime causality is demonstrated.
  return "test";
}

function stableKey(failure) {
  const scenario = safeText(failure.scenario ?? "unknown", 500)
    .replace(/(?:desktop|mobile|tablet)-(?:chromium|firefox|webkit)(?:-authenticated)?/gi, "")
    .replace(/\s*[›|]\s*/g, " ").replace(/\s+/g, " ").trim();
  const basis = [classify(failure), failure.phase, safeRelativePath(failure.file), scenario, safeText(failure.code, 80), safeText(failure.expected, 240), safeText(failure.actual, 240), safeText(failure.detail, 240)].join("\u001f");
  return createHash("sha256").update(basis).digest("hex");
}

function inferFeature(scenario) {
  const value = safeText(scenario, 500) ?? "Fonctionnalité inconnue";
  const family = value.match(/(?:family|exception)-[a-z0-9-]+/i)?.[0];
  return family ?? value.split(/[›|]/).map((part) => part.trim()).filter(Boolean).at(-1) ?? "Fonctionnalité inconnue";
}

function getCommitTree(root, sha) {
  try { return execFileSync("git", ["rev-parse", `${sha}^{tree}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return null; }
}

function verifyBehavioralProof(proof, repositoryRoot) {
  if (!proof || !/^[a-f0-9]{40}$/i.test(proof.sha ?? "") || typeof proof.scenario !== "string" || !proof.scenario.trim() || typeof proof.reference !== "string") {
    throw new Error("VERIFIED requires a readable behavioral proof bound to a candidate SHA and exact scenario.");
  }
  const relative = proof.reference.replaceAll("\\", "/");
  if (!relative || path.posix.isAbsolute(relative) || relative.split("/").some((part) => part === "..")) throw new Error("Behavioral proof reference must be repository-relative.");
  const filename = resolvePathWithinRoot(repositoryRoot, relative, { label: "browser anomaly behavioral proof" });
  let evidence;
  try { evidence = JSON.parse(readFileSync(filename, "utf8")); }
  catch { throw new Error("Behavioral proof file is missing or invalid JSON."); }
  const execution = evidence?.execution;
  if (evidence?.schemaVersion !== 1 || evidence?.kind !== "playwright-behavioral-proof"
    || execution?.attestable !== true || execution.candidateSha !== proof.sha
    || !/^[a-f0-9]{40}$/i.test(execution.candidateTreeSha ?? "")
    || !Number.isFinite(Date.parse(execution.completedAt ?? ""))
    || getCommitTree(repositoryRoot, proof.sha) !== execution.candidateTreeSha
    || !Array.isArray(evidence.passedScenarios) || !evidence.passedScenarios.includes(proof.scenario)) {
    throw new Error("Behavioral proof does not match the candidate tree and exact passing scenario.");
  }
  return { sha: proof.sha, scenario: safeText(proof.scenario), reference: relative, signatureId: null, behavioral: true, corrected: true, candidateTreeSha: execution.candidateTreeSha, executionId: execution.id, completedAt: execution.completedAt };
}

export function diagnosticToAnomalies(diagnostic, proofReference, { repositoryRoot = ROOT, observedAt } = {}) {
  const execution = diagnostic?.execution;
  if (diagnostic?.kind !== "playwright-compact-diagnostic" || execution?.attestable !== true || !/^[a-f0-9]{40}$/i.test(execution.candidateSha ?? "") || !/^[a-f0-9]{40}$/i.test(execution.candidateTreeSha ?? "")) return [];
  if (getCommitTree(repositoryRoot, execution.candidateSha) !== execution.candidateTreeSha) return [];
  if (!Array.isArray(diagnostic.failures)) return [];
  return diagnostic.failures.filter((failure) => typeof failure.signatureId === "string" && /^[a-f0-9]{64}$/i.test(failure.signatureId))
    .map((failure) => {
      const category = classify(failure);
      const file = safeRelativePath(failure.file);
      const id = `BA-${stableKey(failure).slice(0, 12).toUpperCase()}`;
      const scenario = safeText(failure.scenario ?? "unknown", 500);
      const stableProofReference = `${DIAGNOSTICS_DIRECTORY}/${execution.candidateSha}/*.json#signatureId=${failure.signatureId}`;
      const sourceFile = file;
      return {
        id,
        status: category === "infrastructure" ? "BLOCKED" : "OPEN",
        priority: "P3",
        category,
        domain: domainFor(category, file),
        page: inferFeature(scenario),
        feature: inferFeature(scenario),
        component: sourceFile,
        environments: [{ browser: scenario.match(/\b(chromium|firefox|webkit)\b/i)?.[1]?.toLowerCase() ?? null, os: null, viewport: null, locale: null, theme: null, displayMode: null }],
        expected: safeText(failure.expected) ?? "Respecter le contrat du scénario Playwright.",
        observed: safeText(failure.actual ?? failure.detail) ?? "Le scénario compact a signalé un échec.",
        reproduction: [`Exécuter le scénario Playwright « ${scenario} » avec le sélecteur existant correspondant.`],
        proofs: [{ sha: execution.candidateSha, scenario, reference: safeText(proofReference ?? stableProofReference, 300), signatureId: failure.signatureId, executionId: execution.id ?? null, observedAt: execution.completedAt ?? observedAt ?? null }],
        diagnosis: { kind: "HYPOTHESIS", cause: null, hypothesis: category === "infrastructure" ? "Un conflit local de ressource/runner est indiqué par le diagnostic ; la cause et son propriétaire ne sont pas établis." : "Le diagnostic établit un échec de scénario, mais pas une régression runtime." },
        runtimeFiles: [],
        proposedFix: "Reproduire le scénario minimal, puis attribuer la cause au runtime, au test ou à l’infrastructure avant correction.",
        firstSeenSha: execution.candidateSha,
        lastSeenSha: execution.candidateSha,
      };
    });
}

export function mergeRegistry(previous, incoming) {
  const map = new Map((previous?.anomalies ?? []).map((item) => [item.id, structuredClone(item)]));
  for (const next of incoming) {
    const current = map.get(next.id);
    if (!current) { map.set(next.id, next); continue; }
    current.lastSeenSha = next.lastSeenSha;
    current.proofs = [...current.proofs];
    let newFailureProof = false;
    for (const proof of next.proofs) {
      const index = current.proofs.findIndex((old) => old.sha === proof.sha && old.signatureId === proof.signatureId && (old.executionId ?? null) === (proof.executionId ?? null));
      if (index < 0) current.proofs.push(proof);
      else current.proofs[index] = { ...current.proofs[index], ...proof };
      if (index < 0) newFailureProof = true;
    }
    if (newFailureProof && current.status === "VERIFIED") current.status = "INVESTIGATING";
    current.environments = [...current.environments, ...next.environments.filter((env) => !current.environments.some((old) => JSON.stringify(old) === JSON.stringify(env)))];
    // Missing from this campaign never closes or downgrades a durable anomaly.
  }
  const anomalies = [...map.values()].sort((a, b) => a.id.localeCompare(b.id));
  const registry = { schemaVersion: 1, campaigns: previous?.campaigns ?? [], anomalies };
  validateRegistry(registry);
  return registry;
}

export function transitionStatus(registry, id, status, proof, { repositoryRoot = ROOT } = {}) {
  if (!STATUSES.has(status)) throw new Error(`Unknown anomaly status: ${status}`);
  const item = registry.anomalies.find((entry) => entry.id === id);
  if (!item) throw new Error(`Unknown anomaly id: ${id}`);
  if (!TRANSITIONS[item.status]?.has(status)) throw new Error(`Invalid status transition ${item.status} → ${status}`);
  if (status === "VERIFIED") {
    const recordedFailures = item.proofs.filter((existing) => existing.signatureId && existing.scenario === proof?.scenario);
    if (!recordedFailures.length) {
      throw new Error("VERIFIED scenario must match an exact recorded failure scenario for this anomaly.");
    }
    const verifiedProof = verifyBehavioralProof(proof, repositoryRoot);
    const failureTimes = recordedFailures.map((failure) => {
      if (Number.isFinite(Date.parse(failure.observedAt ?? ""))) return Date.parse(failure.observedAt);
      if (typeof failure.reference !== "string" || !failure.reference.startsWith(`${DIAGNOSTICS_DIRECTORY}/`) || !failure.reference.endsWith(".json")) return null;
      try {
        const filename = resolvePathWithinRoot(repositoryRoot, failure.reference, { label: "browser anomaly failure diagnostic" });
        const diagnostic = JSON.parse(readFileSync(filename, "utf8"));
        if (diagnostic.execution?.candidateSha !== failure.sha) return null;
        const recordedAt = Date.parse(diagnostic.execution?.completedAt ?? "");
        return Number.isFinite(recordedAt) ? recordedAt : statSync(filename).mtimeMs;
      } catch { return null; }
    });
    if (failureTimes.some((time) => time === null)) throw new Error("Cannot establish the latest failure time for this scenario; a fresh behavioral proof is required.");
    const latestFailureAt = Math.max(...failureTimes);
    if (Date.parse(verifiedProof.completedAt) <= latestFailureAt) throw new Error("Behavioral proof predates the latest recorded failure for this scenario.");
    item.proofs.push(verifiedProof);
  }
  item.status = status;
  return registry;
}

export function validateRegistry(registry) {
  if (registry?.schemaVersion !== 1 || !Array.isArray(registry.anomalies)) throw new Error("Invalid browser anomaly registry schema.");
  const ids = new Set();
  for (const item of registry.anomalies) {
    if (!/^BA-[A-F0-9]{12}$/.test(item.id) || ids.has(item.id)) throw new Error(`Invalid or duplicate anomaly id: ${item.id}`);
    ids.add(item.id);
    if (!STATUSES.has(item.status) || !PRIORITIES.has(item.priority) || !CATEGORIES.has(item.category)) throw new Error(`Invalid classification for ${item.id}.`);
    if (item.status === "VERIFIED" && !item.proofs.some((proof) => proof.behavioral === true && proof.corrected === true && /^[a-f0-9]{40}$/i.test(proof.sha ?? "") && proof.scenario && proof.reference)) throw new Error(`VERIFIED anomaly ${item.id} has no qualifying correction proof.`);
    if (JSON.stringify(item).match(/https?:\/\/[^\s"']+[?&](?:token|code|email|session)=|(?:cookie|authorization|access_token|refresh_token)\s*[:=]/i)) throw new Error(`Potential secret or personal data in ${item.id}.`);
  }
  return true;
}

export function renderReadme(registry) {
  validateRegistry(registry);
  const counts = Object.fromEntries([...STATUSES].map((status) => [status, registry.anomalies.filter((item) => item.status === status).length]));
  const lines = ["# Anomalies navigateur", "", "Registre généré depuis les diagnostics Playwright compacts attestés et les anomalies conservées. Ne pas modifier ce fichier directement ; utiliser la commande de génération documentée.", "", `Total : **${registry.anomalies.length}** — ${[...STATUSES].map((status) => `${status} ${counts[status]}`).join(" · ")}.`, "", "## Anomalies ouvertes et suivies", ""];
  if (registry.campaigns?.length) {
    lines.splice(lines.length - 2, 0, "## Campagnes historiques importées", "");
    for (const campaign of registry.campaigns) {
      lines.splice(lines.length - 2, 0, `- ${campaign.id} — ${campaign.outcome} (Chromium ${campaign.failuresByBrowser.chromium}, Firefox ${campaign.failuresByBrowser.firefox}, WebKit ${campaign.failuresByBrowser.webkit}).`, `  - Source : ${campaign.source}. ${campaign.evidenceLimit}`, "");
    }
  }
  if (!registry.anomalies.length) lines.push("Aucune anomalie enregistrée.");
  for (const item of registry.anomalies) {
    const browsers = [...new Set(item.environments.map((environment) => environment.browser).filter(Boolean))].join(", ") || "inconnu";
    lines.push(`### ${item.id} — ${item.status} · ${item.priority} · ${item.category}`, "", `- Page / fonctionnalité : ${item.page} / ${item.feature}`, `- Domaine / composant : ${item.domain} / ${item.component ?? "inconnu"}`, `- Navigateurs : ${browsers}`, `- Attendu : ${item.expected}`, `- Observé : ${item.observed}`, `- Diagnostic : ${item.diagnosis.kind === "DEMONSTRATED" ? item.diagnosis.cause : `hypothèse non prouvée — ${item.diagnosis.hypothesis}`}`, `- Preuves : ${item.proofs.map((proof) => `${proof.scenario}, ${proof.behavioral === true || proof.sha === "UNBOUND_WORKTREE" ? proof.reference : proof.reference.startsWith("documentation/") ? proof.reference : "artifacts/ci/playwright-diagnostics/<candidate-sha>/*.json"}`).join("; ")}`, `- Correction envisagée : ${item.proposedFix}`, "");
  }
  lines.push("## Actualisation et sélection", "", "Le reporter enregistre toutes les signatures attestées avant la troncature du diagnostic compact et avant la rétention. Les anciennes anomalies et les incertitudes historiques sont conservées.", "", "```bash", "npm run browser:anomalies:generate", "```", "", "Le JSON conserve les anomalies absentes des campagnes récentes. Les environnements absents des diagnostics restent `null`. Pour passer à `VERIFIED`, la preuve doit correspondre au scénario exact et son horodatage doit suivre la dernière preuve d’échec de ce scénario.", "", "Sélectionner un futur chantier sans campagne globale : `node scripts/ci/browser-anomaly-registry.mjs select <champ> <valeur>`, avec `page`, `domain`, `priority`, `browser` ou `cause`.", "");
  return `${lines.join("\n").trimEnd()}\n`;
}

function readDiagnostics(directory, repositoryRoot) {
  const out = [];
  if (!existsSync(directory)) return out;
  for (const sha of readdirSync(directory)) {
    if (!/^[a-f0-9]{40}$/i.test(sha)) continue;
    const folder = path.join(directory, sha);
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(".json")) continue;
      const filename = path.join(folder, name);
      try {
        const diagnostic = JSON.parse(readFileSync(filename, "utf8"));
        if (diagnostic.execution?.candidateSha !== sha) continue;
        out.push(...diagnosticToAnomalies(diagnostic, `${DIAGNOSTICS_DIRECTORY}/${sha}/${name}`, { repositoryRoot, observedAt: new Date(statSync(filename).mtimeMs).toISOString() }));
      } catch { /* Invalid compact artifacts are ignored, never partially imported. */ }
    }
  }
  return out;
}

export function generateRegistry({ repositoryRoot = ROOT, diagnosticsDirectory, registryPath, readmePath, incomingDiagnostics = [] } = {}) {
  const directory = diagnosticsDirectory ?? path.join(repositoryRoot, DIAGNOSTICS_DIRECTORY);
  const jsonPath = registryPath ?? path.join(repositoryRoot, REGISTRY_FILE);
  const markdownPath = readmePath ?? path.join(repositoryRoot, README_FILE);
  return withArtifactLifecycleLock(repositoryRoot, () => {
    const previous = existsSync(jsonPath) ? JSON.parse(readFileSync(jsonPath, "utf8")) : { schemaVersion: 1, anomalies: [] };
    const historicalShaPresent = getCommitTree(repositoryRoot, HISTORICAL_COMPATIBILITY_SHA) !== null;
    const previousWithCampaign = historicalShaPresent ? { ...previous, campaigns: historicalCompatibilityCampaign(previous) } : previous;
    const direct = incomingDiagnostics.flatMap(({ diagnostic, reference }) => diagnosticToAnomalies(diagnostic, reference, { repositoryRoot }));
    const registry = mergeRegistry(previousWithCampaign, [...(historicalShaPresent ? historicalCompatibilityFindings() : []), ...readDiagnostics(directory, repositoryRoot), ...direct]);
    atomicWrite(jsonPath, `${JSON.stringify(registry, null, 2)}\n`);
    atomicWrite(markdownPath, renderReadme(registry));
    return registry;
  });
}

function main(argv) {
  const [command = "generate", ...args] = argv;
  if (command === "generate") {
    const registry = generateRegistry();
    console.log(`Generated ${registry.anomalies.length} durable browser anomalies.`);
    return;
  }
  if (command === "status") {
    const [id, status, ...proofArgs] = args;
    const registryPath = path.join(ROOT, REGISTRY_FILE);
    withArtifactLifecycleLock(ROOT, () => {
      const registry = JSON.parse(readFileSync(registryPath, "utf8"));
      const proof = Object.fromEntries(proofArgs.map((arg) => { const index = arg.indexOf("="); return [arg.slice(0, index), arg.slice(index + 1)]; }));
      transitionStatus(registry, id, status, proof, { repositoryRoot: ROOT });
      atomicWrite(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
      atomicWrite(path.join(ROOT, README_FILE), renderReadme(registry));
    });
    return;
  }
  if (command === "select") {
    const [field, value] = args;
    withArtifactLifecycleLock(ROOT, () => {
      const registry = JSON.parse(readFileSync(path.join(ROOT, REGISTRY_FILE), "utf8"));
      const rows = registry.anomalies.filter((item) => field === "browser" ? item.environments.some((env) => env.browser === value) : field === "cause" ? item.diagnosis.cause === value || item.diagnosis.hypothesis === value : item[field] === value);
      console.log(JSON.stringify(rows, null, 2));
    });
    return;
  }
  throw new Error("Usage: node scripts/ci/browser-anomaly-registry.mjs generate | status <id> <status> [sha=<40-char-sha> scenario=<exact-title> reference=<repository-relative-proof-json>] | select <field> <value>");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
