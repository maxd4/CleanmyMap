import fs from "node:fs";
import { Buffer } from "node:buffer";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";
import { assertSafeDirectoryRoot, resolvePathWithinRoot } from "../ci/safe-paths.mjs";

const DEFAULT_BATCH_CONTENT_TARGET_BYTES = 32 * 1024 * 1024;
const GIT_TREE_OUTPUT_MAX_BUFFER_BYTES = 16 * 1024 * 1024;
const BATCH_OUTPUT_MARGIN_BYTES = 1024;
const BATCH_HEADER_MARGIN_BYTES = 128;

// Git sorts paths by their raw tree bytes.  Buffer comparison keeps the view
// order independent of the host locale (notably on Windows, where
// String#localeCompare can place lowercase path components before uppercase
// root files).
function compareRepositoryPaths(left, right) {
  return Buffer.from(left, "utf8").compare(Buffer.from(right, "utf8"));
}

export function normalizeRepositoryPath(relativePath) {
  return String(relativePath ?? "")
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/\/$/, "");
}

function listFilesystemFiles(root) {
  const files = [];
  const ignoredDirectories = new Set([
    ".git",
    ".next",
    ".vercel",
    ".gitnexus",
    ".playwright-mcp",
    ".codex-remote-attachments",
    "node_modules",
  ]);
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (ignoredDirectories.has(entry.name)) {
          continue;
        }
        visit(fullPath);
      } else if (entry.isFile()) {
        files.push(normalizeRepositoryPath(path.relative(root, fullPath)));
      }
    }
  };

  visit(root);
  return files.sort(compareRepositoryPaths);
}

function filterGitIgnoredPaths(root, paths) {
  if (paths.length === 0) return paths;

  try {
    const output = execFileSync(gitExecutable(), ["check-ignore", "--stdin", "-z", "--"], {
      cwd: root,
      input: Buffer.from(`${paths.join("\0")}\0`, "utf8"),
      maxBuffer: Math.max(1024 * 1024, paths.join("\0").length * 2),
      env: trustedCommandEnvironment(),
      stdio: ["pipe", "pipe", "ignore"],
    });
    const ignored = new Set(output.toString("utf8").split("\0").filter(Boolean));
    return paths.filter((relativePath) => !ignored.has(relativePath));
  } catch (error) {
    // A fixture may be a plain directory rather than a Git checkout. In that
    // case there is no ignore policy to apply, and the filesystem view keeps
    // its historical behaviour.
    if (error?.status === 1 || error?.status === 128) return paths;
    throw error;
  }
}

function createView({ files, directories = [], readBinary, mode, ref = null, symlinks = [], blobIds = new Map() }) {
  const fileList = [...new Set(files.map(normalizeRepositoryPath))].sort(compareRepositoryPaths);
  const fileSet = new Set(fileList);
  const symlinkSet = new Set([...symlinks].map(normalizeRepositoryPath));
  const directorySet = new Set(directories.map(normalizeRepositoryPath).filter(Boolean));
  for (const file of fileList) {
    const parts = file.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      directorySet.add(parts.slice(0, index).join("/"));
    }
  }

  const listFiles = (prefix = "") => {
    const normalizedPrefix = normalizeRepositoryPath(prefix);
    if (!normalizedPrefix) {
      return [...fileList];
    }
    const prefixWithSlash = `${normalizedPrefix}/`;
    return fileList.filter((file) => file.startsWith(prefixWithSlash));
  };

  const exists = (relativePath) => {
    const normalizedPath = normalizeRepositoryPath(relativePath);
    return fileSet.has(normalizedPath) || directorySet.has(normalizedPath);
  };

  const readText = (relativePath) => readBinary(relativePath).toString("utf8");
  const rootFiles = () => fileList.filter((file) => !file.includes("/"));
  const rootDirectories = () => [...new Set([
    ...[...directorySet].filter((directory) => !directory.includes("/")),
    ...fileList.filter((file) => file.includes("/")).map((file) => file.slice(0, file.indexOf("/"))),
  ])].sort(compareRepositoryPaths);
  const listDirectories = (prefix = "") => {
    const normalizedPrefix = normalizeRepositoryPath(prefix);
    if (!normalizedPrefix) return [...directorySet].sort(compareRepositoryPaths);
    return [...directorySet].filter((directory) => directory.startsWith(`${normalizedPrefix}/`)).sort(compareRepositoryPaths);
  };

  return Object.freeze({
    mode,
    ref,
    blobId: (relativePath) => blobIds.get(normalizeRepositoryPath(relativePath)) ?? null,
    exists,
    isFile: (relativePath) => fileSet.has(normalizeRepositoryPath(relativePath)),
    isSymlink: (relativePath) => symlinkSet.has(normalizeRepositoryPath(relativePath)),
    isDirectory: (relativePath) => directorySet.has(normalizeRepositoryPath(relativePath)),
    readBinary,
    readText,
    listFiles,
    listPathsUnder: listFiles,
    listDirectories,
    rootFiles,
    rootDirectories,
  });
}

