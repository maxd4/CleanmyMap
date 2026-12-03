import assert from "node:assert/strict";
import test from "node:test";

import { WebhookAsymmetric, WebhookAsymmetricSigner } from "standardwebhooks";

const ED25519_ORDER = BigInt("0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed");

function addGroupOrder(signature) {
  const result = Uint8Array.from(signature);
  let carry = ED25519_ORDER;
  for (let index = 32; index < 64; index += 1) {
    const sum = BigInt(result[index]) + (carry & 0xffn);
    result[index] = Number(sum & 0xffn);
    carry = (carry >> 8n) + (sum >> 8n);
  }
  assert.equal(carry, 0n, "the altered scalar remains within the signature width");
  return result;
}

test("Clerk standardwebhooks keeps CommonJS loading and rejects invalid/non-canonical Ed25519 signatures", () => {
  const seed = Buffer.alloc(32, 0x42);
  const signer = new WebhookAsymmetricSigner(`whsk_${seed.toString("base64")}`);
  const verifier = new WebhookAsymmetric("endpoint-test", [signer.publicKey()]);
  const payload = JSON.stringify({ type: "user.updated", data: { id: "user_test" } });
  const messageId = "msg_test";
  const timestamp = new Date();
  const timestampSeconds = String(Math.floor(timestamp.getTime() / 1000));
  const signature = signer.sign("endpoint-test", messageId, timestamp, payload);
  const headers = {
    "webhook-id": messageId,
    "webhook-timestamp": timestampSeconds,
    "webhook-signature": signature,
  };

  assert.deepEqual(verifier.verify(payload, headers), JSON.parse(payload));

  const validSignatureBytes = Buffer.from(signature.slice("v2a,".length), "base64");
  const invalidSignatureBytes = Buffer.from(validSignatureBytes);
  invalidSignatureBytes[0] ^= 0x01;
  assert.throws(() => verifier.verify(payload, {
    ...headers,
    "webhook-signature": WebhookAsymmetric.formatSignature(invalidSignatureBytes),
  }), /No matching signature found/);

  const nonCanonical = addGroupOrder(validSignatureBytes);
  assert.throws(() => verifier.verify(payload, {
    ...headers,
    "webhook-signature": WebhookAsymmetric.formatSignature(nonCanonical),
  }), /No matching signature found/);
});
