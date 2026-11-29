export function buildVitestArguments({ fullSuite, files, coverage = true }) {
  const args = ["vitest"];
  if (fullSuite) args.push("run");
  else args.push("related", ...files);
  if (coverage) {
    args.push("--coverage", "--coverage.provider=v8", "--coverage.reporter=json-summary", "--coverage.reporter=lcovonly", "--coverage.reportsDirectory=./coverage");
    if (!fullSuite) for (const file of files) args.push(`--coverage.include=${escapeCoverageGlobPath(file)}`);
  }
  args.push("--run", "--reporter=json", "--outputFile=coverage/coverage-related-results.json");
  return args;
}

function escapeCoverageGlobPath(file) {
  return file.replace(/([()[\]{}!+@*?])/g, "\\$1");
}
