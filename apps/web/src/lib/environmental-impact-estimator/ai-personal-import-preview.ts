import type { PersonalAiImportRow } from "./ai-personal-import";
import { importedPersonalAiProductIdentity } from "./personal-ai-product-identity";

export type PersonalAiStoredImport = {
  source_identity_hash: string | null;
  normalized_content_hash: string | null;
  source_scope?: Readonly<Record<string, string>> | null;
  import_metadata: { provider?: string; granularity?: string; completeness?: string } | null;
  declaration: { provider?: string; sourceVersion?: string | null; periodStartUtc?: string | null; periodEndUtc?: string | null; modelRaw?: string | null; modelCanonical?: string | null };
  quick_scenario?: { chatbot?: string | null } | null;
  status: "ACTIVE" | "EXCLUDED";
};

export type PersonalAiImportStatus = "READY" | "PARTIAL" | "DUPLICATE" | "REVISION" | "CONFLICT" | "IDENTITY_INCOMPLETE" | "REJECTED";
export type PersonalAiImportPreviewItem = {
  row: PersonalAiImportRow;
  status: PersonalAiImportStatus;
  conflictsWith: readonly number[];
};

function productsMayOverlap(left: PersonalAiStoredImport, right: PersonalAiImportRow): boolean {
  const leftIdentity = importedPersonalAiProductIdentity(left.import_metadata?.provider ?? left.declaration.provider ?? "OTHER", left.declaration.sourceVersion ?? null, left.quick_scenario);
  const rightIdentity = importedPersonalAiProductIdentity(right.declaration.provider, right.declaration.sourceVersion);
  return leftIdentity === rightIdentity;
}

const UNKNOWN_PRODUCT_IDENTITY = "__unknown_product_identity__";
function productIndexKey(identity: ReturnType<typeof importedPersonalAiProductIdentity>): string {
  return identity ?? UNKNOWN_PRODUCT_IDENTITY;
}

type IntervalNode = { rowIndex: number; start: number; end: number; priority: number; maxEnd: number; left: IntervalNode | null; right: IntervalNode | null };
type IntervalTree = IntervalNode | null;
const MISSING_SCOPE = Symbol("missing-scope");
type ScopeValue = string | typeof MISSING_SCOPE;
type ProductIntervalIndex = {
  all: IntervalTree;
  size: number;
  byDimension: Map<string, Map<ScopeValue, IntervalTree>>;
  counts: Map<string, Map<ScopeValue, number>>;
};

function node(rowIndex: number, start: number, end: number): IntervalNode {
  return { rowIndex, start, end, priority: Math.imul(rowIndex + 1, 0x9e3779b1) >>> 0, maxEnd: end, left: null, right: null };
}

function refresh(tree: IntervalNode): IntervalNode {
  tree.maxEnd = Math.max(tree.end, tree.left?.maxEnd ?? -Infinity, tree.right?.maxEnd ?? -Infinity);
  return tree;
}

function rotateRight(tree: IntervalNode): IntervalNode {
  const root = tree.left!;
  tree.left = root.right;
  root.right = refresh(tree);
  return refresh(root);
}

function rotateLeft(tree: IntervalNode): IntervalNode {
  const root = tree.right!;
  tree.right = root.left;
  root.left = refresh(tree);
  return refresh(root);
}

function insertInterval(tree: IntervalTree, candidate: IntervalNode): IntervalNode {
  if (!tree) return candidate;
  if (candidate.start < tree.start || (candidate.start === tree.start && candidate.rowIndex < tree.rowIndex)) {
    tree.left = insertInterval(tree.left, candidate);
    if (tree.left.priority < tree.priority) return rotateRight(tree);
  } else {
    tree.right = insertInterval(tree.right, candidate);
    if (tree.right.priority < tree.priority) return rotateLeft(tree);
  }
  return refresh(tree);
}

function findOverlapping(tree: IntervalTree, start: number, end: number, matches: (rowIndex: number) => boolean): boolean {
  if (!tree) return false;
  if (tree.left && tree.left.maxEnd > start && findOverlapping(tree.left, start, end, matches)) return true;
  if (tree.start < end && tree.end > start && matches(tree.rowIndex)) return true;
  return tree.start < end && findOverlapping(tree.right, start, end, matches);
}

