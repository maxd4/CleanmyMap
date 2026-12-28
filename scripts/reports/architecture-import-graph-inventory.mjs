export function createGraphNodes({ activeSurfaces, root, measurementView, helpers }) {
  const {
    normalizePath,
    listSourceFilesFromView,
    classifyDomain,
    classifyLayer,
    sourceKind,
    hasUseClientDirective,
    hasUseServerDirective,
    hasServerOnlyImport,
    isPublicFacade,
    facadeOwner,
  } = helpers;
  const nodes = [];
  const filePathsByRelativePath = new Map();
  for (const surface of activeSurfaces) {
    for (const filePath of listSourceFilesFromView(measurementView, root, surface.root)) {
      const relativePath = normalizePath(filePath, root);
      const sourceText = measurementView.readText(relativePath);
      nodes.push({
        path: relativePath,
        surface: surface.id,
        domain: classifyDomain(surface, filePath, root),
        layer: classifyLayer(surface, filePath, root, sourceText),
        sourceKind: sourceKind(filePath, root),
        clientEntry: hasUseClientDirective(sourceText, filePath),
        serverBoundary: hasUseServerDirective(sourceText, filePath) || hasServerOnlyImport(sourceText, filePath),
        clientReachable: false,
        effectiveLayer: null,
        publicFacade: isPublicFacade(relativePath),
        facadeOwner: facadeOwner(relativePath),
      });
      filePathsByRelativePath.set(relativePath, filePath);
    }
  }
  return { nodes, filePathsByRelativePath };
}

export function createGraphEdges({ nodes, activeSurfaces, root, measurementView, filePathsByRelativePath, helpers }) {
  const { normalizePath, resolveInternalImport, isOutOfScopeInternalImport, parseImports } = helpers;
  const surfacesById = new Map(activeSurfaces.map((surface) => [surface.id, surface]));
  const nodesByPath = new Map(nodes.map((node) => [node.path, node]));
  const edges = [];
  const unresolvedInternal = [];
  const outOfScopeImports = [];
  for (const node of nodes) {
    const surface = surfacesById.get(node.surface);
    const filePath = filePathsByRelativePath.get(node.path);
    if (!surface || !filePath) continue;
    const sourceText = measurementView.readText(node.path);
    const parsedImports = parseImports(filePath, sourceText);
    for (const parsed of parsedImports) {
      const targetPath = resolveInternalImport(surface, filePath, parsed.specifier, { root, view: measurementView });
      if (!targetPath) {
        recordUnresolvedImport({ node, surface, filePath, parsed, root, measurementView, isOutOfScopeInternalImport, unresolvedInternal, outOfScopeImports });
        continue;
      }
      const targetRelative = normalizePath(targetPath, root);
      const targetNode = nodesByPath.get(targetRelative);
      if (targetNode) edges.push(createImportEdge(node, targetNode, surface, parsed));
    }
  }
  return { edges, unresolvedInternal, outOfScopeImports };
}

function recordUnresolvedImport({ node, surface, filePath, parsed, root, measurementView, isOutOfScopeInternalImport, unresolvedInternal, outOfScopeImports }) {
  if (!parsed.specifier.startsWith(".") && !parsed.specifier.startsWith("@/")) return;
  const target = { from: node.path, specifier: parsed.specifier, line: parsed.line };
  if (isOutOfScopeInternalImport(surface, filePath, parsed.specifier, { root, view: measurementView })) outOfScopeImports.push(target);
  else unresolvedInternal.push(target);
}

function createImportEdge(node, targetNode, surface, parsed) {
  const layers = ["ui", "application", "domain", "infrastructure", "external-services"];
  const sourceLayerIndex = layers.indexOf(node.layer);
  const targetLayerIndex = layers.indexOf(targetNode.layer);
  return {
    from: node.path,
    to: targetNode.path,
    surface: surface.id,
    sourceKind: node.sourceKind,
    kind: parsed.kind,
    form: parsed.form,
    specifier: parsed.specifier,
    line: parsed.line,
    fromDomain: node.domain,
    toDomain: targetNode.domain,
    fromLayer: node.layer,
    toLayer: targetNode.layer,
    crossDomain: node.domain !== targetNode.domain,
    targetsPublicFacade: targetNode.publicFacade,
    importsOwnFacade: targetNode.publicFacade && targetNode.facadeOwner
      && node.path.startsWith(`${targetNode.facadeOwner}/`) && node.path !== targetNode.path,
    uiToInfrastructure: false,
    domainToUi: node.layer === "domain" && targetNode.layer === "ui",
    invertedLayer: node.sourceKind === "runtime" && node.layer !== "test" && targetNode.layer !== "test"
      && sourceLayerIndex > targetLayerIndex,
  };
}
