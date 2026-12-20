import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setupServer } from "msw/node";
import test from "node:test";

test("CLI generates multi-variant fixtures and redacted artifacts", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "curly-cli-"));
  context.after(() => rm(directory, { recursive: true }));
  const input = path.join(directory, "input");
  const output = path.join(directory, "output");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(input);
  await writeFile(
    path.join(input, "enterprise.curl"),
    `curl -X POST 'https://example.test/users?api_key=top-secret' -H 'Authorization: Bearer secret-token' -H 'Cookie: session=secret' -d '{"plan":"enterprise"}'`,
  );
  await writeFile(
    path.join(input, "starter.curl"),
    `curl -X POST 'https://example.test/users?api_key=another-secret' -H 'X-API-Key: key-value' -d '{"plan":"starter"}'`,
  );
  await writeFile(
    path.join(input, "enterprise.response.json"),
    '{"users":[{"id":"1","name":"Enterprise"}],"meta":null}',
  );
  await writeFile(
    path.join(input, "starter.response.json"),
    '{"users":[],"meta":{"next":null}}',
  );

  execFileSync(process.execPath, [
    path.resolve("dist/cli.js"),
    "generate",
    input,
    "--output",
    output,
  ]);

  const manifest = await readFile(path.join(output, "scenarios.json"), "utf8");
  const types = await readFile(path.join(output, "types.ts"), "utf8");
  const handlers = await readFile(path.join(output, "handlers.ts"), "utf8");
  assert.doesNotMatch(manifest, /top-secret|another-secret|secret-token|key-value/);
  assert.match(manifest, /"version": 2/);
  assert.match(manifest, /"id": "success-2"/);
  assert.match(manifest, /"id": "empty-list-users"/);
  assert.match(types, /export type PostUsersRequest/);
  assert.match(types, /export type PostUsersResponse/);
  assert.match(handlers, /const headerScenario/);
  assert.match(handlers, /const queryScenario/);
  assert.match(handlers, /const explicitId = headerScenario \?\? queryScenario/);
});

test("generated MSW handlers enforce precedence and sequence state", async (context) => {
  const directory = await mkdtemp(path.join(process.cwd(), ".curly-runtime-"));
  context.after(() => rm(directory, { recursive: true }));
  await writeFile(
    path.join(directory, "enterprise.curl"),
    `curl -X POST 'https://example.test/users?channel=web' -H 'Content-Type: application/json' -d '{"plan":"enterprise"}'`,
  );
  await writeFile(
    path.join(directory, "starter.curl"),
    `curl -X POST 'https://example.test/users?channel=mobile' -H 'Content-Type: application/json' -d '{"plan":"starter"}'`,
  );
  await writeFile(
    path.join(directory, "enterprise.response.json"),
    '{"plan":"enterprise","items":[{"id":"1"}]}',
  );
  await writeFile(
    path.join(directory, "starter.response.json"),
    '{"plan":"starter","items":[]}',
  );
  const output = path.join(directory, "output");
  execFileSync(process.execPath, [
    path.resolve("dist/cli.js"),
    "generate",
    directory,
    "--output",
    output,
  ]);

  execFileSync(process.execPath, [
    path.resolve("node_modules/typescript/bin/tsc"),
    "--ignoreConfig",
    "--strict",
    "--skipLibCheck",
    "--module",
    "nodenext",
    "--moduleResolution",
    "nodenext",
    "--target",
    "ES2022",
    "--outDir",
    path.join(output, "compiled"),
    path.join(output, "handlers.ts"),
  ]);
  const modulePath = path.join(output, "compiled", "handlers.js");
  const generated = (await import(pathToFileURL(modulePath).href)) as {
    handlers: Parameters<typeof setupServer>[0][];
  };
  const server = setupServer(...generated.handlers);
  server.listen({ onUnhandledFrame: "error" });
  context.after(() => server.close());

  const headerWins = await fetch(
    "https://example.test/users?channel=web&__scenario=unauthorized",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-scenario": "server-error",
      },
      body: '{"plan":"enterprise"}',
    },
  );
  assert.equal(headerWins.status, 500);

  const queryWins = await fetch(
    "https://example.test/users?channel=web&__scenario=unauthorized",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"plan":"enterprise"}',
    },
  );
  assert.equal(queryWins.status, 401);

  const matched = await fetch(
    "https://example.test/users?channel=mobile",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"plan":"starter"}',
    },
  );
  assert.deepEqual(await matched.json(), { plan: "starter", items: [] });

  const sequenceFirst = await fetch(
    "https://example.test/users?channel=web",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-scenario": "retry-succeeds",
      },
      body: '{"plan":"enterprise"}',
    },
  );
  const sequenceSecond = await fetch(
    "https://example.test/users?channel=web",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-scenario": "retry-succeeds",
      },
      body: '{"plan":"enterprise"}',
    },
  );
  assert.equal(sequenceFirst.status, 500);
  assert.equal(sequenceSecond.status, 200);
  assert.deepEqual(await sequenceSecond.json(), {
    plan: "enterprise",
    items: [{ id: "1" }],
  });
});

