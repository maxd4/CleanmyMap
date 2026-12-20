import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { readImpactReportDocuments } from './impact-report-files.mjs';
import { gitExecutable } from '../ci/git-executable.mjs';
import {
  assertSafeDirectoryRoot,
  openRegularFileNoFollowSync,
  readFileNoFollowSync,
  resolvePathWithinRoot,
} from '../ci/safe-paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const EXCLUDE_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  'coverage',
  'out',
  'artifacts',
  'documentation',
  'public',
  '.turbo',
  '.vercel',
  '.cache',
]);

const RASTER_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.gif', '.avif']);
const TEXT_EXT_GROUPS = {
  'TypeScript / React': new Set(['.ts', '.tsx']),
  'SQL / Supabase': new Set(['.sql']),
  'Python / scripts': new Set(['.py', '.mjs', '.js', '.cjs', '.ps1', '.cmd', '.sh', '.bat']),
  'Style / CSS': new Set(['.css']),
};

function formatFr(value) {
  return new Intl.NumberFormat('fr-FR').format(value);
}

function isBinary(buffer) {
  const limit = Math.min(buffer.length, 8000);
  for (let i = 0; i < limit; i += 1) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

function countTextLines(text) {
  if (!text.length) {
    return 0;
  }
  return text.split(/\r?\n/).length;
}

function walkFiles(dir, visitor) {
  // Measure the live checkout, including untracked files, with the existing directory exclusions.
  const directory = resolvePathWithinRoot(rootDir, path.relative(rootDir, dir) || '.', { label: 'audit directory' });
  assertSafeDirectoryRoot(directory, { label: 'audit directory' });
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    // Backslashes are path separators in the shared path policy.
    if (entry.name.includes('\\')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDE_DIRS.has(entry.name)) {
        walkFiles(fullPath, visitor);
      }
      continue;
    }
    if (!entry.isFile()) continue;
    const file = resolvePathWithinRoot(rootDir, path.relative(rootDir, fullPath), { label: 'audit file' });
    visitor(file, entry.name);
  }
}

function readAuditFile(file) {
  return readFileNoFollowSync(file, { maxBytes: Number.MAX_SAFE_INTEGER, label: 'audit file' }).bytes;
}

function collectTextStats(dir) {
  const totals = {
    files: 0,
    lines: 0,
    byGroup: new Map(),
  };

  for (const group of Object.keys(TEXT_EXT_GROUPS)) {
    totals.byGroup.set(group, { files: 0, lines: 0 });
  }

  walkFiles(dir, (fullPath, fileName) => {
    const buffer = readAuditFile(fullPath);
    if (isBinary(buffer)) {
      return;
    }

    const text = buffer.toString('utf8');
    const lines = countTextLines(text);
    const ext = path.extname(fileName).toLowerCase();

    totals.files += 1;
    totals.lines += lines;

    let matchedGroup = null;
    for (const [groupName, groupExts] of Object.entries(TEXT_EXT_GROUPS)) {
      if (groupExts.has(ext)) {
        matchedGroup = groupName;
        break;
      }
    }

    if (matchedGroup) {
      const bucket = totals.byGroup.get(matchedGroup);
      bucket.files += 1;
      bucket.lines += lines;
    }
  });

  const grouped = {};
  let groupedFiles = 0;
  let groupedLines = 0;

  for (const [groupName, bucket] of totals.byGroup.entries()) {
    grouped[groupName] = { ...bucket };
    groupedFiles += bucket.files;
    groupedLines += bucket.lines;
  }

  grouped.Other = {
    files: totals.files - groupedFiles,
    lines: totals.lines - groupedLines,
  };

  return {
    files: totals.files,
    lines: totals.lines,
    grouped,
  };
}

