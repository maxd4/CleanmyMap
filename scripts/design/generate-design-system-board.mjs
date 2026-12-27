#!/usr/bin/env node

import fs from "node:fs/promises";
import { watch } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { buildArchitectureImportGraph } from "../reports/generate-architecture-import-graph.mjs";
import { SOURCE_FILES, readText, writeText, parseLiteral, parseNavigationProfileSpaceMap, parseExportedStringConstants, extractCssVars, hexToRgb, mixHex, gradientBetween, listComponentFiles, renderScript, buildComponentHighlights, formatItemMeta, buildSourceSummary, resolveCssBundle, collectUiAndHooksMetadata } from "./design-system-board-source.mjs";
export { parseLiteral, parseNavigationProfileSpaceMap, collectUiAndHooksMetadata } from "./design-system-board-source.mjs";


const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "../..");
const DOCS_DIR = path.join(ROOT_DIR, "documentation");
const BOARD_DIR = path.join(DOCS_DIR, "design-system", "generated", "board");

const STATIC_BOARD_HTML = path.join(BOARD_DIR, "design-system-board.html");
const DYNAMIC_BOARD_HTML = path.join(BOARD_DIR, "design-system-board.dynamic.html");
const BOARD_DATA_JSON = path.join(BOARD_DIR, "design-system-board.data.json");


const WATCH_ARGS = new Set(process.argv.slice(2));