test("CLI imports HAR with include filtering through the standard pipeline", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "curly-import-cli-"));
  context.after(() => rm(directory, { recursive: true }));
  const harFile = path.join(directory, "capture.har");
  const output = path.join(directory, "output");
  await writeFile(
    harFile,
    JSON.stringify({
      log: {
        entries: [
          {
            request: {
              method: "GET",
              url: "https://example.test/api/items?kind=featured",
              headers: [{ name: "Authorization", value: "Bearer cli-secret" }],
            },
            response: {
              status: 200,
              headers: [{ name: "Set-Cookie", value: "session=cli-cookie" }],
              content: {
                mimeType: "application/json",
                text: '{"items":[{"id":"1"}],"token":"response-secret"}',
              },
            },
          },
          {
            request: {
              method: "GET",
              url: "https://third-party.test/search",
              headers: [],
            },
            response: {
              status: 200,
              headers: [],
              content: {
                mimeType: "application/json",
                text: '{"items":[]}',
              },
            },
          },
          {
            request: {
              method: "GET",
              url: "https://example.test/assets/app.js",
              headers: [],
            },
            response: {
              status: 200,
              headers: [],
              content: { mimeType: "application/javascript", text: "code" },
            },
          },
        ],
      },
    }),
  );

  execFileSync(process.execPath, [
    path.resolve("dist/cli.js"),
    "import",
    harFile,
    "--include",
    "/api/",
    "--output",
    output,
  ]);

  const manifest = await readFile(path.join(output, "scenarios.json"), "utf8");
  assert.match(manifest, /"normalizedPath": "\/api\/items"/);
  assert.doesNotMatch(manifest, /third-party|app\.js/);
  assert.doesNotMatch(manifest, /cli-secret|cli-cookie|response-secret/);
  const agentContext = await readFile(
    path.join(output, "agent-context.md"),
    "utf8",
  );
  assert.match(agentContext, /Use these exact IDs/);
  assert.match(agentContext, /`empty-list-items`/);
});

test("CLI verify reports clean and additive drift and exits 1 for breaking/strict", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "curly-verify-cli-"));
  context.after(() => rm(directory, { recursive: true }));
  const curlFile = path.join(directory, "items.curl");
  const output = path.join(directory, "output");
  await writeFile(
    curlFile,
    "curl 'https://example.test/items?kind=featured'",
  );
  await writeFile(
    path.join(directory, "items.response.json"),
    '{"id":"1","items":[{"sku":"A"}],"count":1}',
  );
  execFileSync(process.execPath, [
    path.resolve("dist/cli.js"),
    "generate",
    curlFile,
    "--output",
    output,
  ]);

  const scenariosFile = path.join(output, "scenarios.json");
  const matching = path.join(directory, "matching.json");
  const additive = path.join(directory, "additive.json");
  const removed = path.join(directory, "removed.json");
  const typeChanged = path.join(directory, "type-changed.json");
  await Promise.all([
    writeFile(
      matching,
      '{"status":200,"headers":{"Content-Type":"application/json"},"body":{"id":"2","items":[{"sku":"B"}],"count":2}}',
    ),
    writeFile(
      additive,
      '{"id":"2","items":[{"sku":"B","label":"new"}],"count":2}',
    ),
    writeFile(removed, '{"id":"2","items":[{"sku":"B"}]}'),
    writeFile(typeChanged, '{"id":2,"items":[{"sku":"B"}],"count":2}'),
  ]);

  assertVerify(matching, 0, /clean/);
  assertVerify(additive, 0, /ADDITIVE .*new field was added/);
  assertVerify(additive, 1, /ADDITIVE/, "--strict");
  assertVerify(removed, 1, /BREAKING .*required field was removed/);
  assertVerify(typeChanged, 1, /BREAKING .*type changed/);

  function assertVerify(
    responseFile: string,
    expectedStatus: number,
    outputPattern: RegExp,
    ...extra: string[]
  ): void {
    const result = spawnSync(
      process.execPath,
      [
        path.resolve("dist/cli.js"),
        "verify",
        scenariosFile,
        responseFile,
        ...extra,
      ],
      { encoding: "utf8" },
    );
    assert.equal(
      result.status,
      expectedStatus,
      `${result.stdout}\n${result.stderr}`,
    );
    assert.match(result.stdout, outputPattern);
  }
});

test("CLI verify requires endpoint selection for multi-endpoint manifests", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "curly-verify-multi-"));
  context.after(() => rm(directory, { recursive: true }));
  const output = path.join(directory, "output");
  for (const name of ["users", "orders"]) {
    await writeFile(
      path.join(directory, `${name}.curl`),
      `curl 'https://example.test/${name}'`,
    );
    await writeFile(
      path.join(directory, `${name}.response.json`),
      `{"${name}":[]}`,
    );
  }
  execFileSync(process.execPath, [
    path.resolve("dist/cli.js"),
    "generate",
    directory,
    "--output",
    output,
  ]);
  const responseFile = path.join(directory, "users.response.json");
  const scenariosFile = path.join(output, "scenarios.json");
  const missing = spawnSync(
    process.execPath,
    [path.resolve("dist/cli.js"), "verify", scenariosFile, responseFile],
    { encoding: "utf8" },
  );
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Multiple endpoints found/);

  const selected = spawnSync(
    process.execPath,
    [
      path.resolve("dist/cli.js"),
      "verify",
      scenariosFile,
      responseFile,
      "--endpoint",
      "GET /users",
    ],
    { encoding: "utf8" },
  );
  assert.equal(selected.status, 0, selected.stderr);
  assert.match(selected.stdout, /GET \/users: clean/);
});