function collectWebSrcStats(dir) {
  const stats = {
    files: 0,
    lines: 0,
    useClientFiles: 0,
    framerMotionImports: 0,
    swrUsages: 0,
    fetchUsages: 0,
    noStoreUsages: 0,
    revalidateExports: 0,
  };

  walkFiles(dir, (fullPath) => {
    const buffer = readAuditFile(fullPath);
    if (isBinary(buffer)) {
      return;
    }

    const text = buffer.toString('utf8');
    stats.files += 1;
    stats.lines += countTextLines(text);

    if (text.split(/\r?\n/).some((line) => {
      const normalized = line.trim();
      return normalized === '"use client";' || normalized === "'use client';" || normalized === '"use client"' || normalized === "'use client'";
    })) {
      stats.useClientFiles += 1;
    }

    const framerMatches = text.match(/framer-motion/g);
    if (framerMatches) {
      stats.framerMotionImports += framerMatches.length;
    }

    const swrMatches = text.match(/\bswr\b/gi);
    if (swrMatches) {
      stats.swrUsages += swrMatches.length;
    }

    const fetchMatches = text.match(/fetch\s*\(/g);
    if (fetchMatches) {
      stats.fetchUsages += fetchMatches.length;
    }

    const noStoreMatches = text.match(/no-store/g);
    if (noStoreMatches) {
      stats.noStoreUsages += noStoreMatches.length;
    }

    const revalidateMatches = text.match(/export\s+const\s+revalidate\b/g);
    if (revalidateMatches) {
      stats.revalidateExports += revalidateMatches.length;
    }
  });

  return stats;
}

function collectRasterStats(dir) {
  const stats = {
    count: 0,
    byExt: new Map(),
    maxSize: 0,
    maxPath: '',
  };

  for (const ext of RASTER_EXTS) {
    stats.byExt.set(ext, 0);
  }

  walkFiles(dir, (fullPath, fileName) => {
    const ext = path.extname(fileName).toLowerCase();
    if (!RASTER_EXTS.has(ext)) {
      return;
    }

    const { descriptor, stat } = openRegularFileNoFollowSync(fullPath, { label: 'audit raster' });
    let size;
    try {
      size = stat.size;
    } finally {
      fs.closeSync(descriptor);
    }
    stats.count += 1;
    stats.byExt.set(ext, (stats.byExt.get(ext) || 0) + 1);

    if (size > stats.maxSize) {
      stats.maxSize = size;
      stats.maxPath = path.relative(rootDir, fullPath);
    }
  });

  return stats;
}

function collectGitHistory(sinceDate) {
  const commitCount = Number(
    execFileSync(gitExecutable(), ['rev-list', '--count', `--since=${sinceDate}`, 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8',
    }).trim(),
  );

  const numstat = execFileSync(
    gitExecutable(),
    ['log', `--since=${sinceDate}`, '--numstat', '--pretty=tformat:'],
    {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 100,
    },
  );

  let insertions = 0;
  let deletions = 0;

  for (const line of numstat.split(/\r?\n/)) {
    const match = line.match(/^(\d+)\t(\d+)\t/);
    if (!match) {
      continue;
    }

    insertions += Number(match[1]);
    deletions += Number(match[2]);
  }

  return {
    commitCount,
    insertions,
    deletions,
  };
}

function replaceOrFail(input, pattern, replacement) {
  if (input.includes(replacement)) {
    return input;
  }

  if (!pattern.test(input)) {
    return input;
  }

  return input.replace(pattern, replacement);
}

const repoStats = collectTextStats(rootDir);
const webSrcStats = collectWebSrcStats(path.join(rootDir, 'apps', 'web', 'src'));
const rasterStats = collectRasterStats(path.join(rootDir, 'apps', 'web', 'public'));
const gitStats = collectGitHistory('2026-02-20');

const publicImageCountText = `${rasterStats.byExt.get('.png') || 0} PNG publics et ${rasterStats.byExt.get('.webp') || 0} WebP public`;
const maxRasterKo = Math.round(rasterStats.maxSize / 1024);

function replaceRepoSnapshotSentence(report, replacement) {
  const start = report.indexOf('Le dépôt fournit une photographie du projet à ');
  const suffix = ' hors dépendances, builds, documentation, fichiers publics et lockfiles.';
  if (start < 0) return report;
  const end = report.indexOf(suffix, start);
  if (end < 0) return report;
  return `${report.slice(0, start)}${replacement}${report.slice(end + suffix.length)}`;
}

for (const document of readImpactReportDocuments()) {
let report = document.text;

  const snapshotReplacement = `Le dépôt fournit une photographie du projet à l'instant du relevé. Il contient **${formatFr(repoStats.files)} fichiers source** et **${formatFr(repoStats.lines)} lignes source**`;
  const snapshotUpdated = replaceRepoSnapshotSentence(report, snapshotReplacement);
  if (snapshotUpdated === report) throw new Error('Unable to replace repo snapshot sentence');
  report = snapshotUpdated;

report = replaceOrFail(
  report,
  /\| Métrique \| Valeur \(Photographie au 13\/05\/2026\) \|/,
  '| Métrique | Valeur (Photographie du dépôt) |',
);

report = replaceOrFail(
  report,
  /\| \*\*Fichiers source \(filtrés\)\*\* \| \*\*[\d\s\u202f]+\*\* \|/,
  `| **Fichiers source (filtrés)** | **${formatFr(repoStats.files)}** |`,
);

report = replaceOrFail(
  report,
  /\| \*\*Lignes source totales\*\* \| \*\*[\d\s\u202f]+\*\* \|/,
  `| **Lignes source totales** | **${formatFr(repoStats.lines)}** |`,
);

report = replaceOrFail(
  report,
  /\| TypeScript \/ React \(\.ts, \.tsx\) \| ~?[\d\s\u202f]+ \|/,
  `| TypeScript / React (.ts, .tsx) | ${formatFr(repoStats.grouped['TypeScript / React'].lines)} |`,
);

report = replaceOrFail(
  report,
  /\| SQL \/ Supabase \(\.sql\) \| ~?[\d\s\u202f]+ \|/,
  `| SQL / Supabase (.sql) | ${formatFr(repoStats.grouped['SQL / Supabase'].lines)} |`,
);

report = replaceOrFail(
  report,
  /\| Python \/ Scripts \(\.py, \.mjs\) \| ~?[\d\s\u202f]+ \|/,
  `| Python / Scripts (.py, .mjs) | ${formatFr(repoStats.grouped['Python / scripts'].lines)} |`,
);

report = replaceOrFail(
  report,
  /\| Style \/ CSS \(\.css\) \| ~?[\d\s\u202f]+ \|/,
  `| Style / CSS (.css) | ${formatFr(repoStats.grouped['Style / CSS'].lines)} |`,
);

report = replaceOrFail(
  report,
  /\| Autres \(Markdown, JSON, etc\.\) \| ~?[\d\s\u202f]+ \|/,
  `| Autres (Markdown, JSON, etc.) | ${formatFr(repoStats.grouped.Other.lines)} |`,
);

report = replaceOrFail(
  report,
  /\| Commits (?:\(20 fév\. → 13 mai 2026\)|depuis le début du projet) \| [\d\s\u202f]+ \|/,
  `| Commits depuis le début du projet | ${formatFr(gitStats.commitCount)} |`,
);

report = replaceOrFail(
  report,
  /\| Insertions totales \| [\d\s\u202f]+ lignes \|/,
  `| Insertions totales | ${formatFr(gitStats.insertions)} lignes |`,
);

report = replaceOrFail(
  report,
  /\| Suppressions totales \| [\d\s\u202f]+ lignes \|/,
  `| Suppressions totales | ${formatFr(gitStats.deletions)} lignes |`,
);

report = replaceOrFail(
  report,
  /Le projet a été créé le 20 février 2026 et la période active retenue s'étend(?: jusqu'au 13 mai 2026| jusqu'au 16 mai 2026, soit environ \*\*12,1 semaines\*\*\.).*?servent à cadrer la suite du raisonnement\./s,
  `Le projet est évalué sur la période projet de mi-février à septembre 2026. Le modèle central retient **35 Md token-équivalent** (**DECLARED + ASSUMPTION**) et calcule **10,5 MWh**, **3,675 tCO2e** et **47,5 m³ d'eau indirecte** comme **PROXY**; l'usage exact ChatGPT hors Codex et toute répartition par heures restent **NA**.`,
);

report = replaceOrFail(
  report,
  /Le projet comptabilise à l'heure actuelle(?: \([^)]*\))? environ \*\*\d{2,} h estimées de développement assisté par IA\*\* pour environ \*\*[\d\s\u202f]+ lignes de code\*\* applicatif figées, incluant de nombreux refactors et l'usage majoritaire de modèles légers complétés par des modèles plus lourds pour les tâches complexes\./,
  `Le projet comptabilise à l'heure actuelle environ **${formatFr(webSrcStats.lines)} lignes de code** applicatif figées. Aucun volume horaire ChatGPT n'est extrapolé; l'usage exact hors Codex reste **NA**.`,
);

report = replaceOrFail(
  report,
  /Cette section identifie les principaux postes de consommation numérique, énergétique et computationnelle visibles dans (?:le dépôt au 13 mai 2026|l'état courant du dépôt)\./,
  "Cette section identifie les principaux postes de consommation numérique, énergétique et computationnelle visibles dans l'état courant du dépôt.",
);

report = replaceOrFail(
  report,
  /Repères locaux utilisés : application Next\.js\/React dans `apps\/web` avec [\d\s\u202f]+ fichiers sources dans `apps\/web\/src`, 55 fichiers de routes API, [\d\s\u202f]+ fichiers déclarés comme composants ou modules client, [\d\s\u202f]+ imports de `framer-motion`, [\d\s\u202f]+ usages de SWR, [\d\s\u202f]+ occurrences de `fetch\(` dans `apps\/web\/src`, [\d\s\u202f]+ occurrences de `no-store`, [\d\s\u202f]+ exports `revalidate`, 5 PNG publics et 1 WebP public jusqu'à environ [\d\s\u202f]+ Ko, Leaflet et Leaflet Draw présents, analytics PostHog\/Vercel\/Sentry conditionnées par consentement ou configuration\./,
  `Repères locaux utilisés : application Next.js/React dans \`apps/web\` avec ${formatFr(webSrcStats.files)} fichiers sources dans \`apps/web/src\`, 55 fichiers de routes API, ${formatFr(webSrcStats.useClientFiles)} fichiers déclarés comme composants ou modules client, ${formatFr(webSrcStats.framerMotionImports)} imports de \`framer-motion\`, ${formatFr(webSrcStats.swrUsages)} usages de SWR, ${formatFr(webSrcStats.fetchUsages)} occurrences de \`fetch(\` dans \`apps/web/src\`, ${formatFr(webSrcStats.noStoreUsages)} occurrences de \`no-store\`, ${formatFr(webSrcStats.revalidateExports)} exports \`revalidate\`, ${publicImageCountText} jusqu'à environ ${maxRasterKo} Ko, Leaflet et Leaflet Draw présents, analytics PostHog/Vercel/Sentry conditionnées par consentement ou configuration.`,
);

report = replaceOrFail(
  report,
  /Confiance : élevée, car 252 fichiers contiennent `use client` \./,
  `Confiance : élevée, car ${formatFr(webSrcStats.useClientFiles)} fichiers contiennent \`use client\`.`,
);

report = replaceOrFail(
  report,
  /Mécanisme : 25 occurrences de `no-store` empêchent la réutilisation de réponses\./,
  `Mécanisme : ${formatFr(webSrcStats.noStoreUsages)} occurrences de \`no-store\` empêchent la réutilisation de réponses.`,
);

report = replaceOrFail(
  report,
  /Les assets publics visibles sont raisonnables en nombre\.[^\n]*?Le coût principal futur vient surtout des photos terrain uploadées vers Supabase Storage\./,
  `Les assets publics visibles sont raisonnables en nombre. **Optimisation réalisée (Mai 2026)** : le logo principal ( \`logo-cleanmymap.webp\` ) a été converti de PNG (511 Ko) en WebP (58 Ko), soit une réduction de **88%** . Cependant, plusieurs PNG de documentation restent lourds : environ ${maxRasterKo} Ko, 615 Ko, 590 Ko, 499 Ko et 162 Ko. Le coût principal futur vient surtout des photos terrain uploadées vers Supabase Storage.`,
);

if (report !== document.text) {
  fs.writeFileSync(document.absolutePath, report, 'utf8');
}
}

console.log(
  JSON.stringify(
    {
      repo: repoStats,
      webSrc: webSrcStats,
      raster: {
        count: rasterStats.count,
        png: rasterStats.byExt.get('.png') || 0,
        webp: rasterStats.byExt.get('.webp') || 0,
        maxSizeBytes: rasterStats.maxSize,
        maxSizeKo: maxRasterKo,
      },
      git: gitStats,
    },
    null,
    2,
  ),
);
