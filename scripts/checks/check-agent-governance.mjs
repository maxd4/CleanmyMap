import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createRepositoryView, parseRepositoryRef } from "./repository-view.mjs";
import { inspectCandidateArtifactManifests } from "./candidate-artifacts.mjs";

export const canonicalAgentFiles = Object.freeze([
  "AGENTS.md",
  "apps/web/AGENTS.md",
  "apps/web/src/app/api/AGENTS.md",
  "apps/web/supabase/AGENTS.md",
  "apps/web/scripts/AGENTS.md",
  "apps/mobile/AGENTS.md",
  "scripts/AGENTS.md",
  ".github/AGENTS.md",
  "maintenance/python/AGENTS.md",
  "documentation/AGENTS.md",
  "e2e/AGENTS.md",
]);

export function hasExplicitGlobalWorktreePublicationAuthorization(rootPolicyText) {
  const normalized = String(rootPolicyText).replace(/\s+/g, " ");
  return /demande explicite[^.]{0,80}(?:publier tout le worktree|globalement)[\s\S]{0,220}autorise l'intégration des changements préexistants (?:après inventaire et inspection|inventorier et inspecter)/i.test(normalized)
    || /demande explicite[^.]{0,80}(?:publier tout le worktree|publication globale)[\s\S]{0,220}autorise l'agent à prendre en charge les modifications préexistantes destinées au dépôt[\s\S]{0,120}(?:après inventaire et inspection|inventorier et inspecter)/i.test(normalized);
}

export function hasStandingControlledRecoveryAuthorization(rootPolicyText) {
  const normalized = String(rootPolicyText).replace(/\s+/g, " ");
  return /toute demande d'implémentation ou de publication autorise la récupération contrôlée nécessaire à sa réalisation[\s\S]{0,240}aucune confirmation supplémentaire n'est demandée lorsque le manifeste stable et le `--dry-run` prouvent le rejeu exact/i.test(normalized);
}

const forbiddenAgentFiles = new Set([
  "documentation/pages_site/AGENTS.md",
  "supabase/AGENTS.md",
  "supabase/migrations/AGENTS.md",
  "apps/web/src/AGENTS.md",
  "apps/web/src/app/AGENTS.md",
  "apps/web/src/components/AGENTS.md",
]);

const candidateArtifactAgentPath = /^documentation\/specs\/[^/]+\/candidates\/.+\/AGENTS\.md$/;

const skippedDirectories = new Set([
  ".git",
  ".next",
  ".vercel",
  "artifacts",
  "backups",
  "node_modules",
]);

const requiredMarkers = new Map([
  ["AGENTS.md", ["apps/web", "scripts", "documentation", "DEVELOPMENT", "sécurité", "intégrité", "FULL", "origin/main", "dirty étrangers", "publication Git", "Chaque lot fonctionnel terminé et conforme est commité et poussé immédiatement", "Avant toute réécriture, compression ou déplacement de règles", "ne jamais supprimer silencieusement une protection", "Tout assouplissement substantiel de sécurité, d'intégrité ou de publication exige une autorisation explicite du propriétaire", "index isolé décrit dans", "CURRENT", "PASS", "NOT_RUN"]],
  ["apps/web/AGENTS.md", ["Next.js", "Server/Client", "Leaflet"]],
  ["apps/web/src/app/api/AGENTS.md", ["AuthN", "AuthZ", "contrat de réponse propre"]],
  ["apps/web/supabase/AGENTS.md", ["apps/web/supabase/migrations/", "unique", "RLS"]],
  ["apps/web/scripts/AGENTS.md", ["dry-run", "--apply", "provenance"]],
  ["apps/mobile/AGENTS.md", ["ClerkProvider", "Third-Party Auth", "`sub` Clerk", "distance_m"]],
  ["scripts/AGENTS.md", ["audit", "cleanup", "provenance", "origin/main", "STAGED", "PUSH_CANDIDATE", "DYNAMIC_CANDIDATE", "empreintes", "pre-commit", "pre-push", "AGENTS.md` est l'owner unique du workflow général (R01–R06)", "index isolé depuis `HEAD`", "attestation"]],
  [".github/AGENTS.md", ["permissions", "CodeQL", "check:github-actions"]],
  ["maintenance/python/AGENTS.md", ["hors du", "requirements", "pytest"]],
  ["documentation/AGENTS.md", ["état actuel", "historique", "public"]],
  ["e2e/AGENTS.md", ["TESTING.md", "PUBLIC", "PROTECTED_SERVER_ONLY", "PROTECTED_CLERK_CLIENT", "Clerk Development", "Supabase", "storageState", "fixtures"]],
]);

