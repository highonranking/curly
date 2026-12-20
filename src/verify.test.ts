import assert from "node:assert/strict";
import test from "node:test";
import { compareSchemas } from "./verify.js";

test("reports matching schemas as clean", () => {
  assert.deepEqual(
    compareSchemas(
      {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      },
      {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      },
    ),
    [],
  );
});

test("classifies extra fields as additive", () => {
  const changes = compareSchemas(
    {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
    {
      type: "object",
      properties: {
        id: { type: "string" },
        label: { type: "string" },
      },
      required: ["id", "label"],
    },
  );
  assert.deepEqual(changes, [
    {
      kind: "additive",
      path: "$.label",
      message: "new field was added",
    },
  ]);
});

test("classifies removed required fields and type changes as breaking", () => {
  const removed = compareSchemas(
    {
      type: "object",
      properties: {
        id: { type: "string" },
        count: { type: "number" },
      },
      required: ["id", "count"],
    },
    {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  );
  assert.deepEqual(removed[0]?.kind, "breaking");
  assert.match(removed[0]?.message ?? "", /required field was removed/);

  const changed = compareSchemas(
    { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    { type: "object", properties: { id: { type: "number" } }, required: ["id"] },
  );
  assert.equal(changed[0]?.kind, "breaking");
  assert.match(changed[0]?.message ?? "", /type changed/);
});

test("treats non-null to null and nested array type changes as breaking", () => {
  const nullable = compareSchemas(
    { type: "string" },
    { type: "null" },
  );
  assert.equal(nullable[0]?.kind, "breaking");

  const nested = compareSchemas(
    { type: "array", items: { type: "string" } },
    { type: "array", items: { type: "number" } },
  );
  assert.equal(nested[0]?.path, "$[]");
});
