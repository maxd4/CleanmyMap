import path from "node:path";

export function buildVitestArguments({ fullSuite, files, coverage = true, coverageRoot = path.resolve(process.cwd(), "apps/web") }) {
  const args = ["vitest"];
  if (fullSuite) args.push("run");
  else args.push("related", ...files);
  if (coverage) {
    args.push("--coverage", "--coverage.provider=v8", "--coverage.reporter=json-summary", "--coverage.reporter=lcovonly", "--coverage.reporter=json", "--coverage.reportsDirectory=./coverage");
    if (!fullSuite) for (const file of files) args.push(`--coverage.include=${escapeCoverageGlobPath(file, coverageRoot)}`);
  }
  args.push("--run", "--reporter=json", "--outputFile=coverage/coverage-related-results.json");
  return args;
}

export function escapeCoverageGlobPath(file, coverageRoot = path.resolve(process.cwd(), "apps/web")) {
  const normalizedFile = String(file).replaceAll("\\", "/");
  const absoluteRoot = path.resolve(coverageRoot);
  const resolvedFile = path.resolve(absoluteRoot, normalizedFile);
  const relativeFile = path.relative(absoluteRoot, resolvedFile);
  if (!relativeFile || relativeFile === ".." || relativeFile.startsWith(`..${path.sep}`) || path.isAbsolute(relativeFile)) {
    throw new Error(`Coverage include path must resolve to a file inside the Web project: ${file}`);
  }
  const absoluteFile = resolvedFile.replaceAll("\\", "/");
  const literalPath = absoluteFile.replace(/[\\*?\[\]{}()!+@|^$]/g, "\\$&");
  // Vitest 4's coverage provider uses picomatch.isMatch(..., { contains: true }).
  // This zero-length negative extglob prevents suffix siblings such as .tsx or .ts.map.
  return `${literalPath}!(*?)`;
}
