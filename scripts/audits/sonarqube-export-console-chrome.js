/*
 * CleanMyMap — SonarQube Cloud read-only export v3
 * Usage: open https://sonarcloud.io (or https://sonarqube.us), navigate to
 * CleanMyMap project, paste this entire script into the DevTools console.
 * No credentials are requested or exported, and no API mutation is performed.
 * Export captures the LIVE SonarQube state, not the CI producer's LCOV/XML.
 */
(async () => {
  "use strict";
  const project = "maxd4_CleanmyMap";
  const branch = "main";
  const organization = "maxd4";
  const supportedHosts = new Set(["sonarcloud.io", "sonarqube.us"]);
  if (!supportedHosts.has(location.hostname) || location.protocol !== "https:") {
    throw new Error("Ouvrir le projet CleanMyMap sur sonarcloud.io ou sonarqube.us (HTTPS).");
  }

  const PAGE_LIMIT = 10000;
  const MAX_RETRIES = 3;
  const TIMEOUT_MS = 25000;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const CORE_METRICS = [
    "bugs", "vulnerabilities", "code_smells", "security_hotspots",
    "reliability_rating", "security_rating", "sqale_rating", "sqale_index",
    "new_reliability_rating", "new_security_rating", "new_maintainability_rating",
    "coverage", "line_coverage", "branch_coverage", "new_coverage",
    "new_line_coverage", "new_branch_coverage", "lines_to_cover", "uncovered_lines",
    "new_lines_to_cover", "new_uncovered_lines", "ncloc", "new_lines",
    "complexity", "cognitive_complexity", "duplicated_lines_density",
    "new_duplicated_lines_density", "duplicated_lines", "duplicated_blocks",
  ];
  const OPTIONAL_METRICS = [
    "sca_count_any_issue",
    "sca_count_any_security",
  ];

  const output = {
    schema: "cleanmymap-sonarqube-export-v3",
    project,
    branch,
    exportedAt: new Date().toISOString(),
    source: location.origin,
    analysis: null,
    analysisAfter: null,
    data: {
      issuesOpen: [],
      issuesResolved: [],
      hotspots: [],
      measures: {},
      rules: {},
    },
    completeness: {
      snapshotAtomic: false,
      sca: "OPTIONAL_ON_FREE_PLAN",
      coverageProvenance: "VERIFY_GITHUB_ACTIONS_ARTIFACTS_FOR_SAME_SHA",
      unavailableMetrics: [],
      optionalUnavailableMetrics: [],
      unreportedMetrics: [],
    },
    errors: [],
    warnings: [],
  };

  class ApiError extends Error {
    constructor(path, status, message, retryAfterMs = null) {
      super(`${path}: HTTP ${status}${message ? ` — ${message}` : ""}`);
      this.status = status;
      this.retryAfterMs = retryAfterMs;
    }
  }

  function requestUrl(path, params) {
    const uri = new URL(`/api/${path}`, location.origin);
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null) uri.searchParams.set(key, String(value));
    }
    return uri;
  }

  async function get(path, params = {}) {
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetch(requestUrl(path, params), {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        const body = await response.text();
        if (!response.ok) {
          const retryAfter = response.headers.get("Retry-After");
          let retryAfterMs = null;
          if (retryAfter) {
            const seconds = Number(retryAfter);
            const date = Date.parse(retryAfter);
            retryAfterMs = Number.isFinite(seconds)
              ? seconds * 1000
              : Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
          }
          throw new ApiError(path, response.status, body.slice(0, 180), retryAfterMs);
        }
        try { return JSON.parse(body); }
        catch { throw new Error(`${path}: réponse non JSON, session éventuellement expirée`); }
      } catch (error) {
        const retryable = (error instanceof ApiError &&
          [429, 502, 503, 504].includes(error.status)) || error?.name === "AbortError";
        if (!retryable || attempt === MAX_RETRIES) throw error;
        const wait = error?.retryAfterMs ?? Math.min(1000 * 2 ** attempt, 8000);
        await sleep(Math.min(Math.max(wait, 250), 30000));
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(`Échec inattendu de l'API ${path}`);
  }

  function recordError(section, error) {
    output.errors.push({ section, error: String(error) });
  }

  async function optional(name, path, params) {
    try {
      output.data[name] = await get(path, params);
      output.completeness[name] = { complete: true };
      return output.data[name];
    } catch (error) {
      output.completeness[name] = { complete: false };
      recordError(name, error);
      return null;
    }
  }

  async function fetchMetrics(keys, { isOptional = false } = {}) {
    for (let index = 0; index < keys.length; index += 10) {
      const batch = keys.slice(index, index + 10);
      try {
        const response = await get("measures/component", {
          component: project, branch, metricKeys: batch.join(","),
        });
        for (const metric of response.component?.measures ?? []) {
          output.data.measures[metric.metric] = metric;
        }
      } catch {
        output.warnings.push(`Métriques ${batch[0]}… : requête groupée refusée ; isolation individuelle.`);
        for (const key of batch) {
          try {
            const response = await get("measures/component", { component: project, branch, metricKeys: key });
            for (const metric of response.component?.measures ?? []) {
              output.data.measures[metric.metric] = metric;
            }
          } catch (cause) {
            if (isOptional) {
              output.completeness.optionalUnavailableMetrics.push(key);
              output.warnings.push(`Métrique optionnelle indisponible : ${key}`);
            } else {
              output.completeness.unavailableMetrics.push(key);
              recordError(`metric:${key}`, cause);
            }
          }
        }
      }
    }
  }

  async function paginate(name, path, parameters, arrayName, {
    pageSize = 500,
    fallbackParameters = null,
    allowCap = false,
  } = {}) {
    const rows = [];
    const seen = new Set();
    let currentParameters = parameters;
    let total = null;
    let completed = false;
    let cappedAtLimit = false;
    try {
      for (let page = 1; (page - 1) * pageSize < PAGE_LIMIT; page++) {
        let response;
        try {
          response = await get(path, { ...currentParameters, ps: pageSize, p: page });
        } catch (error) {
          if (page !== 1 || !fallbackParameters || ![400, 404].includes(error?.status)) throw error;
          currentParameters = fallbackParameters;
          response = await get(path, { ...currentParameters, ps: pageSize, p: page });
          output.warnings.push(`${name}: utilisation du paramètre de compatibilité API.`);
        }
        const chunk = response[arrayName];
        const pageTotal = response.paging?.total ?? response.total;
        if (!Array.isArray(chunk) || !Number.isSafeInteger(pageTotal) || pageTotal < 0) {
          throw new Error(`${name}: schéma de pagination inattendu`);
        }
        if (total !== null && total !== pageTotal) {
          throw new Error(`${name}: total modifié pendant la pagination (${total} → ${pageTotal})`);
        }
        total = pageTotal;
        for (const item of chunk) {
          const id = item?.key ?? item?.id ?? null;
          if (id != null && seen.has(String(id))) {
            throw new Error(`${name}: doublon entre pages (${id})`);
          }
          if (id != null) seen.add(String(id));
          rows.push(item);
        }
        if (rows.length >= total) {
          completed = rows.length === total;
          break;
        }
        if (chunk.length === 0) throw new Error(`${name}: page vide avant d'atteindre le total`);
        if (page * pageSize >= PAGE_LIMIT) {
          if (allowCap) {
            cappedAtLimit = true;
            output.warnings.push(`${name}: tronqué à la limite API (${PAGE_LIMIT}/${total}) — historique non exhaustif.`);
            break;
          }
          throw new Error(`${name}: limite de pagination API à ${PAGE_LIMIT} éléments ; export incomplet`);
        }
      }
    } catch (error) {
      recordError(name, error);
    }
    output.data[name] = rows;
    output.completeness[name] = {
      total,
      exported: rows.length,
      complete: completed,
      ...(cappedAtLimit ? { cappedAtLimit: true, apiLimit: PAGE_LIMIT } : {}),
    };
    return rows;
  }

  function newestAnalysis(response) {
    const a = response?.analyses?.[0];
    if (!a) return null;
    return { key: a.key ?? null, date: a.date ?? null, sha: a.revision ?? null };
  }

  try {
    console.log("[SonarQube] Début de l'export CleanMyMap v3...");
    const initial = await get("project_analyses/search", { project, branch, ps: 5, p: 1 });
    output.data.analyses = initial;
    output.analysis = newestAnalysis(initial);
    if (!output.analysis) throw new Error("Aucune analyse sur main ; export interrompu.");
    if (!output.analysis.sha) {
      output.warnings.push("L'API ne fournit pas le SHA de la dernière analyse : concordance avec GitHub à établir séparément.");
    }

    const component = await optional("component", "components/show", { component: project });
    await optional("qualityGate", "qualitygates/project_status", { projectKey: project, branch });

    await fetchMetrics(CORE_METRICS, { isOptional: false });
    await fetchMetrics(OPTIONAL_METRICS, { isOptional: true });

    const allRequested = [...CORE_METRICS, ...OPTIONAL_METRICS];
    output.completeness.unreportedMetrics = allRequested.filter(
      (key) =>
        !(key in output.data.measures) &&
        !output.completeness.unavailableMetrics.includes(key) &&
        !output.completeness.optionalUnavailableMetrics.includes(key),
    );
    output.completeness.measures = {
      requestedCore: CORE_METRICS.length,
      requestedOptional: OPTIONAL_METRICS.length,
      exported: Object.keys(output.data.measures).length,
      coreUnavailable: output.completeness.unavailableMetrics.length,
      optionalUnavailable: output.completeness.optionalUnavailableMetrics.length,
      unreported: output.completeness.unreportedMetrics.length,
    };

    console.log("[SonarQube] Extraction des issues ouvertes et résolues...");
    await paginate("issuesOpen", "issues/search", {
      componentKeys: project, branch, resolved: false,
    }, "issues");
    await paginate("issuesResolved", "issues/search", {
      componentKeys: project, branch, resolved: true,
    }, "issues", { allowCap: true });

    console.log("[SonarQube] Extraction des hotspots...");
    await paginate("hotspots", "hotspots/search", {
      project, branch,
    }, "hotspots", {
      pageSize: 100,
      fallbackParameters: { projectKey: project, branch },
    });

    const resolvedOrganization = component?.component?.organization ?? organization;
    const keys = [...new Set([
      ...(output.data.issuesOpen ?? []).map((issue) => issue.rule),
      ...(output.data.issuesResolved ?? []).map((issue) => issue.rule),
      ...(output.data.hotspots ?? []).map((hotspot) => hotspot.ruleKey ?? hotspot.rule?.key),
    ].filter((key) => typeof key === "string" && key.length > 0))];
    let ruleIndex = 0;
    async function ruleWorker() {
      while (ruleIndex < keys.length) {
        const key = keys[ruleIndex++];
        try {
          try {
            output.data.rules[key] = await get("rules/show", { key, organization: resolvedOrganization });
          } catch (error) {
            if (![400, 404].includes(error?.status)) throw error;
            output.data.rules[key] = await get("rules/show", { key });
          }
        } catch (error) {
          recordError(`rule:${key}`, error);
        }
        await sleep(125);
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, keys.length) }, () => ruleWorker()));
    output.completeness.ruleDescriptions = {
      total: keys.length,
      exported: Object.keys(output.data.rules).length,
      complete: Object.keys(output.data.rules).length === keys.length,
    };

    const final = await optional("analysesAfter", "project_analyses/search", {
      project, branch, ps: 1, p: 1,
    });
    output.analysisAfter = newestAnalysis(final);
    output.completeness.sameAnalysis = Boolean(
      output.analysisAfter &&
      output.analysis.key && output.analysis.date &&
      output.analysis.key === output.analysisAfter.key &&
      output.analysis.date === output.analysisAfter.date &&
      output.analysis.sha === output.analysisAfter.sha,
    );
  } catch (error) {
    recordError("fatal", error);
    output.completeness.sameAnalysis = false;
  } finally {
    const critical = ["issuesOpen", "hotspots"];
    const isComplete = critical.every((section) => output.completeness[section]?.complete === true);
    output.completeness.readyForComparison = Boolean(
      output.analysis?.sha &&
      output.completeness.sameAnalysis &&
      isComplete &&
      output.completeness.qualityGate?.complete &&
      output.completeness.measures?.coreUnavailable === 0,
    );
    if (!output.completeness.readyForComparison) {
      output.warnings.push("Export partiel ou non synchronisé ; ne pas considérer comme preuve exhaustive sur un SHA.");
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const sha = output.analysis?.sha?.slice(0, 12) ?? "sha-inconnu";
    const name = `CleanMyMap_SonarQube_${sha}_${stamp}.json`;
    const blob = new Blob([JSON.stringify(output, null, 2)], { type: "application/json;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);

    console.table({
      analysisSha: output.analysis?.sha ?? "absent",
      issuesOpen: output.completeness.issuesOpen?.exported ?? 0,
      issuesResolved: output.completeness.issuesResolved?.exported ?? 0,
      resolvedCapped: Boolean(output.completeness.issuesResolved?.cappedAtLimit),
      hotspots: output.completeness.hotspots?.exported ?? 0,
      rules: output.completeness.ruleDescriptions?.exported ?? 0,
      coreUnavailable: output.completeness.measures?.coreUnavailable ?? 0,
      optionalUnavailable: output.completeness.measures?.optionalUnavailable ?? 0,
      sameAnalysis: output.completeness.sameAnalysis,
      readyForComparison: output.completeness.readyForComparison,
      errors: output.errors.length,
    });
    if (output.errors.length) console.warn("[SonarQube] Sections en échec :", output.errors);
    if (!output.completeness.readyForComparison) console.warn("[SonarQube] Export non exhaustif : consulter completeness et errors dans le JSON.");
    console.log(`[SonarQube] Export terminé : ${name}. Joindre ce JSON aux artefacts GitHub du même SHA.`);
  }
})();