export async function buildData({ sourceFiles = SOURCE_FILES, listFiles = listComponentFiles, now = () => new Date().toISOString(), graph = undefined } = {}) {
  const [
    globalsCss,
    tokensCss,
    blockAccentsSource,
    navigationSource,
    accueilPilotageRoutesSource,
    sectionsConfigSource,
    uiFiles,
    navigationFiles,
  ] = await Promise.all([
    readText(sourceFiles.globalsCss),
    sourceFiles.tokensCss ? readText(sourceFiles.tokensCss) : Promise.resolve(""),
    readText(sourceFiles.blockAccents),
    readText(sourceFiles.navigation),
    readText(sourceFiles.accueilPilotageRoutes),
    readText(sourceFiles.sectionsConfig),
    listFiles(sourceFiles.uiComponentsDir),
    listFiles(sourceFiles.navigationComponentsDir),
  ]);

  const bundledCss = `${await resolveCssBundle(sourceFiles.globalsCss, globalsCss)}\n${tokensCss}`;
  const rootVars = extractCssVars(bundledCss, ":root");
  const darkVars = extractCssVars(bundledCss, 'html[data-theme="dark"]');
  const themeVars = extractCssVars(bundledCss, "@theme inline");

  const blockAccentMap = parseLiteral(blockAccentsSource, "const BLOCK_ACCENT_MAP", "{");
  const accentTokens = parseLiteral(blockAccentsSource, "const ACCENT_TOKENS", "{");
  const accentRgb = {
    amber: "245 158 11",
    emerald: "16 185 129",
    sky: "14 165 233",
    red: "244 63 94",
    yellow: "234 179 8",
    indigo: "99 102 241",
    pink: "236 72 153",
    slate: "100 116 139",
  };
  const spaceDefinitions = parseLiteral(navigationSource, "const SPACE_DEFINITIONS", "{");
  const fixedSpaceOrder = parseLiteral(navigationSource, "const FIXED_SPACE_ORDER", "[");
  const parcoursSpaceMap = parseNavigationProfileSpaceMap(navigationSource);

  const rubriqueCategories = parseLiteral(sectionsConfigSource, "export const RUBRIQUE_CATEGORIES", "[");
  const routeConstants = parseExportedStringConstants(accueilPilotageRoutesSource);
  const rubriqueRegistry = parseLiteral(
    sectionsConfigSource,
    "export const RUBRIQUE_REGISTRY",
    "[",
    routeConstants,
  );

  const rubriqueById = new Map(rubriqueRegistry.map((item) => [item.id, item]));
  const categoryById = new Map(rubriqueCategories.map((item) => [item.id, item]));
  const profileKey = "benevole";
  const profileSpaceMap = parcoursSpaceMap[profileKey] ?? {};
  const visibleSpaceIds = fixedSpaceOrder.filter((spaceId) => {
    const routes = profileSpaceMap[spaceId];
    return Array.isArray(routes) && routes.length > 0;
  });
  const hiddenSpaceIds = fixedSpaceOrder.filter((spaceId) => !visibleSpaceIds.includes(spaceId));

  const palette = [
    {
      name: "Background",
      token: "--background",
      value: rootVars["--background"],
      use: "Canvas général",
      tone: gradientBetween(rootVars["--background"], rootVars["--bg-muted"] ?? "#f5f5f4"),
    },
    {
      name: "Foreground",
      token: "--foreground",
      value: rootVars["--foreground"],
      use: "Texte principal",
      tone: gradientBetween(darkVars["--foreground"] ?? rootVars["--foreground"], rootVars["--foreground"]),
    },
    {
      name: "Accent primaire",
      token: "--accent-primary",
      value: rootVars["--accent-primary"],
      use: "Actions / succès",
      tone: gradientBetween(mixHex(rootVars["--accent-primary"], "#ffffff", 0.72), rootVars["--accent-primary"]),
    },
    {
      name: "Accent vibrant",
      token: "--accent-vibrant",
      value: rootVars["--accent-vibrant"],
      use: "Liens / focus",
      tone: gradientBetween(mixHex(rootVars["--accent-vibrant"], "#ffffff", 0.62), rootVars["--accent-vibrant"]),
    },
    {
      name: "Surface élevée",
      token: "--bg-elevated",
      value: rootVars["--bg-elevated"],
      use: "Cartes / panneaux",
      tone: gradientBetween(rootVars["--bg-elevated"], rootVars["--bg-muted"] ?? "#f5f5f4"),
    },
    {
      name: "Surface douce",
      token: "--bg-muted",
      value: rootVars["--bg-muted"],
      use: "Blocs secondaires",
      tone: gradientBetween(rootVars["--bg-muted"], mixHex(rootVars["--bg-muted"], "#ffffff", 0.22)),
    },
    {
      name: "Bordure par défaut",
      token: "--border-default",
      value: rootVars["--border-default"],
      use: "Contours subtils",
      tone: "linear-gradient(180deg, rgba(15,23,42,.10), rgba(15,23,42,.04))",
    },
    {
      name: "Focus ring",
      token: "--focus-ring",
      value: rootVars["--focus-ring"],
      use: "Focus clavier",
      tone: "linear-gradient(180deg, rgba(16,185,129,.34), rgba(56,189,248,.20))",
    },
  ];

  const blocks = visibleSpaceIds.map((spaceId) => {
    const space = spaceDefinitions[spaceId];
    const accent = blockAccentMap[spaceId];
    const tokens = accentTokens[accent];
    const routeIds = profileSpaceMap[spaceId] ?? [];
    const items = routeIds
      .map((routeId) => rubriqueById.get(routeId))
      .filter(Boolean)
      .map((rubrique) => ({
        label: rubrique.label.fr,
        route: rubrique.route,
        sourceCategory: categoryById.get(rubrique.categoryId)?.label?.fr ?? rubrique.categoryId,
        exposedBlock: space.label.fr,
        meta: formatItemMeta(
          categoryById.get(rubrique.categoryId)?.label?.fr ?? rubrique.categoryId,
          space.label.fr
        ),
      }));

    return {
      id: spaceId,
      name: space.label.fr,
      code: spaceId,
      icon: space.icon,
      rgb: accentRgb[accent] ?? "148 163 184",
      gradient: tokens.gradientDeep
        ? accentGradientFromTokens(tokens.gradientDeep)
        : accentGradientFromColor(tokens.light ?? "#f5f5f4", tokens.dark ?? "#cbd5e1"),
      gradientDeep: tokens.gradientDeep,
      surface: tokens.surface,
      surfaceMuted: tokens.surfaceMuted,
      borderStrong: tokens.borderStrong,
      summary: items.slice(0, 4).map((item) => item.label).join(", "),
      items,
    };
  });

  function accentGradientFromColor(light, dark) {
    return `linear-gradient(180deg, ${light}, ${dark})`;
  }

  function accentGradientFromTokens(tokenGradientDeep) {
    const gradientStops = {
      from: tokenGradientDeep.replace(/^from-/, "").split(" via-")[0],
      via: tokenGradientDeep.includes(" via-") ? tokenGradientDeep.split(" via-")[1].split(" to-")[0] : null,
      to: tokenGradientDeep.includes(" to-") ? tokenGradientDeep.split(" to-")[1] : null,
    };
    const from = gradientStops.from?.replace(/^\[|\]$/g, "") ?? "#f5f5f4";
    const via = gradientStops.via?.replace(/^\[|\]$/g, "") ?? from;
    const to = gradientStops.to?.replace(/^\[|\]$/g, "") ?? via;
    return `linear-gradient(180deg, ${from}, ${via} 58%, ${to})`;
  }

  const tokenGroups = [
    {
      name: "Palette de base",
      items: [
        ["--background", rootVars["--background"]],
        ["--foreground", rootVars["--foreground"]],
        ["--accent-primary", rootVars["--accent-primary"]],
        ["--accent-vibrant", rootVars["--accent-vibrant"]],
      ],
    },
    {
      name: "Surfaces",
      items: [
        ["--bg-canvas", rootVars["--background"]],
        ["--bg-elevated", rootVars["--bg-elevated"]],
        ["--bg-muted", rootVars["--bg-muted"]],
        ["--glass-bg", themeVars["--glass-bg"]],
      ],
    },
    {
      name: "Bords et focus",
      items: [
        ["--border-default", rootVars["--border-default"]],
        ["--border-strong", rootVars["--border-strong"]],
        ["--focus-ring", rootVars["--focus-ring"]],
        ["--glass-border", themeVars["--glass-border"]],
      ],
    },
    {
      name: "Ombres et profondeur",
      items: [
        ["--shadow-premium", themeVars["--shadow-premium"]],
        ["--shadow-vibrant", themeVars["--shadow-vibrant"]],
        ["--shadow-soft", themeVars["--shadow-soft"]],
        ["--shadow-elevated", themeVars["--shadow-elevated"]],
      ],
    },
    {
      name: "Rayons",
      items: [
        ["--radius-sm", rootVars["--radius-sm"]],
        ["--radius-md", rootVars["--radius-md"]],
        ["--radius-lg", rootVars["--radius-lg"]],
        ["--radius-full", rootVars["--radius-full"]],
      ],
    },
    {
      name: "Typographie",
      items: [
        ["--font-display", rootVars["--font-display"] ?? "system-ui"],
        ["--font-base", rootVars["--font-base"]],
        ["--text-h1", rootVars["--text-h1"]],
        ["--text-body", rootVars["--text-body"]],
      ],
    },
  ];

  const effects = [
    {
      title: "Blur",
      code: themeVars["--glass-blur"],
      text: "Flou léger pour détacher un calque d'information.",
      style: `background:
        linear-gradient(135deg, rgba(255,255,255,.78), rgba(15,23,42,.08)),
        repeating-linear-gradient(45deg, rgba(15,23,42,.12) 0 12px, rgba(255,255,255,.40) 12px 24px);
        backdrop-filter: blur(16px);`,
    },
    {
      title: "Backdrop blur",
      code: "backdrop-blur-xl",
      text: "Le fond reste lisible, la surface gagne en profondeur.",
      style: `background:
        radial-gradient(circle at 20% 20%, rgba(56,189,248,.26), transparent 32%),
        radial-gradient(circle at 78% 72%, rgba(16,185,129,.22), transparent 30%),
        linear-gradient(135deg, rgba(8, 15, 26, .88), rgba(15, 23, 42, .78));
        backdrop-filter: blur(20px);`,
    },
    {
      title: "Glow",
      code: "focal + ambient",
      text: "Deux couches: un cœur proche et un halo large.",
      style: `background:
        radial-gradient(circle at 30% 26%, rgba(16,185,129,.98), rgba(16,185,129,.28) 36%, transparent 58%),
        radial-gradient(circle at 72% 68%, rgba(56,189,248,.88), rgba(56,189,248,.24) 30%, transparent 58%),
        linear-gradient(135deg, rgba(4, 11, 24, .92), rgba(15, 23, 42, .88));
        box-shadow: ${themeVars["--shadow-vibrant"]};`,
    },
    {
      title: "Gradients",
      code: "180deg / 3 stops",
      text: "Dégradés directionnels de l'accent vers une teinte plus profonde.",
      style: `background: linear-gradient(135deg, ${rootVars["--accent-primary"]}, ${rootVars["--accent-vibrant"]});`,
    },
    {
      title: "Ombres",
      code: "soft + elevated",
      text: "Système doux, jamais massif ni trop contrasté.",
      style: `background:
        linear-gradient(180deg, rgba(255,255,255,.96), rgba(244,245,247,.92));
        box-shadow: ${themeVars["--shadow-soft"]}, 0 0 0 1px rgba(15,23,42,.06);`,
    },
    {
      title: "Glassmorphism",
      code: "surface premium",
      text: "Contours subtils, transparence contrôlée et blur contenu.",
      style: `background:
        linear-gradient(135deg, rgba(255,255,255,.82), rgba(255,255,255,.42)),
        radial-gradient(circle at 24% 18%, rgba(255,255,255,.72), transparent 24%);
        border: 1px solid ${themeVars["--glass-border"]};
        backdrop-filter: ${themeVars["--glass-blur"]};`,
    },
  ];

  let importGraph = graph ?? null;
  if (importGraph === null && sourceFiles === SOURCE_FILES) {
    try {
      importGraph = buildArchitectureImportGraph({ source: "worktree", root: ROOT_DIR });
    } catch {
      importGraph = null;
    }
  }

  const coreHighlightFiles = buildComponentHighlights(uiFiles, navigationFiles);
  const uiAndHooks = await collectUiAndHooksMetadata({
    uiFiles,
    navigationFiles,
    graph: importGraph,
  });

  return {
    generatedAt: now(),
    stats: {
      tokens: palette.length,
      blocks: blocks.length,
      effects: effects.length,
      ui: coreHighlightFiles.length,
      hooks: uiAndHooks.hooks.length,
      visibleBlockIds: visibleSpaceIds,
      hiddenBlockIds: hiddenSpaceIds,
    },
    sources: {
      list: buildSourceSummary(),
      uiFiles,
      navigationFiles,
      coreHighlightFiles,
      profile: profileKey,
      provenance: (() => {
        const graphVerified = Boolean(
          importGraph?.provenance?.verified === true &&
          importGraph?.provenance?.measuredSource === "git",
        );
        return {
          verified: graphVerified,
          measuredContent: "worktree",
          referenceGitSha: importGraph?.gitSha ?? null,
          consumerGraph: importGraph
            ? {
                report: "architecture-import-graph",
                verified: graphVerified,
                measuredSource: importGraph.provenance?.measuredSource ?? "filesystem",
                gitSha: graphVerified ? importGraph.gitSha : null,
                referenceGitSha: importGraph.gitSha ?? null,
              }
            : null,
        };
      })(),
    },
    palette,
    blocks,
    tokenGroups,
    effects,
    uiCatalog: uiAndHooks.uiCatalog,
    hooks: uiAndHooks.hooks,
  };
}

