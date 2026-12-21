export function parseExplicitFileOptions(argv) {
  const files = [];
  let hasExplicitFiles = false;
  for (const arg of argv) {
    if (arg.startsWith("--files=")) {
      hasExplicitFiles = true;
      files.push(...arg.slice("--files=".length).split(",").map((file) => file.trim()).filter(Boolean));
    } else if (arg.startsWith("--file=")) {
      hasExplicitFiles = true;
      const file = arg.slice("--file=".length).trim();
      if (file) files.push(file);
    }
  }
  const baseRef = argv.find((arg) => arg.startsWith("--base-ref="))?.slice("--base-ref=".length) ?? null;
  return { files, hasExplicitFiles, baseRef };
}