export function createFilesystemRepositoryView(root = process.cwd(), { snapshotExtensions = [] } = {}) {
  const repositoryRoot = assertSafeDirectoryRoot(root, { label: "filesystem repository root" });
  const filesystemFiles = listFilesystemFiles(repositoryRoot);
  const files = filterGitIgnoredPaths(repositoryRoot, filesystemFiles);
  const directories = [];
  const visitDirectories = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if ([".git", ".next", ".vercel", ".gitnexus", ".playwright-mcp", ".codex-remote-attachments", "node_modules"].includes(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      directories.push(normalizeRepositoryPath(path.relative(repositoryRoot, fullPath)));
      visitDirectories(fullPath);
    }
  };
  visitDirectories(repositoryRoot);
  const visibleDirectories = filterGitIgnoredPaths(repositoryRoot, directories);
  const snapshot = new Map();
  const extensions = new Set(snapshotExtensions.map((extension) => extension.toLowerCase()));
  for (const relativePath of files) {
    if (!extensions.has(path.extname(relativePath).toLowerCase())) continue;
    const absolutePath = resolvePathWithinRoot(repositoryRoot, relativePath, { label: "filesystem repository path" });
    try {
      snapshot.set(relativePath, fs.readFileSync(absolutePath));
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
  }
  const visibleFiles = extensions.size > 0
    ? files.filter((relativePath) => !extensions.has(path.extname(relativePath).toLowerCase()) || snapshot.has(relativePath))
    : files;
  return createView({
    mode: "filesystem",
    files: visibleFiles,
    directories: visibleDirectories,
    readBinary(relativePath) {
      const normalizedPath = normalizeRepositoryPath(relativePath);
      if (snapshot.has(normalizedPath)) return snapshot.get(normalizedPath);
      return fs.readFileSync(resolvePathWithinRoot(repositoryRoot, normalizedPath, { label: "filesystem repository path" }));
    },
  });
}

export function partitionGitBlobBatches(blobEntries, targetBytes = DEFAULT_BATCH_CONTENT_TARGET_BYTES) {
  if (!Number.isSafeInteger(targetBytes) || targetBytes <= 0) {
    throw new Error(`Git blob batch target must be a positive safe integer: ${targetBytes}`);
  }

  const batches = [];
  let currentEntries = [];
  let currentContentBytes = 0;

  const flush = () => {
    if (currentEntries.length === 0) return;
    batches.push({ entries: currentEntries, contentBytes: currentContentBytes });
    currentEntries = [];
    currentContentBytes = 0;
  };

  for (const entry of blobEntries) {
    if (!entry || typeof entry.objectId !== "string" || !Number.isSafeInteger(entry.size) || entry.size < 0) {
      throw new Error(`Invalid Git blob entry: ${JSON.stringify(entry)}`);
    }

    if (entry.size > targetBytes) {
      flush();
      batches.push({ entries: [entry], contentBytes: entry.size });
      continue;
    }

    if (currentEntries.length > 0 && currentContentBytes + entry.size > targetBytes) {
      flush();
    }

    currentEntries.push(entry);
    currentContentBytes += entry.size;
  }

  flush();
  return batches;
}

function readGitBlobBatch(repositoryRoot, entries, executeGit = execFileSync) {
  const objectIds = entries.map((entry) => entry.objectId);
  const maxBuffer = entries.reduce(
    (total, entry) => total + entry.size,
    entries.length * BATCH_HEADER_MARGIN_BYTES + BATCH_OUTPUT_MARGIN_BYTES,
  );
  const batchOutput = executeGit("git", ["cat-file", "--batch"], {
    cwd: repositoryRoot,
    input: Buffer.from(`${objectIds.join("\n")}\n`, "utf8"),
    maxBuffer,
  });
  const blobs = new Map();
  let offset = 0;

  for (const entry of entries) {
    const headerEnd = batchOutput.indexOf(10, offset);
    if (headerEnd < 0) throw new Error(`Git blob batch header is missing for ${entry.objectId}`);
    const header = batchOutput.toString("utf8", offset, headerEnd).split(" ");
    if (header[1] !== "blob") {
      throw new Error(`Expected a Git blob for ${entry.objectId}, received ${header.slice(1).join(" ")}`);
    }
    const size = Number(header[2]);
    if (!Number.isSafeInteger(size) || size !== entry.size) {
      throw new Error(`Git blob size mismatch for ${entry.objectId}`);
    }
    const contentStart = headerEnd + 1;
    const contentEnd = contentStart + size;
    if (contentEnd >= batchOutput.length || batchOutput[contentEnd] !== 10) {
      throw new Error(`Git blob batch content is truncated for ${entry.objectId}`);
    }
    blobs.set(entry.objectId, Buffer.from(batchOutput.subarray(contentStart, contentEnd)));
    offset = contentEnd + 1;
  }

  return blobs;
}

export function createGitRepositoryView(
  ref,
  root = process.cwd(),
  { batchContentTargetBytes = DEFAULT_BATCH_CONTENT_TARGET_BYTES, gitExecutor = execFileSync } = {},
) {
  if (!ref) {
    throw new Error("A Git ref is required for a Git repository view.");
  }

  const repositoryRoot = path.resolve(root);
  const treeOutput = gitExecutor("git", ["ls-tree", "--full-tree", "-r", "-l", "-z", ref, "--"], {
    cwd: repositoryRoot,
    maxBuffer: GIT_TREE_OUTPUT_MAX_BUFFER_BYTES,
  });
  const objectByPath = new Map();
  const blobIdByPath = new Map();
  const symlinkPaths = new Set();
  const sizeByObject = new Map();
  for (const record of treeOutput.toString("utf8").split("\0").filter(Boolean)) {
    const separator = record.indexOf("\t");
    const header = record.slice(0, separator).split(/\s+/);
    const relativePath = normalizeRepositoryPath(record.slice(separator + 1));
    if (header[1] === "blob") {
      objectByPath.set(relativePath, header[2]);
      blobIdByPath.set(relativePath, header[2]);
      if (header[0] === "120000") symlinkPaths.add(relativePath);
      const size = Number(header[3]);
      if (!Number.isSafeInteger(size) || size < 0) {
        throw new Error(`Invalid Git tree blob size for ${relativePath}: ${header[3]}`);
      }
      const knownSize = sizeByObject.get(header[2]);
      if (knownSize !== undefined && knownSize !== size) {
        throw new Error(`Git blob size mismatch for ${header[2]}`);
      }
      sizeByObject.set(header[2], size);
    }
  }

  const blobsByObject = new Map();
  const batches = partitionGitBlobBatches(
    [...sizeByObject.entries()].map(([objectId, size]) => ({ objectId, size })),
    batchContentTargetBytes,
  );
  const batchByObject = new Map();
  for (const batch of batches) {
    for (const entry of batch.entries) batchByObject.set(entry.objectId, batch);
  }
  const loadedBatches = new Set();

  const files = [...objectByPath.keys()];

  return createView({
    mode: "git",
    ref,
    symlinks: symlinkPaths,
    files,
    blobIds: blobIdByPath,
    readBinary(relativePath) {
      const normalizedPath = normalizeRepositoryPath(relativePath);
      const objectId = objectByPath.get(normalizedPath);
      if (!objectId) {
        throw new Error(`Git repository view file is missing: ${normalizedPath}`);
      }
      const batch = batchByObject.get(objectId);
      if (!batch) throw new Error(`Git repository view blob is missing: ${objectId}`);
      if (!loadedBatches.has(batch)) {
        for (const [loadedObjectId, blob] of readGitBlobBatch(repositoryRoot, batch.entries, gitExecutor)) {
          blobsByObject.set(loadedObjectId, blob);
        }
        loadedBatches.add(batch);
      }
      if (!blobsByObject.has(objectId)) {
        throw new Error(`Git repository view blob was not loaded: ${objectId}`);
      }
      return blobsByObject.get(objectId);
    },
  });
}

export function createIndexRepositoryView(
  root = process.cwd(),
  { batchContentTargetBytes = DEFAULT_BATCH_CONTENT_TARGET_BYTES, gitExecutor = execFileSync } = {},
) {
  const repositoryRoot = path.resolve(root);
  const indexOutput = gitExecutor("git", ["ls-files", "--stage", "-z", "--"], {
    cwd: repositoryRoot,
  });
  const objectByPath = new Map();
  const sizeByObject = new Map();
  const symlinks = new Set();
  const stagedObjects = [];
  for (const record of indexOutput.toString("utf8").split("\0").filter(Boolean)) {
    const separator = record.indexOf("\t");
    if (separator < 0) throw new Error("Git index entry is missing its path separator.");
    const [mode, objectId, stage] = record.slice(0, separator).split(" ");
    if (stage !== "0") {
      throw new Error(`Cannot read an unmerged Git index entry: ${record.slice(separator + 1)}`);
    }
    const relativePath = normalizeRepositoryPath(record.slice(separator + 1));
    objectByPath.set(relativePath, objectId);
    if (mode === "120000") symlinks.add(relativePath);
    stagedObjects.push(objectId);
  }

  const uniqueObjectIds = [...new Set(stagedObjects)];
  if (uniqueObjectIds.length > 0) {
    const metadataOutput = gitExecutor("git", ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], {
      cwd: repositoryRoot,
      input: Buffer.from(`${uniqueObjectIds.join("\n")}\n`, "utf8"),
      maxBuffer: Math.max(1024 * 1024, uniqueObjectIds.length * 128),
    });
    const metadataLines = metadataOutput.toString("utf8").trimEnd().split(/\r?\n/);
    if (metadataLines.length !== uniqueObjectIds.length) {
      throw new Error("Git index blob metadata is incomplete.");
    }
    for (const line of metadataLines) {
      const [objectId, type, rawSize] = line.split(" ");
      const size = Number(rawSize);
      if (type !== "blob" || !Number.isSafeInteger(size) || size < 0) {
        throw new Error(`Invalid staged Git blob metadata: ${line}`);
      }
      sizeByObject.set(objectId, size);
    }
  }

  const blobsByObject = new Map();
  const batches = partitionGitBlobBatches(
    uniqueObjectIds.map((objectId) => ({ objectId, size: sizeByObject.get(objectId) })),
    batchContentTargetBytes,
  );
  const batchByObject = new Map();
  for (const batch of batches) for (const entry of batch.entries) batchByObject.set(entry.objectId, batch);
  const loadedBatches = new Set();

  return createView({
    mode: "index",
    files: [...objectByPath.keys()],
    blobIds: objectByPath,
    symlinks,
    readBinary(relativePath) {
      const normalizedPath = normalizeRepositoryPath(relativePath);
      const objectId = objectByPath.get(normalizedPath);
      if (!objectId) throw new Error(`Git index view file is missing: ${normalizedPath}`);
      const batch = batchByObject.get(objectId);
      if (!batch) throw new Error(`Git index view blob is missing: ${objectId}`);
      if (!loadedBatches.has(batch)) {
        for (const [loadedObjectId, blob] of readGitBlobBatch(repositoryRoot, batch.entries, gitExecutor)) {
          blobsByObject.set(loadedObjectId, blob);
        }
        loadedBatches.add(batch);
      }
      if (!blobsByObject.has(objectId)) throw new Error(`Git index view blob was not loaded: ${objectId}`);
      return blobsByObject.get(objectId);
    },
  });
}

export function createRepositoryView({ root = process.cwd(), ref, ...options } = {}) {
  return ref ? createGitRepositoryView(ref, root, options) : createFilesystemRepositoryView(root, options);
}

export function parseNamedOption(argv, name) {
  const prefix = `--${name}=`;
  const argument = argv.find((value) => value.startsWith(prefix));
  return argument ? argument.slice(prefix.length) : null;
}

export function parseRepositoryRef(argv = process.argv.slice(2)) {
  return parseNamedOption(argv, "ref");
}

export function resolveRepositoryRef(ref, root) {
  if (!ref) throw new Error("REF Git obligatoire : utiliser --ref=<sha|HEAD>.");
  const git = (args) => execFileSync(gitExecutable(), args, {
    cwd: root, encoding: "utf8", env: trustedCommandEnvironment(),
  }).trim();
  const resolved = git(["rev-parse", "--verify", `${ref}^{commit}`]);
  const head = git(["rev-parse", "HEAD"]);
  return { requested: ref, resolved, head, status: resolved === head ? "CURRENT_AT_GENERATION" : "HISTORICAL_SNAPSHOT" };
}