function buildDynamicHtml(templateHtml, data) {
  const sourceList = data.sources.list.join(" / ");
  let html = templateHtml;

  html = html.replace(
    /<title>.*?<\/title>/s,
    "<title>CleanMyMap - Planche visuelle du design system (dynamique)</title>"
  );

  html = html.replace(
    /<div class="chip"><strong>Sources<\/strong>.*?<\/div>/s,
    `<div class="chip"><strong>Sources</strong> ${sourceList}</div>`
  );

  html = html.replace(
    /(<div class="k">Tokens<\/div>\s*<div class="v">)([^<]+)(<\/div>)/s,
    `$1${data.stats.tokens}$3`
  );
  html = html.replace(
    /(<div class="k">Blocs<\/div>\s*<div class="v">)([^<]+)(<\/div>)/s,
    `$1${data.stats.blocks}$3`
  );
  html = html.replace(
    /(<div class="k">Effets<\/div>\s*<div class="v">)([^<]+)(<\/div>)/s,
    `$1${data.stats.effects}$3`
  );
  html = html.replace(
    /(<div class="k">UI<\/div>\s*<div class="v">)([^<]+)(<\/div>)/s,
    `$1${data.stats.ui}$3`
  );

  html = html.replace(
    /<div class="d">\s*La planche reste autonome, lisible à grande largeur et alignée avec les fichiers sources du dépôt\.[\s\S]*?<\/div>/s,
    `<div class="d">
            La planche reste autonome, lisible à grande largeur et alignée avec les fichiers sources du dépôt.
            La copie dynamique est régénérée à partir des mêmes sources canoniques et reste exportable en PNG.
          </div>`
  );

  const scriptStart = html.lastIndexOf("<script>");
  const scriptEnd = html.lastIndexOf("</script>");
  if (scriptStart === -1 || scriptEnd === -1 || scriptEnd <= scriptStart) {
    throw new Error("Unable to find terminal script block in board template.");
  }

  const nextScript = `  <script>
${renderScript(data)}
  </script>`;

  return `${html.slice(0, scriptStart)}${nextScript}${html.slice(scriptEnd + "</script>".length)}`;
}

