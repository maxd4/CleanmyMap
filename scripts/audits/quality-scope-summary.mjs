import { QUALITY_CATALOG } from "./quality-audit-catalog.mjs";

export function scopeCoverageSummary(orchestration) {
  const scopedCatalog = Object.values(QUALITY_CATALOG).filter((entry) => entry.scopeSpecific);
  const producers = new Map((orchestration?.producers ?? []).map((entry) => [entry.id, entry]));
  const lines = [
    "",
    "## Couverture effective par scope & producteurs non mesurés",
    "",
    "Les portées cataloguées indiquent l’applicabilité; seul un producteur marqué MEASURED constitue une mesure observée.",
  ];
  for (const scopeName of ["web", "mobile", "node", "python", "sql"]) {
    const applicable = scopedCatalog.filter((entry) => entry.scopes.includes(scopeName));
    const measured = applicable.filter((entry) => ["MEASURED", "MEASURED_NOT_RATCHETED"].includes(producers.get(entry.id)?.measurementStatus));
    const unmeasured = applicable.filter((entry) => !["MEASURED", "MEASURED_NOT_RATCHETED"].includes(producers.get(entry.id)?.measurementStatus));
    lines.push(`- **${scopeName}** : ${measured.length}/${applicable.length} producteurs applicables mesurés; non mesurés : ${unmeasured.length ? unmeasured.map((entry) => `${entry.id} (${producers.get(entry.id)?.reason ?? producers.get(entry.id)?.measurementStatus ?? "NOT_RUN"})`).join(", ") : "aucun"}.`);
    for (const entry of unmeasured) lines.push(`  - ${entry.id} : \`npm run audit:quality -- ${entry.id} --scope=${scopeName}\``);
  }
  lines.push(
    "- Commandes de couverture par scope : web `npm run test:coverage`; mobile `npm run test:coverage -w apps/mobile`; node `npm run test:coverage:node`; python `npm run test:coverage:python`; sql : NOT_APPLICABLE pour la couverture V8/Python, scope SQL `npm run audit:quality -- scope-integrity --scope=sql`.",
    "- Duplication sans preuve attestée : `npm run audit:quality -- duplication --measure` mesure le checkout; une preuve attestée exige le contrôle du candidat par `npm run publish:main` et sa CI.",
  );
  return lines;
}
