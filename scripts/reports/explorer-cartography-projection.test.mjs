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

test("accepts same-origin routes with queries or fragments and rejects unsafe route forms", () => {
  assert.equal(validateExplorerCartographyRecord({ ...approved, route: "/ok?x=1" }), true);
  assert.equal(validateExplorerCartographyRecord({ ...approved, route: "/ok#hash" }), true);
  assert.equal(validateExplorerCartographyRecord({ ...approved, route: "//evil.example" }), false);
  assert.equal(validateExplorerCartographyRecord({ ...approved, route: "/a\\b" }), false);
  assert.equal(validateExplorerCartographyRecord({ ...approved, route: "/ok path" }), false);
  assert.equal(validateExplorerCartographyRecord({ ...approved, route: "/ok\npath" }), false);
  assert.deepEqual(
    createExplorerCartographyPublicProjection([
      { ...approved, pageId: "protocol-relative", route: "//evil.example" },
      { ...approved, pageId: "backslash", route: "/a\\b" },
      { ...approved, pageId: "space", route: "/ok path" },
      { ...approved, pageId: "newline", route: "/ok\npath" },
    ]),
    [],
  );
});

test("excludes every duplicate page id and keeps relations only to present approved unique pages", () => {
  const source = {
    ...approved,
    relations: [
      { targetPageId: "unique", type: "MENU" },
      { targetPageId: "missing", type: "RELATED" },
      { targetPageId: "unapproved", type: "RELATED" },
      { targetPageId: "duplicate", type: "RELATED" },
    ],
  };
  const projection = createExplorerCartographyPublicProjection([
    { ...source, pageId: "source" },
    { ...approved, pageId: "unique", title: "Unique", route: "/unique", relations: [] },
    { ...approved, pageId: "duplicate", title: "First duplicate", route: "/duplicate-a", relations: [] },
    { ...approved, pageId: "duplicate", title: "Second duplicate", route: "/duplicate-b", relations: [] },
    { ...approved, pageId: "unapproved", editorialDecision: "REVIEW", route: "/unapproved", relations: [] },
  ]);

  assert.deepEqual(projection.map(({ pageId }) => pageId), ["source", "unique"]);
  assert.deepEqual(projection[0].relations, [{ targetPageId: "unique", type: "MENU" }]);
});