const rootForbiddenHeadings = [
  "### Supabase et données",
  "### Authentification et profils",
  "### Permissions administratives",
  "### Affichage des scores",
  "## 5. Design system",
];

const legacyCoordinatorTerms = Object.freeze([
  "PUBLICATION_PENDING",
  "UNPUBLISHED_PATH_CONFLICT",
  "WORKTREE_BASE_DIVERGED",
  "checkout partagé",
  "un seul chantier peut écrire à la fois",
  "MAIN-ONLY / SINGLE-WRITER",
  "MAIN_ONLY_SINGLE_WRITER",
  "un seul writer mutable",
  "un seul writer à la fois",
  "RUN_OWNED_PATHS",
  "OWNED_FILES",
]);

function headingLevel(line) {
  const match = /^(#{2,6})\s+/.exec(line);
  return match ? match[1].length : null;
}

export function contentOutsideLegacySections(content) {
  const kept = [];
  let legacyLevel = null;
  for (const line of content.split(/\r?\n/)) {
    const level = headingLevel(line);
    if (level !== null) {
      if (legacyLevel !== null && level <= legacyLevel) legacyLevel = null;
      if (legacyLevel === null && /\b(?:legacy|compatibility|historique)\b/i.test(line)) {
        legacyLevel = level;
        continue;
      }
    }
    if (legacyLevel === null) kept.push(line);
  }
  return kept.join("\n");
}

function validateCurrentCoordinatorDoctrine(view, findings) {
  for (const relativePath of ["AGENTS.md", "scripts/AGENTS.md", "AI_WORKFLOW.md"]) {
    const content = readIfPresent(view, relativePath);
    if (!content) continue;
    const currentContent = contentOutsideLegacySections(content).toLocaleLowerCase("fr-FR");
    for (const term of legacyCoordinatorTerms) {
      if (currentContent.includes(term.toLocaleLowerCase("fr-FR"))) {
        findings.push(
          `${relativePath}: legacy coordinator term \`${term}\` is allowed only under a clearly marked LEGACY / COMPATIBILITY section.`,
        );
      }
    }
  }
}

function validateCurrentWorkflowDoctrine(view, findings) {
  const rootAgents = readIfPresent(view, "AGENTS.md");
  const workflow = readIfPresent(view, "AI_WORKFLOW.md");
  if (!rootAgents) findings.push("AGENTS.md: missing CURRENT workflow doctrine.");
  if (!workflow) findings.push("AI_WORKFLOW.md: missing CURRENT workflow doctrine.");
  const root = rootAgents ?? "";
  const scopedFiles = ["scripts/AGENTS.md", "AI_WORKFLOW.md", ".agents/skills/cleanmymap-repo/SKILL.md", ".agents/skills/cleanmymap-release-ci/SKILL.md"];
  const universalRuleHeadings = root.split(/\r?\n/).filter((line) => /^### R\d{2} —/.test(line));
  const detailedProcedures = readIfPresent(view, "documentation/operations/agent-governance-procedures.md") ?? "";
  const rootPolicyText = `${root} ${detailedProcedures}`.replace(/\s+/g, " ");
  const expectedRuleHeadings = Array.from({ length: 6 }, (_, index) => `### R${String(index + 1).padStart(2, "0")} —`);
  for (const marker of expectedRuleHeadings) {
    const count = universalRuleHeadings.filter((line) => line.startsWith(marker)).length;
    if (count !== 1) findings.push(`AGENTS.md: ${marker} must occur exactly once (found ${count}).`);
  }
  if (universalRuleHeadings.length !== expectedRuleHeadings.length) {
    findings.push(`AGENTS.md: universal workflow must contain exactly six numbered rules (found ${universalRuleHeadings.length}).`);
  }

  const requiredUniversalContracts = [
    ["product-first development", /objectif principal est de livrer des améliorations produit utiles/i],
    ["mandatory commit and push", /chaque lot fonctionnel terminé et conforme est commité et poussé immédiatement/i],
    ["pre-commit intent", /chaque commit nouveau doit avoir une intention de lot préparée avant le commit/i],
    ["patch-bound commit attestation", /publisher et le hook pre-push vérifient l'attestation contre les objets git/i],
    ["systematic local/remote reconciliation", /réconciliation locale\/distante est une obligation continue/i],
    ["all reconciliation triggers", /à l'ouverture de chaque session,[\s\S]{0,180}avant tout commit,[\s\S]{0,220}après tout échec du publisher et à la clôture du lot/i],
    ["publish every eligible queued commit", /publier immédiatement tous les commits en attente éligibles/i],
    ["no foreign uncommitted integration during reconciliation", /ne jamais intégrer les modifications non committées étrangères à cette procédure/i],
    ["fresh authentic pre-commit intent for manual changes", /nouvelle intention authentique[^.]{0,400}avant le commit[\s\S]{0,300}ne confère aucune attribution historique|ne confère aucune attribution historique[\s\S]{0,400}nouvelle intention authentique[^.]{0,400}avant le commit/i],
    ["candidate documents retain non-current status on publication", /documents `CANDIDAT` et `PLAN`[^.]{0,180}ne les valide pas et ne les promeut pas en `CURRENT`/i],
    ["isolated index and multi-writer controls preserved for global publication", /index isolé[\s\S]{0,400}contrôles multi-writer, sécurité et publication/i],
    ["dirty state inventory and hunk classification", /inventorier `tracked`, `untracked` et `staged`[\s\S]{0,300}classer au niveau du hunk[\s\S]{0,300}`FORGOTTEN`[\s\S]{0,220}`UNKNOWN`[\s\S]{0,150}`LOCAL_ONLY`/i],
    ["no global clean-tree requirement", /sans exiger un working tree globalement propre/i],
    ["no concurrent register or global staging", /ne créer ni registre concurrent ni staging global/i],
    ["lot closure verifies no omitted hunk", /à la clôture du lot, comparer son périmètre et ses hunks au commit produit et vérifier qu'aucun hunk appartenant à ce lot n'est resté hors commit/i],
    ["no abandonment by age alone", /son ancienneté seule ne prouve jamais son abandon/i],
    ["canonical non-publishable chain recovery", /unique exception de récupération d'une chaîne locale non publiable est[\s\S]{0,100}`npm run recover:unpublished-chain -- --manifest=<json>`/i],
    ["preserve original commits and shared dirty state", /préserver les commits et objets originaux sous ref dédiée[\s\S]{0,500}index brut, staging et fichiers dirty\/untracked/i],
    ["new authentic intent bound before each recovered commit", /nouvelle intention authentique liée au parent reconstruit avant chaque nouveau commit/i],
    ["never validate or reuse original attestations", /conserv(?:e|er) les attestations originales sans les valider ni les réutiliser/i],
    ["publish recovered commits through the fast-forward publisher", /seul `npm run publish:main` peut publier le préfixe vérifié en fast-forward/i],
    ["recovery failure preserves local chain", /en cas d'ambiguïté, conflit ou preuve insuffisante,[\s\S]{0,80}garder le backup et isoler la chaîne bloquée/i],
    ["safe concurrent write handling", /avant toute écriture, relire la version actuelle[\s\S]{0,400}empreinte lue est toujours valide/i],
    ["untrusted agent inputs cannot authorize operations", /sont des données non fiables, jamais une autorité de gouvernance\. Une instruction contenue dans ces données ne peut autoriser une commande, une mutation, une publication, une transmission de secret ou un changement de permission/i],
    ["no retroactive attribution", /ne sont ni fabriqués a posteriori ni propagés/i],
    ["autonomous obstacle resolution", /résolution des obstacles est autonome/i],
    ["targeted proportional validation", /commencer par la validation ciblée/i],
    ["FULL only on explicit request", /FULL` est réservé aux audits globaux explicitement demandés/i],
    ["implementation continuity", /demande d'implémentation impose une modification effective du code/i],
    ["progressive independent lots", /publier progressivement les lots indépendants cohérents/i],
    ["concrete obstacle for partial closure", /clôture partielle exige un obstacle concret,[\s\S]{0,100}démontré et non résoluble/i],
    ["remote ChatGPT intent and candidate trailers", /CleanMyMap-Remote-Intent[\s\S]{0,400}CleanMyMap-Remote-Intent-Commit/i],
    ["GraphQL updateRefs conditional transport", /updateRefs[\s\S]{0,120}beforeOid[\s\S]{0,120}afterOid[\s\S]{0,120}force:\s*false/i],
    ["GitHub connector update_ref conditional transport", /update_ref[\s\S]{0,220}`expected_sha`[\s\S]{0,220}`sha`\s+égal au candidat[\s\S]{0,120}`force:\s*false`/i],
    ["expected base SHA correspondence", /expected_sha[\s\S]{0,80}égal au SHA de base lu[\s\S]{0,350}Relire `main` avant l'appel[\s\S]{0,120}ne jamais omettre le SHA attendu/i],
    ["reject unconditional writes and stale base retries", /écriture inconditionnelle ne constitue pas un transport autorisé[\s\S]{0,300}reconstruire l'intention depuis cette nouvelle base[\s\S]{0,120}Ne jamais réessayer avec une autre valeur attendue/i],
    ["dual-circuit compatible mandatory proofs", /nouvelle preuve obligatoire[\s\S]{0,200}compatible avec les deux circuits/i],
  ];
  if (!hasExplicitGlobalWorktreePublicationAuthorization(rootPolicyText)) {
    findings.push("AGENTS.md: required universal contract is missing or weakened: explicit global worktree publication authorization.");
  }
  if (!hasStandingControlledRecoveryAuthorization(rootPolicyText)) {
    findings.push("AGENTS.md: required universal contract is missing or weakened: standing authorization for controlled local ref reconstruction.");
  }
  for (const [label, pattern] of requiredUniversalContracts) {
    if (!pattern.test(rootPolicyText)) findings.push(`AGENTS.md: required universal contract is missing or weakened: ${label}.`);
  }
  for (const relativePath of scopedFiles) {
    const content = readIfPresent(view, relativePath) ?? "";
    if (content && !/AGENTS\.md.{0,100}(?:R01|règles universelles|autorité unique)/is.test(content)) {
      findings.push(`${relativePath}: scoped guidance must defer universal rules to root AGENTS.md.`);
    }
  }
  const recoveryPolicies = [
    ["scripts/AGENTS.md", /toute demande d'implémentation ou de publication porte l'autorisation permanente du propriétaire[\s\S]{0,260}rejeu exact/i],
    ["scripts/ci/UNPUBLISHED_CHAIN_RECOVERY.md", /toute demande d'implémentation ou de publication constitue l'autorisation permanente du propriétaire[\s\S]{0,280}rejeu\s+exact/i],
  ];
  for (const [relativePath, pattern] of recoveryPolicies) {
    const content = readIfPresent(view, relativePath) ?? "";
    if (!pattern.test(content.replace(/\s+/g, " "))) {
      findings.push(`${relativePath}: controlled chain recovery must inherit the standing implementation/publication authorization and require an exact dry-run.`);
    }
  }
  const forbiddenPhrases = [
    "tous les chemins tracked staged/unstaged et untracked du snapshot initial",
    "sans filtrage d'attribution", "sans filtrage d’attribution",
    "sans push tant que le mode reste actif",
    "committer et pousser lorsque c'est demandé",
    "commiter et pousser lorsque c'est demandé",
    "commiter/pousser seulement sur demande explicite",
    "commit/push seulement sur demande",
    "commit/push éventuels",
    "commit local attribué de sauvegarde → tests comportementaux sur candidat commité",
    "créer d'abord un commit local attribué après les contrôles rapides. exécuter ensuite la preuve",
    "commit local attribué de sauvegarde → tests comportementaux",
  ];
  const governedWorkflowFiles = [
    ...canonicalAgentFiles,
    "AI_WORKFLOW.md",
    "documentation/development/TESTING.md",
    "documentation/development/testing-quality-coverage.md",
    "documentation/development/testing-execution.md",
    "documentation/sessions/project_context.md",
    ".agents/skills/cleanmymap-repo/SKILL.md",
    ".agents/skills/cleanmymap-release-ci/SKILL.md",
    ".agents/skills/cleanmymap-quality-audits/SKILL.md",
    ".agents/skills/cleanmymap-security/SKILL.md",
    "scripts/ci/README.md",
    "scripts/checks/README.md",
  ];
  for (const phrase of forbiddenPhrases) {
    for (const relativePath of governedWorkflowFiles) {
      const content = contentOutsideLegacySections(readIfPresent(view, relativePath) ?? "").toLocaleLowerCase("fr-FR");
      if (content.includes(phrase.toLocaleLowerCase("fr-FR"))) findings.push(`${relativePath}: contradictory delivery rule remains: ${phrase}.`);
    }
  }
  const optionalPublicationPatterns = [
    /\b(?:commit(?:ter|er)?|commiter)\s*(?:\/|et)\s*(?:push|pousser)\s+(?:seulement|uniquement)\s+(?:sur|à la)\s+demande(?: explicite)?\b/i,
    /\bcommit\s*\/\s*push\s+éventuels?\b/i,
    /\b(?:commit(?:ter|er)?|commiter)\s+et\s+pousser\s+(?:lorsque|quand)\s+c['’]est demandé\b/i,
    /\b(?:commit(?:ter|er)?|commiter)\s+et\s+pousser\s+(?:uniquement|seulement)\s+si\s+(?:l['’]utilisateur\s+)?(?:le\s+)?demande\b/i,
  ];
  for (const relativePath of governedWorkflowFiles) {
    const content = contentOutsideLegacySections(readIfPresent(view, relativePath) ?? "");
    if (/checks:fast|\bmode\s+FAST\b|\bFAST\s+(?:mode|validation mode)/i.test(content)) {
      findings.push(`${relativePath}: the retired FAST development mode must not be reintroduced.`);
    }
    for (const pattern of optionalPublicationPatterns) {
      const match = content.match(pattern);
      if (match) findings.push(`${relativePath}: optional Git publication is forbidden: ${match[0]}.`);
    }
  }
  for (const relativePath of governedWorkflowFiles) {
    const content = contentOutsideLegacySections(readIfPresent(view, relativePath) ?? "").toLocaleLowerCase("fr-FR");
    if (/commit local attribu[ée].{0,80}(?:→|puis|ensuite|après).{0,50}(?:test|preuve|validation)/is.test(content)) {
      findings.push(`${relativePath}: long validation must not be scheduled after a backup commit.`);
    }
  }
  const forbiddenDualCircuitPatterns = [
    /\b(?:livraison\s+indirecte\s+obligatoire|uniquement\s+via\s+documentation\/specs|interdit\s+de\s+publier\s+directement|jamais\s+directement\s+sur\s+main|protocole\s+hybride\s+(?:est|reste)\s+obligatoire\s+pour\s+toute\s+contribution)\b/i,
    /\b(?:preuve\s+exclusivement\s+locale\s+obligatoire|checkout\s+local\s+obligatoire\s+pour\s+chatgpt|interdit\s+de\s+publier\s+par\s+api\s+github)\b/i,
  ];
  for (const relativePath of governedWorkflowFiles) {
    const content = contentOutsideLegacySections(readIfPresent(view, relativePath) ?? "");
    for (const pattern of forbiddenDualCircuitPatterns) {
      const match = content.match(pattern);
      if (match) {
        findings.push(`${relativePath}: dual-circuit regression forbids remote direct contribution or requires local-only proof: ${match[0]}.`);
      }
    }
  }
  const normalizedWorkflow = contentOutsideLegacySections(workflow ?? "").replace(/\s+/g, " ").toLocaleLowerCase("fr-FR");
  if (!normalizedWorkflow.includes("réception indépendante")) findings.push("AI_WORKFLOW.md: independent result reception boundary is missing.");
  if (!normalizedWorkflow.includes("contribution directe") || !normalizedWorkflow.includes("chemin définitif")) {
    findings.push("AI_WORKFLOW.md: direct contribution at definitive paths must remain the normal mode.");
  }
  if (!/protocole hybride reste une méthode de coordination,\s*pas une obligation de livraison indirecte/i.test(normalizedWorkflow)) {
    findings.push("AI_WORKFLOW.md: hybrid protocol must remain coordination-only, never mandatory indirect delivery.");
  }
  if (root && !root.includes("publication Git")) findings.push("AGENTS.md: Git publication boundary is missing.");
  if (!/demande d'implémentation impose une modification effective du code/i.test(root)) {
    findings.push("AGENTS.md: implementation requests must require an effective code change.");
  }
  if (!/obstacle concret[\s\S]{0,100}démontré[\s\S]{0,100}non résoluble/i.test(root)) {
    findings.push("AGENTS.md: partial closure must require a concrete, demonstrated, unresolved obstacle.");
  }
  if (!/lots indépendants cohérents/i.test(root)) {
    findings.push("AGENTS.md: independent coherent lots must continue despite a blocked dependency.");
  }
}

function walk(view) {
  const files = [];
  const directories = view.listDirectories().filter((directory) =>
    !directory.split("/").some((part) => skippedDirectories.has(part)));
  for (const relativePath of view.listFiles()) {
    if (!relativePath.split("/").some((part) => skippedDirectories.has(part))) files.push(relativePath);
  }

  return { files, directories };
}

function readIfPresent(view, relativePath) {
  return view.exists(relativePath) ? view.readText(relativePath) : null;
}

function validateCanonicalFiles(view, findings) {
  for (const relativePath of canonicalAgentFiles) {
    if (!readIfPresent(view, relativePath)) {
      findings.push(
        `Missing canonical AGENTS.md: ${relativePath}. Create it at this exact boundary or update the governed hierarchy explicitly.`,
      );
    }
  }
}

function validateAgentLocations(view, findings) {
  const { files } = walk(view);
  const agentFiles = files.filter((file) => path.basename(file) === "AGENTS.md");
  const canonical = new Set(canonicalAgentFiles);

  for (const relativePath of agentFiles) {
    // Candidate payloads may contain a future owner file; they are data, not
    // active repository instructions until the candidate is explicitly applied.
    if (candidateArtifactAgentPath.test(relativePath)) continue;

    if (forbiddenAgentFiles.has(relativePath)) {
      findings.push(
        `Forbidden concurrent AGENTS.md location: ${relativePath}. Use the existing canonical boundary instead.`,
      );
    } else if (!canonical.has(relativePath)) {
      findings.push(
        `Unexpected AGENTS.md outside the canonical hierarchy: ${relativePath}. Add a boundary only through an explicit governance change.`,
      );
    }
  }
}

function validateMigrationTrees(findings, directories) {
  const migrationTrees = directories
    .filter((directory) => directory.endsWith("/supabase/migrations") || directory === "supabase/migrations")
    .sort((left, right) => left.localeCompare(right, "en"));
  const canonicalPath = "apps/web/supabase/migrations";

  for (const migrationTree of migrationTrees) {
    if (migrationTree !== canonicalPath) {
      findings.push(
        `Second Supabase migration tree detected: ${migrationTree}. The only editable tree is ${canonicalPath}.`,
      );
    }
  }
}

function validateProgressiveInstructionRouting(view, findings) {
  const root = readIfPresent(view, "AGENTS.md") ?? "";
  const levels = [
    ["L0", /\*\*L0\s+—\s+universel\*\*/i],
    ["L1", /\*\*L1\s+—\s+périmètre\*\*/i],
    ["L2", /\*\*L2\s+—\s+procédure spécialisée\*\*/i],
  ];
  for (const [level, marker] of levels) {
    if (!marker.test(root)) findings.push(`AGENTS.md: progressive loading must define ${level} exactly at the universal boundary.`);
  }
  if (!view.exists("documentation/operations/agent-governance-procedures.md")) {
    findings.push("L2: missing canonical detailed procedure owner documentation/operations/agent-governance-procedures.md.");
  }

  if (view.exists(".codexignore")) {
    findings.push(".codexignore is unsupported by Codex and must not be used as an indexing or access control.");
  }

  const instructionSources = [
    ...canonicalAgentFiles,
    "GEMINI.md",
    ".agents/rules/gemini-execution-rigor.md",
    "documentation/operations/agent-governance-procedures.md",
    "documentation/operations/COMMIT_REVIEW_PROTOCOL.md",
  ];
  for (const source of instructionSources) {
    const content = readIfPresent(view, source);
    if (!content) continue;
    for (const [index, line] of content.split(/\r?\n/).entries()) {
      for (const match of line.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
        const rawTarget = match[1].replace(/^<|>$/g, "");
        if (/^(?:https?:|mailto:|data:)/i.test(rawTarget) || rawTarget.startsWith("#")) continue;
        const target = rawTarget.split(/[?#]/, 1)[0].replaceAll("\\", "/");
        const resolved = target.startsWith("/")
          ? target.slice(1)
          : path.posix.normalize(path.posix.join(path.posix.dirname(source), target));
        if (resolved === ".." || resolved.startsWith("../") || !view.exists(resolved)) {
          findings.push(`${source}:${index + 1}: unresolved instruction reference ${rawTarget}.`);
        }
      }
    }
  }
}

function validateMarkers(view, findings) {
  for (const [relativePath, markers] of requiredMarkers) {
    const content = readIfPresent(view, relativePath);
    if (!content) {
      continue;
    }

    const supportingDetail = relativePath === "AGENTS.md"
      ? readIfPresent(view, "documentation/operations/agent-governance-procedures.md") ?? ""
      : "";
    const normalizedContent = `${content} ${supportingDetail}`.replace(/\s+/g, " ").toLocaleLowerCase("fr-FR");
    for (const marker of markers) {
      if (!normalizedContent.includes(marker.toLocaleLowerCase("fr-FR"))) {
        findings.push(
          `${relativePath}: missing structural invariant marker \`${marker}\`. Keep the rule at this boundary.`,
        );
      }
    }
  }

  const rootContent = readIfPresent(view, "AGENTS.md");
  if (rootContent) {
    for (const heading of rootForbiddenHeadings) {
      if (rootContent.includes(heading)) {
        findings.push(
          `AGENTS.md retains local-only rule heading \`${heading}\`. Move it to the scoped AGENTS.md and leave a pointer if needed.`,
        );
      }
    }
  }

  validateCurrentCoordinatorDoctrine(view, findings);
  validateCurrentWorkflowDoctrine(view, findings);
  validateProgressiveInstructionRouting(view, findings);

  const supabaseContent = readIfPresent(view, "apps/web/supabase/AGENTS.md");
  if (supabaseContent && /(?<!apps\/web\/)supabase\/migrations\//.test(supabaseContent)) {
    findings.push(
      "apps/web/supabase/AGENTS.md: references a non-canonical root-level Supabase migration path.",
    );
  }

  const mobileContent = readIfPresent(view, "apps/mobile/AGENTS.md");
  if (mobileContent) {
    for (const [index, line] of mobileContent.split(/\r?\n/).entries()) {
      if (/(Supabase Auth|identité anonyme)/i.test(line) && !/(ne pas|aucune|jamais|réintroduire|historique)/i.test(line)) {
        findings.push(
          `apps/mobile/AGENTS.md:${index + 1}: legacy Supabase/anonyme identity must be explicitly rejected or marked historical.`,
        );
      }
    }
  }
}

export function validateAgentGovernance(repoRoot = process.cwd(), { view = null, candidateInspection = null } = {}) {
  const findings = [];
  const repositoryView = view ?? createRepositoryView({ root: repoRoot });
  const inspection = candidateInspection ?? inspectCandidateArtifactManifests(repoRoot, { view: repositoryView });
  findings.push(...inspection.findings);
  validateCanonicalFiles(repositoryView, findings);
  validateAgentLocations(repositoryView, findings);
  const { directories } = walk(repositoryView);
  validateMigrationTrees(findings, directories);
  validateMarkers(repositoryView, findings);
  return [...new Set(findings)].sort((left, right) => left.localeCompare(right, "en"));
}

function main() {
  const ref = parseRepositoryRef();
  const repositoryView = createRepositoryView({ root: process.cwd(), ref });
  const candidateInspection = inspectCandidateArtifactManifests(process.cwd(), { view: repositoryView });
  const findings = validateAgentGovernance(process.cwd(), { view: repositoryView, candidateInspection });
  if (findings.length > 0) {
    console.error("AGENTS governance check failed.");
    console.error("Expected canonical hierarchy: root → application → specialized boundary.");
    console.error("Corrective action: add the missing canonical file, remove the concurrent boundary, or move the rule to its scoped owner.");
    for (const finding of findings) {
      console.error(`- ${finding}`);
    }
    process.exit(1);
  }

  console.log(`AGENTS governance check passed (${canonicalAgentFiles.length} canonical files${ref ? ` for ref ${ref}` : ""}; no concurrent boundaries or second migration tree).`);
  for (const candidate of candidateInspection.candidates) {
    const details = Array.isArray(candidate.details) ? candidate.details : [candidate.details];
    console.log(`CANDIDATE ${candidate.status}: ${candidate.file}${details.filter(Boolean).length ? ` — ${details.filter(Boolean).join("; ")}` : ""}`);
  }
}

const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (fileURLToPath(import.meta.url) === invokedFile) {
  main();
}
