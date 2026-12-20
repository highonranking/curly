import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceSequenceCall,
  generateMswHandlers,
} from "./generators.js";
import { createManifest } from "./scenarios.js";

test("MSW resolution follows header, query, matcher, then default", () => {
  const source = generateMswHandlers(
    createManifest({
      method: "POST",
      url: "https://example.test/orders",
      headers: {},
      body: {},
    }),
  );
  const header = source.indexOf('request.headers.get("x-api-scenario")');
  const query = source.indexOf('.searchParams.get("__scenario")');
  const matcher = source.indexOf("scenarios.find((scenario) => matches");
  const fallback = source.indexOf('scenario.id === "success"');

  assert(header >= 0 && query > header);
  assert(matcher > query);
  assert(fallback > matcher);
  assert.match(source, /key\.toLowerCase\(\) !== "x-api-scenario"/);
  assert.match(source, /key !== "__scenario"/);
});

test("sequences advance on each call and remain on the final step", () => {
  const calls = new Map<string, number>();
  assert.equal(advanceSequenceCall(calls, "orders:retry", 3), 0);
  assert.equal(advanceSequenceCall(calls, "orders:retry", 3), 1);
  assert.equal(advanceSequenceCall(calls, "orders:retry", 3), 2);
  assert.equal(advanceSequenceCall(calls, "orders:retry", 3), 2);
});

test("generated handlers include deterministic sequence state", () => {
  const source = generateMswHandlers(
    createManifest({
      method: "GET",
      url: "https://example.test/status",
      headers: {},
    }),
  );
  assert.match(source, /const sequenceCalls = new Map/);
  assert.match(source, /advanceSequenceCall\(sequenceCalls/);
  assert.match(source, /sequence\.sequence\.length|scenario\.sequence\.length/);
});
