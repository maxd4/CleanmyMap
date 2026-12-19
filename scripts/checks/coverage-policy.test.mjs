import assert from "node:assert/strict";
import test from "node:test";

import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_SUSPENDED,
  createCoverageEnforcementPolicy,
  validateCoverageEnforcementPolicy,
} from "./coverage-policy.mjs";

test("constructs and validates suspended and enforced coverage policies", () => {
  assert.equal(COVERAGE_ENFORCEMENT_SUSPENDED, true);
  assert.deepEqual(COVERAGE_ENFORCEMENT_POLICY, createCoverageEnforcementPolicy(true));

  for (const [suspended, state] of [[true, "OBSERVE"], [false, "ENFORCE"]]) {
    const policy = createCoverageEnforcementPolicy(suspended);
    assert.equal(validateCoverageEnforcementPolicy(policy), policy);
    assert.equal(policy.suspension.active, suspended);
    assert.equal(policy.scopes.web.candidateFiles.state, state);
    assert.equal(policy.scopes.mobile.state, state);
    if (suspended) {
      assert.equal(policy.scopes.web.candidateFiles.activation, null);
      assert.equal(policy.scopes.mobile.activation, null);
    } else {
      assert.match(policy.scopes.web.candidateFiles.activation.sourceCommit, /^[0-9a-f]{40}$/);
      assert.match(policy.scopes.mobile.activation.sourceCommit, /^[0-9a-f]{40}$/);
    }
    assert.equal(policy.scopes.node.state, "OBSERVE");
    assert.equal(policy.scopes.python.state, "OBSERVE");
  }
});