function rowBounds(row: { declaration: Pick<PersonalAiStoredImport["declaration"], "periodStartUtc" | "periodEndUtc"> }): [number, number] {
  const start = row.declaration.periodStartUtc ? Date.parse(row.declaration.periodStartUtc) : Number.NaN;
  const end = row.declaration.periodEndUtc ? Date.parse(row.declaration.periodEndUtc) : Number.NaN;
  return Number.isFinite(start) && Number.isFinite(end) && start < end ? [start, end] : [-Infinity, Infinity];
}

function emptyProductIndex(): ProductIntervalIndex {
  return { all: null, size: 0, byDimension: new Map(), counts: new Map() };
}

function cloneIntervalTree(tree: IntervalTree): IntervalTree {
  if (!tree) return null;
  return {
    ...tree,
    left: cloneIntervalTree(tree.left),
    right: cloneIntervalTree(tree.right),
  };
}

function addToProductIndex(index: ProductIntervalIndex, rowIndex: number, row: PersonalAiStoredImport, scope: Readonly<Record<string, string>>): void {
  const [start, end] = rowBounds(row);
  const priorAll = index.all;
  const priorSize = index.size;
  const discovered = Object.keys(scope).filter((key) => !index.byDimension.has(key));
  for (const key of discovered) {
    const values = new Map<ScopeValue, IntervalTree>();
    const counts = new Map<ScopeValue, number>();
    if (priorSize > 0) {
      values.set(MISSING_SCOPE, cloneIntervalTree(priorAll));
      counts.set(MISSING_SCOPE, priorSize);
    }
    index.byDimension.set(key, values);
    index.counts.set(key, counts);
  }
  index.all = insertInterval(index.all, node(rowIndex, start, end));
  index.size += 1;
  for (const key of index.byDimension.keys()) {
    const value: ScopeValue = Object.hasOwn(scope, key) ? scope[key]! : MISSING_SCOPE;
    const values = index.byDimension.get(key) ?? new Map<ScopeValue, IntervalTree>();
    const counts = index.counts.get(key) ?? new Map<ScopeValue, number>();
    values.set(value, insertInterval(values.get(value) ?? null, node(rowIndex, start, end)));
    counts.set(value, (counts.get(value) ?? 0) + 1);
    index.byDimension.set(key, values);
    index.counts.set(key, counts);
  }
}

function findScopeCandidateTree(index: ProductIntervalIndex, scope: Readonly<Record<string, string>>): IntervalTree[] {
  let selected: { count: number; trees: IntervalTree[] } | null = null;
  for (const [key, value] of Object.entries(scope)) {
    const counts = index.counts.get(key);
    if (!counts) continue;
    const candidateCount = (counts.get(value) ?? 0) + (counts.get(MISSING_SCOPE) ?? 0);
    if (selected && candidateCount >= selected.count) continue;
    const trees = index.byDimension.get(key);
    if (!trees) continue;
    selected = { count: candidateCount, trees: [trees.get(value) ?? null, trees.get(MISSING_SCOPE) ?? null] };
  }
  return selected?.trees ?? [index.all];
}

function scopesAreDisjoint(left: Readonly<Record<string, string>>, right: Readonly<Record<string, string>>): boolean {
  return Object.keys(left).some((key) => Object.hasOwn(right, key) && left[key] !== right[key]);
}

