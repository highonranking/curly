import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  buildProjectManifest,
  normalizePathname,
  schemaToType,
} from "./contract.js";
import { generateTypeDefinitions } from "./generators.js";

test("groups payload variants by method and normalized path", async (context) => {
  const directory = await fixtureDirectory(context);
  await writeFile(
    path.join(directory, "card.curl"),
    `curl -X POST 'https://example.test/orders/123?channel=web' -H 'Content-Type: application/json' -d '{"method":"card"}'`,
  );
  await writeFile(
    path.join(directory, "cash.curl"),
    `curl -X POST 'https://example.test/orders/456?channel=mobile' -H 'Content-Type: application/json' -d '{"method":"cash","coupon":null}'`,
  );
  await writeFile(
    path.join(directory, "declined.curl"),
    `curl -X POST 'https://example.test/orders/789?channel=partner' -H 'Content-Type: application/json' -d '{"method":"declined"}'`,
  );
  await writeFile(
    path.join(directory, "card.200.json"),
    '{"id":"card-order","items":[{"sku":"A"}],"note":"shown"}',
  );
  await writeFile(
    path.join(directory, "cash.response.json"),
    '{"status":201,"body":{"id":"cash-order","items":[{"sku":"B"}]}}',
  );
  await writeFile(
    path.join(directory, "declined.422.json"),
    '{"status":422,"body":{"errors":{"method":["Not supported"]}}}',
  );

  const manifest = await buildProjectManifest([directory]);
  assert.equal(manifest.endpoints.length, 1);
  const endpoint = manifest.endpoints[0]!;
  assert.equal(endpoint.normalizedPath, "/orders/:id");
  assert.equal(endpoint.variants.length, 3);
  assert.equal(endpoint.scenarios[0]?.id, "success");
  assert.equal(endpoint.scenarios[1]?.id, "success-2");
  assert.deepEqual(endpoint.scenarios[0]?.match?.body, { method: "card" });
  assert.deepEqual(
    endpoint.scenarios.find((scenario) => scenario.id === "captured-422")?.match
      ?.body,
    { method: "declined" },
  );
  assert(endpoint.scenarios.some((scenario) => scenario.id === "empty-list-items"));
  assert(endpoint.scenarios.some((scenario) => scenario.id === "minimal-fields"));
  assert.match(generateTypeDefinitions(manifest), /coupon\??: null/);
  assert.match(generateTypeDefinitions(manifest), /PostOrdersIdResponse =/);
});

test("normalizes numeric IDs and UUID path segments", () => {
  assert.equal(normalizePathname("/users/123/orders"), "/users/:id/orders");
  assert.equal(
    normalizePathname(
      "/users/550e8400-e29b-41d4-a716-446655440000/orders",
    ),
    "/users/:id/orders",
  );
});

test("infers nullable optional fields as a deterministic union", () => {
  const type = schemaToType({
    type: "object",
    properties: {
      id: { type: "string" },
      note: { anyOf: [{ type: "string" }, { type: "null" }] },
    },
    required: ["id"],
  });
  assert.match(type, /note\?: string \| null/);
});

async function fixtureDirectory(
  context: TestContext,
): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "curly-contract-"));
  context.after(() => rm(directory, { recursive: true }));
  return directory;
}
