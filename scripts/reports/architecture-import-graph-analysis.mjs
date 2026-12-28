export function findCycles(nodes, edges) {
  const adjacency = new Map(nodes.map((node) => [node.path, []]));
  for (const edge of edges) adjacency.get(edge.from)?.push(edge.to);
  for (const targets of adjacency.values()) targets.sort((a, b) => a.localeCompare(b));
  const indexByNode = new Map();
  const lowLinkByNode = new Map();
  const stack = [];
  const onStack = new Set();
  const stronglyConnectedComponents = [];
  let nextIndex = 0;

  function visit(node) {
    indexByNode.set(node, nextIndex);
    lowLinkByNode.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);
    for (const target of adjacency.get(node) ?? []) {
      if (!indexByNode.has(target)) {
        visit(target);
        lowLinkByNode.set(node, Math.min(lowLinkByNode.get(node), lowLinkByNode.get(target)));
      } else if (onStack.has(target)) {
        lowLinkByNode.set(node, Math.min(lowLinkByNode.get(node), indexByNode.get(target)));
      }
    }
    if (lowLinkByNode.get(node) === indexByNode.get(node)) {
      const component = [];
      let current;
      do {
        current = stack.pop();
        onStack.delete(current);
        component.push(current);
      } while (current !== node);
      component.sort((a, b) => a.localeCompare(b));
      if (component.length > 1 || (component.length === 1 && adjacency.get(component[0])?.includes(component[0]))) {
        stronglyConnectedComponents.push(component);
      }
    }
  }

  for (const node of [...adjacency.keys()].sort((a, b) => a.localeCompare(b))) {
    if (!indexByNode.has(node)) visit(node);
  }
  return stronglyConnectedComponents.sort((left, right) => left[0].localeCompare(right[0]));
}

export function summarizeDomains(nodes, edges, sortStrings) {
  const domains = new Map();
  function ensureDomain(domain) {
    const domainKey = domain || "unknown";
    if (!domains.has(domainKey)) domains.set(domainKey, { domain: domainKey, layers: new Set(), files: 0, runtimeFanIn: 0, runtimeFanOut: 0, typeOnlyFanIn: 0, typeOnlyFanOut: 0, testFanIn: 0, testFanOut: 0 });
    return domains.get(domainKey);
  }
  for (const node of nodes) {
    const entry = ensureDomain(node.domain);
    entry.layers.add(node.layer);
    entry.files += 1;
  }
  for (const edge of edges) {
    const from = ensureDomain(edge.fromDomain);
    const to = ensureDomain(edge.toDomain);
    const suffix = edge.kind === "type-only" ? "TypeOnly" : "Runtime";
    from[`${edge.sourceKind === "test" ? "test" : suffix === "Runtime" ? "runtime" : "typeOnly"}FanOut`] += 1;
    to[`${edge.sourceKind === "test" ? "test" : suffix === "Runtime" ? "runtime" : "typeOnly"}FanIn`] += 1;
  }
  return [...domains.values()].map((entry) => ({ ...entry, layers: sortStrings(entry.layers) })).sort((a, b) => a.domain.localeCompare(b.domain));
}

export function propagateClientContext(nodes, edges, isUiSafeSharedModule) {
  const nodesByPath = new Map(nodes.map((node) => [node.path, node]));
  const runtimeEdgesBySource = collectRuntimeEdgesBySource(edges);
  markClientReachability(nodes, nodesByPath, runtimeEdgesBySource);

  for (const node of nodes) {
    node.effectiveLayer = node.serverBoundary ? "application" : node.clientReachable ? "ui" : node.layer;
  }

  for (const edge of edges) {
    const source = nodesByPath.get(edge.from);
    const target = nodesByPath.get(edge.to);
    edge.fromClientContext = source?.clientReachable === true && edge.kind === "runtime";
    edge.toClientContext = target?.clientReachable === true && edge.kind === "runtime";
    edge.fromEffectiveLayer = source?.effectiveLayer ?? edge.fromLayer;
    edge.toEffectiveLayer = target?.effectiveLayer ?? edge.toLayer;
    edge.uiToInfrastructure = edge.fromEffectiveLayer === "ui"
      && edge.toLayer === "infrastructure"
      && !isUiSafeSharedModule(edge.to);
  }
}

function collectRuntimeEdgesBySource(edges) {
  const runtimeEdgesBySource = new Map();
  for (const edge of edges) {
    if (edge.kind !== "runtime" || edge.sourceKind !== "runtime") continue;
    const outgoing = runtimeEdgesBySource.get(edge.from) ?? [];
    outgoing.push(edge);
    runtimeEdgesBySource.set(edge.from, outgoing);
  }
  return runtimeEdgesBySource;
}

function markClientReachability(nodes, nodesByPath, runtimeEdgesBySource) {
  const queue = nodes.filter((node) => node.clientEntry && node.sourceKind === "runtime" && !node.serverBoundary);
  for (const node of queue) node.clientReachable = true;

  for (let index = 0; index < queue.length; index += 1) {
    const source = queue[index];
    for (const edge of runtimeEdgesBySource.get(source.path) ?? []) {
      const target = nodesByPath.get(edge.to);
      if (!target || target.sourceKind !== "runtime" || target.serverBoundary || target.clientReachable) continue;
      target.clientReachable = true;
      queue.push(target);
    }
  }
}
