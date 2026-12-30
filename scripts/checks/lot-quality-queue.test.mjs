import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  acquireLotQualityLock,
  releaseLotQualityLock,
  withLotQualityLock,
} from "./lot-quality-queue.mjs";

function makeTempLockFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-lot-quality-queue-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "cleanmymap-lot-quality.lock");
}

test("acquires and releases the queue lock cleanly", (t) => {
  const lockFile = makeTempLockFile(t);
  const lock = acquireLotQualityLock({ lockFile, fileCount: 3, timeoutMs: 0 });
  assert.equal(lock.nested, false);
  assert.equal(fs.existsSync(lockFile), true);
  assert.equal(lock.release(), true);
  assert.equal(fs.existsSync(lockFile), false);
});

test("allows nested re-entry when CMM_LOT_QUALITY_LOCK_TOKEN matches", async (t) => {
  const lockFile = makeTempLockFile(t);
  let nestedFlag = false;
  await withLotQualityLock({ lockFile, fileCount: 2, timeoutMs: 0 }, async () => {
    const inner = acquireLotQualityLock({ lockFile, fileCount: 1, timeoutMs: 0 });
    nestedFlag = inner.nested;
    assert.equal(inner.release(), true);
  });
  assert.equal(nestedFlag, true);
  assert.equal(fs.existsSync(lockFile), false);
});

test("throws LOT_QUALITY_QUEUE_BUSY on timeout while a live PID holds the lock", (t) => {
  const lockFile = makeTempLockFile(t);
  const lock = acquireLotQualityLock({ lockFile, fileCount: 4, timeoutMs: 0 });
  t.after(() => { try { lock.release(); } catch { /* already released */ } });
  let waitNotified = false;
  assert.throws(
    () =>
      acquireLotQualityLock({
        lockFile,
        fileCount: 2,
        timeoutMs: 0,
        onWait: () => { waitNotified = true; },
      }),
    /LOT_QUALITY_QUEUE_BUSY/,
  );
  assert.equal(waitNotified, true);
});

test("recovers a stale lock left behind by a dead PID", (t) => {
  const lockFile = makeTempLockFile(t);
  const staleOwner = {
    version: 1,
    pid: 999_999,
    host: os.hostname(),
    token: "00000000-0000-4000-8000-000000000000",
    fileCount: 5,
    startedAt: new Date(Date.now() - 60_000).toISOString(),
  };
  fs.writeFileSync(lockFile, `${JSON.stringify(staleOwner)}\n`, "utf8");
  const recovered = acquireLotQualityLock({ lockFile, fileCount: 1, timeoutMs: 500 });
  assert.equal(recovered.owner.pid, process.pid);
  assert.equal(recovered.release(), true);
  assert.equal(fs.existsSync(lockFile), false);
});

test("refuses to release when the owner token does not match", (t) => {
  const lockFile = makeTempLockFile(t);
  const lock = acquireLotQualityLock({ lockFile, fileCount: 1, timeoutMs: 0 });
  t.after(() => { try { lock.release(); } catch { /* cleanup */ } });
  assert.throws(
    () => releaseLotQualityLock({ file: lockFile, token: "wrong-token-value-1234" }),
    /LOT_QUALITY_QUEUE_RELEASE_REFUSED/,
  );
  assert.equal(fs.existsSync(lockFile), true);
});

test("releases the lock when the wrapped async work rejects", async (t) => {
  const lockFile = makeTempLockFile(t);
  await assert.rejects(
    withLotQualityLock({ lockFile, fileCount: 1, timeoutMs: 0 }, async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.equal(fs.existsSync(lockFile), false);
});