export async function generate({ boardDir = BOARD_DIR, sourceFiles = SOURCE_FILES, listFiles = listComponentFiles, now } = {}) {
  const data = await buildData({ sourceFiles, listFiles, now });
  const dataJsonPath = path.join(boardDir, path.basename(BOARD_DATA_JSON));
  const staticBoardHtmlPath = path.join(boardDir, path.basename(STATIC_BOARD_HTML));
  const dynamicBoardHtmlPath = path.join(boardDir, path.basename(DYNAMIC_BOARD_HTML));
  await fs.mkdir(boardDir, { recursive: true });
  await writeText(dataJsonPath, `${JSON.stringify(data, null, 2)}\n`);

  const templateHtml = await readText(staticBoardHtmlPath);
  const dynamicHtml = buildDynamicHtml(templateHtml, data);
  await writeText(dynamicBoardHtmlPath, dynamicHtml);

  console.log(`Generated ${path.relative(ROOT_DIR, dynamicBoardHtmlPath)} and ${path.relative(ROOT_DIR, dataJsonPath)}`);
  return { data, dataJsonPath, dynamicBoardHtmlPath };
}

export async function watchAndRegenerate({ generateImpl = generate, watchImpl = watch, watchedPaths = [
  SOURCE_FILES.globalsCss,
  SOURCE_FILES.tokensCss,
  SOURCE_FILES.blockAccents,
  SOURCE_FILES.navigation,
  SOURCE_FILES.sectionsConfig,
  SOURCE_FILES.uiComponentsDir,
  SOURCE_FILES.navigationComponentsDir,
] } = {}) {
  await generateImpl();

  let timer = null;
  let closed = false;
  const watchers = [];
  const schedule = () => {
    if (closed) return;
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      generateImpl().catch((error) => {
        console.error(error);
      });
    }, 150);
  };

  for (const watchPath of watchedPaths) {
    try {
      const watcher = watchImpl(watchPath, { recursive: true }, schedule);
      if (watcher && typeof watcher.close === "function") watchers.push(watcher);
    } catch (error) {
      console.warn(`Unable to watch ${watchPath}:`, error.message);
    }
  }

  console.log("Watching design system sources for changes...");
  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}

export {
  buildComponentHighlights,
  buildDynamicHtml,
  extractCssVars,
  formatItemMeta,
  gradientBetween,
  hexToRgb,
  listComponentFiles,
  mixHex,
  parseExportedStringConstants,
  renderScript,
};

const shouldWatch = WATCH_ARGS.has("--watch");

const isDirectRun =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  if (shouldWatch) {
    watchAndRegenerate().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  } else {
    generate().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  }
}
