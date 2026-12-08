import fs from "node:fs/promises";
import path from "node:path";

export async function acquireCaptureRunWriteLock(runDirectory) {
  const lockPath = path.join(runDirectory, ".run-manifest.write.lock");
  let handle;
  try {
    handle = await fs.open(lockPath, "wx");
    await handle.writeFile(JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() }));
  } catch (error) {
    await handle?.close().catch(() => undefined);
    if (error?.code === "EEXIST") throw new Error("Capture run is already being written or reviewed.");
    throw error;
  }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    await handle.close();
    await fs.unlink(lockPath);
  };
}
