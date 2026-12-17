import fs from "node:fs";
import path from "node:path";
import fsp from "node:fs/promises";
import { randomUUID } from "node:crypto";

function normalizedPath(value) {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isPortableAbsolute(value) {
  return path.isAbsolute(value) || path.posix.isAbsolute(value) || path.win32.isAbsolute(value);
}

function validatePathValue(value, label) {
  const raw = String(value ?? "");
  const normalized = raw.replaceAll("\\", "/");
  if (!normalized || normalized.includes("\0")) {
    throw new Error(`Unsafe path supplied for ${label}.`);
  }
  return normalized;
}

function assertBoundedRegularFile(stat, filePath, maxBytes) {
  if (!stat.isFile() || stat.size > maxBytes) {
    throw new Error(`Unsafe file or file exceeds ${maxBytes} bytes: ${filePath}`);
  }
}

function assertPathMatchesHandle(filePath, handleStat, label) {
  const pathStat = fs.lstatSync(filePath);
  if (pathStat.isSymbolicLink() || !pathStat.isFile()
    || pathStat.dev !== handleStat.dev || pathStat.ino !== handleStat.ino) {
    throw new Error(`File changed while opening ${label}: ${filePath}`);
  }
}

// Keep the verified descriptor open so callers can stream the same file.
export function openRegularFileNoFollowSync(filePath, { maxBytes = Number.MAX_SAFE_INTEGER, label = "file" } = {}) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
  const descriptor = fs.openSync(filePath, flags);
  try {
    const stat = fs.fstatSync(descriptor);
    assertBoundedRegularFile(stat, filePath, maxBytes);
    assertPathMatchesHandle(filePath, stat, label);
    return { descriptor, stat };
  } catch (error) {
    fs.closeSync(descriptor);
    throw error;
  }
}