export function previewPersonalAiImport(
  incoming: readonly PersonalAiImportRow[],
  existing: readonly PersonalAiStoredImport[] = [],
): readonly PersonalAiImportPreviewItem[] {
  const accepted: Array<{ row: PersonalAiImportRow; status: PersonalAiImportStatus; conflictsWith: number[] }> = incoming.map((row) => ({
    row, status: row.sourceIdentityHash === null || row.sourceScope === null
      ? "IDENTITY_INCOMPLETE" : row.metadata.completeness === "COMPLETE" ? "READY" : "PARTIAL", conflictsWith: [],
  }));
  const priorRows = [...existing, ...accepted.map(({ row }) => ({
    source_identity_hash: row.sourceIdentityHash,
    normalized_content_hash: row.normalizedContentHash,
    source_scope: row.sourceScope,
    import_metadata: row.metadata,
    declaration: row.declaration,
    status: "ACTIVE" as const,
  }))];
  const identityIndex = new Map<string, number[]>();
  const productIndexes = new Map<string, ProductIntervalIndex>();
  const insertPrior = (index: number, row: PersonalAiStoredImport) => {
    if (row.status !== "ACTIVE") return;
    if (row.source_identity_hash) {
      const indices = identityIndex.get(row.source_identity_hash) ?? [];
      indices.push(index);
      identityIndex.set(row.source_identity_hash, indices);
    }
    const identity = importedPersonalAiProductIdentity(row.import_metadata?.provider ?? row.declaration.provider ?? "OTHER", row.declaration.sourceVersion ?? null, row.quick_scenario);
    const key = productIndexKey(identity);
    const productIndex = productIndexes.get(key) ?? emptyProductIndex();
    addToProductIndex(productIndex, index, row, row.source_scope ?? {});
    productIndexes.set(key, productIndex);
  };
  existing.forEach((row, index) => insertPrior(index, row));

  accepted.forEach((candidate, incomingIndex) => {
    const sourceRowIndex = existing.length + incomingIndex;
    const identity = candidate.row.sourceIdentityHash;
    const previousIdentityIndex = identity ? identityIndex.get(identity)?.[0] : undefined;
    if (previousIdentityIndex !== undefined) {
      const other = priorRows[previousIdentityIndex]!;
      if (other.normalized_content_hash === candidate.row.normalizedContentHash) candidate.status = "DUPLICATE";
      else if (previousIdentityIndex < existing.length) candidate.status = "REVISION";
      else {
        candidate.status = "CONFLICT";
        accepted[previousIdentityIndex - existing.length]!.status = "CONFLICT";
      }
      candidate.conflictsWith.push(previousIdentityIndex);
    } else {
      const productIdentity = importedPersonalAiProductIdentity(candidate.row.declaration.provider, candidate.row.declaration.sourceVersion);
      const matchingIndexes = productIdentity === null
        ? [...productIndexes.values()]
        : [productIndexes.get(productIndexKey(productIdentity)), productIndexes.get(UNKNOWN_PRODUCT_IDENTITY)].filter((value): value is ProductIntervalIndex => value !== undefined);
      for (const productIndex of matchingIndexes) {
        const [start, end] = rowBounds({ declaration: candidate.row.declaration });
        const candidateScope = candidate.row.sourceScope ?? {};
        let conflictIndex: number | null = null;
        for (const tree of findScopeCandidateTree(productIndex, candidateScope)) {
          const found = findOverlapping(tree, start, end, (otherIndex) => {
            const other = priorRows[otherIndex]!;
            const conflicts = productsMayOverlap(other, candidate.row) && !scopesAreDisjoint(other.source_scope ?? {}, candidateScope);
            if (conflicts) conflictIndex = otherIndex;
            return conflicts;
          });
          if (found) break;
        }
        if (conflictIndex !== null) {
          candidate.status = "CONFLICT";
          candidate.conflictsWith.push(conflictIndex);
          if (conflictIndex >= existing.length) accepted[conflictIndex - existing.length]!.status = "CONFLICT";
          break;
        }
      }
    }

    const priorIncoming = { ...priorRows[sourceRowIndex]!, status: "ACTIVE" as const };
    if (priorIncoming.source_identity_hash) {
      const indices = identityIndex.get(priorIncoming.source_identity_hash) ?? [];
      indices.push(sourceRowIndex);
      identityIndex.set(priorIncoming.source_identity_hash, indices);
    }
    const productIdentity = importedPersonalAiProductIdentity(candidate.row.declaration.provider, candidate.row.declaration.sourceVersion);
    const productKey = productIndexKey(productIdentity);
    const productIndex = productIndexes.get(productKey) ?? emptyProductIndex();
    addToProductIndex(productIndex, sourceRowIndex, priorIncoming, candidate.row.sourceScope ?? {});
    productIndexes.set(productKey, productIndex);
  });
  return accepted;
}
