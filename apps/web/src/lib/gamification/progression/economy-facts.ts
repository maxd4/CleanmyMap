import { economyTierXp, economyTiers, economyTerrainBaseXp, ECONOMY_FAMILIES, ECONOMY_POLICY_VERSION, type EconomyFamily } from "./economy-calibration";

/**
 * Pure v3 fact assembly for the existing reconstruction/reconciler. Not a data
 * loader: owners must prove eligibility, ownership, completeness and canonical
 * identity before calling. Learning requires distinct server-verified answers.
 */
export const ECONOMY_GLOBAL_FAMILIES = [
  "participation", "organisation", "exploration", "clean_zones", "cartography",
  "versatility", "learning", "moderation", "product_feedback",
] as const satisfies readonly EconomyFamily[];
type EvidenceFamily = (typeof ECONOMY_GLOBAL_FAMILIES)[number];
type GlobalFamily = EvidenceFamily | "regularity";
export type EconomyProof = {
  ownerId: string; family: EvidenceFamily; sourceId: string; occurredOn: string;
  actionId?: string; organizerCount?: number;
};
export type EconomySnapshot = {
  ownerId: string;
  completeFamilies: readonly EvidenceFamily[];
  /** A disabled family is explicitly excluded, not treated as an empty inventory. */
  disabledFamilies: readonly ("learning" | "moderation")[];
  proofs: readonly EconomyProof[];
};
type Evidence = { sourceId: string; occurredOn: string; actionId?: string; organizerCount?: number };
export type EconomyFact = {
  mechanicId: GlobalFamily;
  eventType: "economy_base_credit" | "economy_tier_unlock";
  sourceTable: "economy_proofs";
  sourceId: string; occurredOn: string; statusPhase: "validated"; xpAwarded: number;
  threshold?: number; metadata: Record<string, unknown>;
};

function civilDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value+"T00:00:00Z");
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10) === value;
}
function validateSnapshot(userId: string, snapshot: EconomySnapshot) {
  if (!userId || snapshot.ownerId !== userId) throw new Error("Foreign economy snapshot");
  const disabled = new Set(snapshot.disabledFamilies);
  if ([...disabled].some(f => f !== "learning" && f !== "moderation")) throw new Error("Invalid disabled family");
  const complete = new Set(snapshot.completeFamilies);
  if (ECONOMY_GLOBAL_FAMILIES.some(f => complete.has(f) === disabled.has(f as "learning" | "moderation"))) throw new Error("Incomplete or contradictory economy snapshot");
  if (snapshot.proofs.length > ECONOMY_GLOBAL_FAMILIES.length * 100_000) throw new Error("Economy proof budget exceeded");
  return complete;
}
function canonicalKey(proof: EconomyProof): string {
  if (proof.family === "participation" || proof.family === "organisation" || proof.family === "cartography") {
    if (!proof.actionId) throw new Error("Missing action identity");
    return proof.actionId;
  }
  return proof.sourceId;
}
function collectProofs(userId: string, snapshot: EconomySnapshot) {
  const complete = validateSnapshot(userId,snapshot);
  const byFamily = new Map<GlobalFamily,Map<string,Evidence>>();
  for (const proof of snapshot.proofs) {
    if (proof.ownerId !== userId || !complete.has(proof.family) || !ECONOMY_GLOBAL_FAMILIES.includes(proof.family) || !proof.sourceId || !civilDate(proof.occurredOn)) throw new Error("Invalid economy proof");
    if (proof.family === "organisation" && (!Number.isSafeInteger(proof.organizerCount) || (proof.organizerCount ?? 0)<1)) throw new Error("Invalid organizer proof");
    const key = canonicalKey(proof);
    const rows = byFamily.get(proof.family) ?? new Map<string,Evidence>();
    const row = {sourceId:key, occurredOn:proof.occurredOn, actionId:proof.actionId, organizerCount:proof.organizerCount};
    const previous = rows.get(key);
    if (previous && (previous.occurredOn !== row.occurredOn || previous.organizerCount !== row.organizerCount || previous.actionId !== row.actionId)) throw new Error("Conflicting canonical economy evidence");
    rows.set(key,row);
    if (rows.size>100_000) throw new Error("Economy proof budget exceeded");
    byFamily.set(proof.family,rows);
  }
  return byFamily;
}
/** One regularity credit per distinct month in the qualified terrain union. */
export function collectTerrainMonths(dates: Iterable<string>): Map<string, Evidence> {
  const months = new Map<string, Evidence>();
  for (const occurredOn of dates) {
    const month = occurredOn.slice(0, 7);
    const previous = months.get(month);
    if (!previous || occurredOn < previous.occurredOn) months.set(month, { sourceId: month, occurredOn });
  }
  return months;
}

function terrainBase(byFamily: Map<GlobalFamily,Map<string,Evidence>>, facts: EconomyFact[]) {
  const participation=byFamily.get("participation") ?? new Map<string,Evidence>();
  const organisation=byFamily.get("organisation") ?? new Map<string,Evidence>();
  const dates: string[] = [];
  for (const id of new Set([...participation.keys(),...organisation.keys()])) {
    const p=participation.get(id), o=organisation.get(id);
    const row=(o??p)!;
    if (p && o && p.occurredOn!==o.occurredOn) throw new Error("Conflicting terrain dates");
    const family=o?"organisation":"participation";
    facts.push(fact(family,"economy_base_credit",`terrain:${id}`,row,economyTerrainBaseXp(Boolean(p),o?.organizerCount??null)));
    dates.push(row.occurredOn);
  }
  byFamily.set("regularity",collectTerrainMonths(dates));
}
function fact(family:GlobalFamily,eventType:EconomyFact["eventType"],id:string,row:Evidence,xpAwarded:number,threshold?:number):EconomyFact {
  return {mechanicId:family,eventType,sourceTable:"economy_proofs",sourceId:id,occurredOn:row.occurredOn,statusPhase:"validated",xpAwarded,threshold,
    metadata:{economyPolicy:ECONOMY_POLICY_VERSION,proofId:row.sourceId,...(row.actionId?{actionId:row.actionId}:{})}};
}
function sorted(rows: Iterable<Evidence>): Evidence[] {
  return [...rows].sort((a,b)=>a.occurredOn.localeCompare(b.occurredOn)||a.sourceId.localeCompare(b.sourceId));
}
export function buildEconomyFacts(userId:string,snapshot:EconomySnapshot) {
  const byFamily=collectProofs(userId,snapshot);
  const facts:EconomyFact[]=[];
  terrainBase(byFamily,facts);
  const progressions=([...ECONOMY_GLOBAL_FAMILIES,"regularity"] as const).filter(f=>!snapshot.disabledFamilies.some(d=>d===f)).map(family=>{
    const rows=sorted(byFamily.get(family)?.values()??[]);
    const tiers=economyTiers(family,rows.length);
    if(family!=="participation"&&family!=="organisation") {
      const xp=ECONOMY_FAMILIES[family].xpPerProof;
      if(xp>0) for(const row of rows) facts.push(fact(family,"economy_base_credit",`${family}:base:${row.sourceId}`,row,xp));
    }
    for(const threshold of tiers.reached) facts.push(fact(family,"economy_tier_unlock",`${family}:tier:${threshold}`,rows[threshold-1]!,economyTierXp(family,threshold),threshold));
    return {family,count:rows.length,...tiers};
  });
  return {facts:facts.sort((a,b)=>a.sourceId.localeCompare(b.sourceId)),progressions};
}