export function readFileNoFollowSync(filePath, { maxBytes = 16 * 1024, label = "file" } = {}) {
  let descriptor;
  try {
    const opened = openRegularFileNoFollowSync(filePath, { maxBytes, label });
    descriptor = opened.descriptor;
    const before = opened.stat;
    const bytes = fs.readFileSync(descriptor);
    const after = fs.fstatSync(descriptor);
    if (after.dev !== before.dev || after.ino !== before.ino || bytes.byteLength > maxBytes) {
      throw new Error(`File changed while reading ${label}: ${filePath}`);
    }
    return { bytes, stat: after };
  } catch (error) {
    if (error?.code === "ELOOP") throw new Error(`Refusing symbolic-link ${label}: ${filePath}`);
    throw error;
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

export async function readFileNoFollow(filePath, { maxBytes = 16 * 1024, label = "file" } = {}) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
  let handle;
  try {
    handle = await fsp.open(filePath, flags);
    const before = await handle.stat();
    assertBoundedRegularFile(before, filePath, maxBytes);
    assertPathMatchesHandle(filePath, before, label);
    const bytes = await handle.readFile();
    const after = await handle.stat();
    if (after.dev !== before.dev || after.ino !== before.ino || bytes.byteLength > maxBytes) {
      throw new Error(`File changed while reading ${label}: ${filePath}`);
    }
    return { bytes, stat: after };
  } catch (error) {
    if (error?.code === "ELOOP") throw new Error(`Refusing symbolic-link ${label}: ${filePath}`);
    throw error;
  } finally {
    await handle?.close();
  }
}

export function unlinkIfUnchangedSync(filePath, expectedStat, { label = "file", allowSymlink = false, expectedBytes } = {}) {
  const quarantinePath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.remove-${randomUUID()}`);
  fs.renameSync(filePath, quarantinePath);
  let captured;
  try {
    captured = fs.lstatSync(quarantinePath);
    const sameObject = captured.dev === expectedStat.dev && captured.ino === expectedStat.ino;
    let sameContent = expectedBytes === undefined;
    if (expectedBytes !== undefined) {
      try {
        sameContent = readFileNoFollowSync(quarantinePath, { maxBytes: Math.max(expectedBytes.byteLength, 1), label }).bytes.equals(expectedBytes);
      } catch { sameContent = false; }
    }
    if (!sameObject || !sameContent || (!allowSymlink && (!captured.isFile() || captured.isSymbolicLink()))) {
      try {
        let destinationExists = false;
        try { fs.lstatSync(filePath); destinationExists = true; }
        catch (error) { if (error?.code !== "ENOENT") throw error; }
        if (!destinationExists) fs.renameSync(quarantinePath, filePath);
      } catch (restoreError) {
        throw new Error(`Changed ${label} was preserved at ${quarantinePath}; restore failed: ${restoreError.message}`);
      }
      return false;
    }
    fs.unlinkSync(quarantinePath);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") throw error;
    throw error;
  }
}

export function removeDirectoryIfUnchangedSync(directoryPath, expectedStat, { label = "directory" } = {}) {
  const quarantinePath = path.join(path.dirname(directoryPath), `.${path.basename(directoryPath)}.remove-${randomUUID()}`);
  fs.renameSync(directoryPath, quarantinePath);
  const captured = fs.lstatSync(quarantinePath);
  if (!captured.isDirectory() || captured.isSymbolicLink()
    || captured.dev !== expectedStat.dev || captured.ino !== expectedStat.ino) {
    try {
      let destinationExists = false;
      try { fs.lstatSync(directoryPath); destinationExists = true; }
      catch (error) { if (error?.code !== "ENOENT") throw error; }
      if (!destinationExists) fs.renameSync(quarantinePath, directoryPath);
    } catch (restoreError) {
      throw new Error(`Changed ${label} was preserved at ${quarantinePath}; restore failed: ${restoreError.message}`);
    }
    return false;
  }
  fs.rmSync(quarantinePath, { recursive: true, force: false });
  return true;
}

function assertNoSymlinkInPath(value, { label = "path" } = {}) {
  const absolute = path.resolve(validatePathValue(value, label));
  let current = absolute;
  while (true) {
    try {
      if (fs.lstatSync(current).isSymbolicLink()) {
        throw new Error(`Refusing a symbolic-link path for ${label}: ${value}`);
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return absolute;
}

export function assertSafeDirectoryRoot(value, { label = "directory root" } = {}) {
  const absolute = assertNoSymlinkInPath(value, { label });
  let stat;
  try {
    stat = fs.lstatSync(absolute);
  } catch (error) {
    throw new Error(`Unsafe ${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`Unsafe ${label}: expected a real directory: ${value}`);
  }
  const canonical = fs.realpathSync.native(absolute);
  if (normalizedPath(canonical) !== normalizedPath(absolute)) {
    throw new Error(`Unsafe ${label}: redirected path: ${value}`);
  }
  return absolute;
}

export function resolveLexicalPathWithinRoot(root, relativePath, { label = "relative path" } = {}) {
  const normalizedRoot = path.resolve(root);
  const normalized = validatePathValue(relativePath, label);
  const segments = normalized.split("/");
  if (isPortableAbsolute(normalized) || segments.includes("..")) {
    throw new Error(`Path escapes its ${label} root: ${relativePath}`);
  }
  const candidate = path.resolve(normalizedRoot, ...segments);
  const relative = path.relative(normalizedRoot, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Path escapes its ${label} root: ${relativePath}`);
  }
  return candidate;
}

export function resolvePathWithinRoot(root, relativePath, { label = "relative path" } = {}) {
  const normalizedRoot = assertNoSymlinkInPath(root, { label: `${label} root` });
  const candidate = resolveLexicalPathWithinRoot(normalizedRoot, relativePath, { label });
  return assertNoSymlinkInPath(candidate, { label });
}

export function assertSafeExternalPath(value, { label = "path" } = {}) {
  const normalized = validatePathValue(value, label);
  if (normalized.split("/").includes("..")) {
    throw new Error(`Path traversal is not allowed for ${label}.`);
  }
  return assertNoSymlinkInPath(normalized, { label });
}
