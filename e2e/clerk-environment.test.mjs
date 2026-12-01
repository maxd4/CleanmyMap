import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { loadWebEnvironment } from "./clerk-environment.mjs";

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "cleanmymap-clerk-env-"));
  return {
    root,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
    write(file, content) {
      const target = path.join(root, file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    },
  };
}

const filePair = `CLERK_SECRET_KEY=sk_test_from_file\nNEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_from_file\nE2E_CLERK_USER_EMAIL=${["qa", "@example.invalid"].join("")}\n`;

test("loads the candidate-local environment and reports source without values", () => {
  const candidate = fixture();
  try {
    candidate.write("apps/web/.env.local", filePair);
    const environment = {};
    const source = loadWebEnvironment({ workingDirectory: candidate.root, environment });
    assert.deepEqual(source, { envFileSource: "candidate", clerkKeySource: "file", envFileLoaded: true });
    assert.equal(environment.CLERK_SECRET_KEY, "sk_test_from_file");
    assert.equal(environment.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, "pk_test_from_file");
    assert.equal(environment.E2E_CLERK_USER_EMAIL, "qa@example.invalid");
  } finally {
    candidate.cleanup();
  }
});

test("temporary lifecycle leaves a configured persistent test email unused", () => {
  const candidate = fixture();
  try {
    candidate.write("apps/web/.env.local", filePair);
    const environment = { CMM_E2E_CLERK_LIFECYCLE: "TEMPORARY" };
    loadWebEnvironment({ workingDirectory: candidate.root, environment });
    assert.equal(environment.E2E_CLERK_USER_EMAIL, undefined);
    assert.equal(environment.CLERK_SECRET_KEY, "sk_test_from_file");
    assert.equal(environment.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, "pk_test_from_file");
  } finally {
    candidate.cleanup();
  }
});

test("loads canonical local environment for a verified dynamic candidate without copying it", () => {
  const canonical = fixture();
  const candidate = fixture();
  try {
    canonical.write("apps/web/.env.local", filePair);
    const environment = {
      CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE",
      CMM_DYNAMIC_CANDIDATE_ROOT: candidate.root,
      CMM_CANONICAL_REPO_ROOT: canonical.root,
    };
    const source = loadWebEnvironment({ workingDirectory: candidate.root, environment });
    assert.deepEqual(source, { envFileSource: "canonical-fallback", clerkKeySource: "file", envFileLoaded: true });
    assert.equal(environment.CLERK_SECRET_KEY, "sk_test_from_file");
    assert.equal(environment.E2E_CLERK_USER_EMAIL, "qa@example.invalid");
    assert.equal(existsSync(path.join(candidate.root, "apps/web/.env.local")), false);
  } finally {
    canonical.cleanup();
    candidate.cleanup();
  }
});

test("uses a complete inherited Clerk pair and never mixes a partial override with the file", () => {
  const candidate = fixture();
  try {
    candidate.write("apps/web/.env.local", filePair);
    const inheritedPair = {
      CLERK_SECRET_KEY: "sk_test_inherited",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_inherited",
    };
    assert.deepEqual(loadWebEnvironment({ workingDirectory: candidate.root, environment: inheritedPair }), {
      envFileSource: "candidate",
      clerkKeySource: "inherited",
      envFileLoaded: true,
    });
    assert.equal(inheritedPair.CLERK_SECRET_KEY, "sk_test_inherited");
    assert.throws(
      () => loadWebEnvironment({ workingDirectory: candidate.root, environment: { CLERK_SECRET_KEY: "sk_test_partial" } }),
      /CLERK_CREDENTIAL_SOURCE_MISMATCH/,
    );
  } finally {
    candidate.cleanup();
  }
});

test("rejects a dynamic candidate fallback whose declared root differs from its working tree", () => {
  const canonical = fixture();
  const candidate = fixture();
  try {
    canonical.write("apps/web/.env.local", filePair);
    assert.throws(
      () => loadWebEnvironment({
        workingDirectory: candidate.root,
        environment: {
          CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE",
          CMM_DYNAMIC_CANDIDATE_ROOT: canonical.root,
          CMM_CANONICAL_REPO_ROOT: canonical.root,
        },
      }),
      /CLERK_ENV_CANDIDATE_IDENTITY_INVALID/,
    );
  } finally {
    canonical.cleanup();
    candidate.cleanup();
  }
});
