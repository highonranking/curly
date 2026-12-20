import assert from "node:assert/strict";
import test from "node:test";
import { generateMswHandlers } from "./generators.js";
import { createCoverageReport, createManifest } from "./scenarios.js";

const request = {
  method: "GET" as const,
  url: "https://example.test/items",
  headers: {},
};

test("creates the deterministic transport and status scenario matrix", () => {
  const manifest = createManifest(request);
  assert.equal(manifest.scenarios.length, 12);
  assert.deepEqual(
    manifest.scenarios.map((scenario) => scenario.id),
    [
      "success",
      "bad-request",
      "unauthorized",
      "forbidden",
      "not-found",
      "validation-error",
      "rate-limited",
      "server-error",
      "slow-response",
      "timeout",
      "offline",
      "malformed-response",
    ],
  );
  assert.equal(createCoverageReport(manifest).categories.clientErrors, 6);
});

test("generates scenario-selectable MSW handlers", () => {
  const source = generateMswHandlers(createManifest(request));
  assert.match(source, /http\.get\("https:\/\/example\.test\/items"/);
  assert.match(source, /x-api-scenario/);
  assert.match(source, /"id":"offline","kind":"offline"/);
  assert.match(source, /kind === "offline"/);
  assert.match(source, /HttpResponse\.error\(\)/);
  assert.match(source, /"id":"timeout","kind":"timeout"/);
  assert.match(source, /kind === "timeout"/);
});
