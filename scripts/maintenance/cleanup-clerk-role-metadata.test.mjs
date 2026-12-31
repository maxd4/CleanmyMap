import assert from "node:assert/strict";
import test from "node:test";
import {
  main,
  planClerkRoleMetadataCleanup,
  runClerkRoleMetadataCleanup,
} from "./cleanup-clerk-role-metadata.mjs";

test("planClerkRoleMetadataCleanup returns no patch for an already clean user", () => {
  const plan = planClerkRoleMetadataCleanup({
    id: "user-fixture-clean",
    privateMetadata: { unrelated: true },
    publicMetadata: { role: "admin", activeRole: "benevole", profile: "admin" },
  });
  assert.equal(plan.patch, null);
  assert.equal(plan.privateKeysRemoved, 0);
  assert.equal(plan.publicAlignments, 0);
});

test("removes selected private role keys and preserves every other key", () => {
  const plan = planClerkRoleMetadataCleanup({
    privateMetadata: { role: "admin", profile: "old", activeRole: "elu", keepMe: true },
    publicMetadata: { role: "admin", activeRole: "benevole", profile: "admin" },
  });
  assert.deepEqual(plan.patch, { privateMetadata: { role: null, profile: null, activeRole: null } });
  assert.equal(plan.privateKeysRemoved, 3);
  assert.equal(plan.patch.publicMetadata, undefined);
});

test("never includes publicMetadata.role in an alignment patch", () => {
  const plan = planClerkRoleMetadataCleanup({
    privateMetadata: {},
    publicMetadata: { role: "admin", activeRole: "not-a-role", profile: "benevole", keepMe: "yes" },
  });
  assert.deepEqual(plan.patch, { publicMetadata: { activeRole: "admin", profile: "admin" } });
  assert.equal(Object.hasOwn(plan.patch.publicMetadata, "role"), false);
});

test("preserves a lower active role that remains switchable for its granted role", () => {
  const plan = planClerkRoleMetadataCleanup({
    privateMetadata: {},
    publicMetadata: { role: "admin", activeRole: "scientifique", profile: "admin" },
  });
  assert.equal(plan.patch, null);
});

test("default dry-run paginates at 100 and never calls Clerk metadata mutation", async () => {
  const updates = [];
  const requests = [];
  const users = Array.from({ length: 101 }, (_, index) => ({
    id: `user-fixture-${index}`,
    emailAddresses: [{ emailAddress: `person-${index}@example.test` }],
    privateMetadata: { ...(index === 0 ? { role: "admin" } : {}) },
    publicMetadata: { role: "admin", activeRole: "admin", profile: "admin" },
  }));
  const client = {
    users: {
      getUserList: async (params) => {
        requests.push(params);
        const offset = params.startingAfter ? 100 : 0;
        return { data: users.slice(offset, offset + params.limit) };
      },
      updateUserMetadata: async (...args) => updates.push(args),
    },
  };
  const output = [];
  const counts = await runClerkRoleMetadataCleanup({ client, log: (value) => output.push(value) });

  assert.deepEqual(requests.map(({ limit }) => limit), [100, 100]);
  assert.equal(requests[1].startingAfter, "user-fixture-99");
  assert.equal(counts.usersAnalyses, 101);
  assert.equal(counts.usersAToNettoyer, 1);
  assert.equal(updates.length, 0);
  assert.equal(output.length, 1);
});

test("aggregated output contains no user ID or email", async () => {
  const output = [];
  await main([], {
    secretKey: "sk_test_fixture",
    client: {
      users: {
        getUserList: async () => ({
          data: [{
            id: "user-private-fixture-id",
            emailAddresses: [{ emailAddress: "private@example.test" }],
            privateMetadata: { role: "admin" },
            publicMetadata: { role: "admin" },
          }],
        }),
        updateUserMetadata: async () => assert.fail("dry-run must not mutate Clerk"),
      },
    },
    log: (value) => output.push(value),
  });
  assert.equal(output.length, 1);
  assert.doesNotMatch(output[0], /user-private-fixture-id|private@example\.test/);
  assert.deepEqual(Object.keys(JSON.parse(output[0])), [
    "usersAnalyses",
    "usersAToNettoyer",
    "clesPrivateRetirees",
    "alignementsPublic",
  ]);
});

test("an explicitly approved development apply sends only the planned anonymized metadata patch", async () => {
  const updates = [];
  const client = {
    users: {
      getUserList: async () => ({
        data: [{
          id: "user-fixture-apply",
          privateMetadata: { role: "admin", keepMe: true },
          publicMetadata: { role: "admin", activeRole: "admin", profile: "admin" },
        }],
      }),
      updateUserMetadata: async (...args) => updates.push(args),
    },
  };
  const output = [];
  await main(["--apply", "--owner-approved", "--environment=development"], {
    secretKey: "sk_test_fixture",
    client,
    log: (value) => output.push(value),
  });

  assert.deepEqual(updates, [["user-fixture-apply", { privateMetadata: { role: null } }]]);
  assert.doesNotMatch(output[0], /user-fixture-apply/);
});

test("apply requires owner approval and an environment-specific key confirmation", async () => {
  await assert.rejects(main(["--apply"], {
    secretKey: "sk_test_fixture",
    client: { users: { getUserList: async () => ({ data: [] }) } },
  }), /owner-approved/);
  await assert.rejects(main(["--apply", "--owner-approved", "--environment=development"], {
    secretKey: "sk_live_fixture",
    client: { users: { getUserList: async () => ({ data: [] }) } },
  }), /clé Clerk ne correspond pas/);
  await assert.rejects(main(["--apply", "--owner-approved", "--environment=production"], {
    secretKey: "sk_live_fixture",
    client: { users: { getUserList: async () => ({ data: [] }) } },
  }), /confirm-production-cleanup/);
});
