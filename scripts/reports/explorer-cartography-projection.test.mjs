import test from "node:test";
import assert from "node:assert/strict";
import {
  createExplorerCartographyPublicProjection,
  serializeExplorerCartographyPublicProjection,
  validateExplorerCartographyRecord,
} from "./explorer-cartography-projection.mjs";

const approved = {
  pageId: "explorer.home",
  title: "Accueil",
  route: "/",
  visibility: "PUBLIC",
  editorialDecision: "APPROVED",
  ambiguous: false,
  relations: [{ targetPageId: "explorer.actions", type: "MENU" }],
};

test("includes only explicitly approved, public, unambiguous rows and their approved relations", () => {
  const projection = createExplorerCartographyPublicProjection([
    approved,
    { ...approved, pageId: "explorer.actions", title: "Actions", route: "/actions", relations: [], publicationDecision: "APPROVED" },
    { ...approved, pageId: "private", editorialDecision: "INTERNAL" },
    { ...approved, pageId: "private-row", visibility: "PRIVATE" },
    { ...approved, pageId: "uncertain", ambiguous: true },
    { ...approved, pageId: "not-approved", editorialDecision: "REVIEW" },
  ]);
  assert.deepEqual(projection.map(({ pageId }) => pageId), ["explorer.actions", "explorer.home"]);
  assert.deepEqual(projection[1].relations, [{ targetPageId: "explorer.actions", type: "MENU" }]);
  assert.deepEqual(Object.keys(projection[1]).sort(), ["pageId", "relations", "route", "title"]);
});

test("fails closed on malformed inputs and serializes empty projections deterministically", () => {
  assert.equal(validateExplorerCartographyRecord(approved), true);
  assert.equal(validateExplorerCartographyRecord({ ...approved, editorialDecision: "REVIEW" }), false);
  assert.throws(() => createExplorerCartographyPublicProjection(null), /must be an array/);
  assert.equal(serializeExplorerCartographyPublicProjection([{ ...approved, editorialDecision: "APPROVED ", ambiguous: true }]), "[]\n");
});
