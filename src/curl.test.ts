import assert from "node:assert/strict";
import { writeFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseCurl, parseCurlFile } from "./curl.js";

test("parses a curl command and redacts sensitive values", async () => {
  const request = await parseCurl(
    `curl --request POST 'https://example.test/orders?token=abc123' \\
      --header 'Authorization: Bearer secret' \\
      --header 'Content-Type: application/json' \\
      --data '{"email":"dev@example.test","password":"secret"}'`,
  );

  assert.equal(request.method, "POST");
  assert.equal(request.url, "https://example.test/orders?token=%7B%7BTOKEN%7D%7D");
  assert.equal(request.headers.Authorization, "{{AUTHORIZATION}}");
  assert.deepEqual(request.body, {
    email: "dev@example.test",
    password: "{{PASSWORD}}",
  });
});

test("reads a request body from a referenced file", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "curly-test-"));
  context.after(() => rm(directory, { recursive: true }));
  await writeFile(
    path.join(directory, "request.json"),
    '{"secret":"hidden","name":"demo"}',
  );
  await writeFile(
    path.join(directory, "request.curl"),
    "curl https://example.test/items --data-binary @request.json",
  );

  const request = await parseCurlFile(path.join(directory, "request.curl"));
  assert.equal(request.method, "POST");
  assert.deepEqual(request.body, {
    secret: "{{SECRET}}",
    name: "demo",
  });
});

test("rejects unsupported flags rather than silently changing a request", async () => {
  await assert.rejects(
    parseCurl("curl --insecure https://example.test/items"),
    /Unsupported curl option/,
  );
});

test("redacts credentials in non-JSON request bodies", async () => {
  const request = await parseCurl(
    "curl https://example.test/login --data 'username=dev&password=sensitive-token'",
  );

  assert.equal(
    request.rawBody,
    "username=dev&password={{REDACTED}}",
  );
});
