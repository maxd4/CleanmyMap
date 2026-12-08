import assert from "node:assert/strict";
import test from "node:test";

import { writeJsonInChunks, writeSerializedJsonInChunks } from "./json-stream.mjs";
import { serialize } from "./run-quality-audit.mjs";

test("writeSerializedJsonInChunks reproduit serialize() sans cloner ni dépasser la limite V8", () => {
  const shared = { nested: [1, 2] };
  const payload = {
    undef: undefined,
    finite: 42,
    infinite: Number.POSITIVE_INFINITY,
    big: 123n,
    err: Object.assign(new Error("boom"), { code: "E_BOOM" }),
    set: new Set(["a", undefined, shared]),
    map: new Map([["k", undefined], [2, shared]]),
    list: [undefined, shared, shared],
  };

  const chunks = [];
  writeSerializedJsonInChunks(payload, (chunk) => chunks.push(chunk), {
    eagerArraySplitLength: 1,
    flushThreshold: 16,
  });
  assert.equal(Buffer.concat(chunks).toString("utf8"), `${JSON.stringify(serialize(payload))}\n`);

  const circular = { name: "cycle" };
  circular.self = circular;
  const circularChunks = [];
  writeSerializedJsonInChunks(circular, (chunk) => circularChunks.push(chunk), { flushThreshold: 8 });
  assert.equal(Buffer.concat(circularChunks).toString("utf8"), `${JSON.stringify(serialize(circular))}\n`);

  const boundedChunks = [];
  writeSerializedJsonInChunks({ ok: [1, 2, 3] }, (chunk) => boundedChunks.push(chunk), {
    stringify: (value, replacer) => {
      const serialized = JSON.stringify(value, replacer);
      if (serialized && serialized.length > 6 && value !== null && typeof value === "object") {
        throw new RangeError("Invalid string length");
      }
      return serialized;
    },
    eagerArraySplitLength: 1000,
    flushThreshold: 8,
  });
  assert.equal(Buffer.concat(boundedChunks).toString("utf8"), "{\"ok\":[1,2,3]}\n");
});

test("writeJsonInChunks propage les erreurs non gérées", () => {
  assert.throws(() => writeJsonInChunks("primitive", () => {}, {
    stringify: () => { throw new RangeError("Invalid string length"); },
  }), RangeError);
});
