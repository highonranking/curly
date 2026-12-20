import assert from "node:assert/strict";
import test from "node:test";
import { importHar } from "./import.js";

test("imports, filters, groups, redacts, and deduplicates HAR entries", () => {
  const har = JSON.stringify({
    log: {
      entries: [
        jsonEntry({
          method: "GET",
          url: "https://example.test/api/search?key=bom&api_key=secret-key",
          requestHeaders: [
            { name: "Authorization", value: "Bearer bearer-secret" },
            { name: "Cookie", value: "session=cookie-secret" },
            { name: "Accept", value: "application/json" },
          ],
          responseHeaders: [
            { name: "Set-Cookie", value: "session=response-cookie" },
            { name: "Content-Type", value: "application/json" },
          ],
          responseBody: {
            items: [{ id: "1", password: "response-secret" }],
          },
        }),
        jsonEntry({
          method: "GET",
          url: "https://example.test/api/search?key=bom&api_key=secret-key",
          requestHeaders: [{ name: "Accept", value: "application/json" }],
          responseHeaders: [{ name: "Content-Type", value: "application/json" }],
          responseBody: { items: [{ id: "1" }] },
        }),
        jsonEntry({
          method: "POST",
          url: "https://example.test/api/orders/123?mode=fast",
          requestBody: { customer: "A", token: "request-secret" },
          responseStatus: 201,
          responseBody: { id: "order-1", state: "CREATED" },
        }),
        {
          request: {
            method: "GET",
            url: "https://example.test/assets/app.js",
            headers: [],
          },
          response: {
            status: 200,
            headers: [],
            content: { mimeType: "application/javascript", text: "alert(1)" },
          },
        },
        jsonEntry({
          method: "OPTIONS",
          url: "https://example.test/api/search",
          responseBody: { ok: true },
        }),
        {
          request: {
            method: "GET",
            url: "https://example.test/api/empty",
            headers: [],
          },
          response: {
            status: 204,
            headers: [],
            content: { mimeType: "application/json", text: "" },
          },
        },
      ],
    },
  });

  const manifest = importHar(har);
  assert.equal(manifest.endpoints.length, 2);
  const search = manifest.endpoints.find(
    (endpoint) => endpoint.normalizedPath === "/api/search",
  )!;
  const orders = manifest.endpoints.find(
    (endpoint) => endpoint.normalizedPath === "/api/orders/:id",
  )!;
  assert.equal(search.variants.length, 1);
  assert.equal(orders.variants.length, 1);
  assert.equal(
    search.variants[0]?.request.url,
    "https://example.test/api/search?key=bom&api_key=%7B%7BAPI_KEY%7D%7D",
  );
  const serialized = JSON.stringify(manifest);
  assert.doesNotMatch(
    serialized,
    /secret-key|bearer-secret|cookie-secret|response-cookie|response-secret|request-secret/,
  );
  assert.match(serialized, /"password":"\{\{PASSWORD\}\}"/);
  assert.match(serialized, /"Set-Cookie":"\{\{SET_COOKIE\}\}"/);
  assert.match(serialized, /empty-list-items/);
});

test("supports substring and glob include filters", () => {
  const har = JSON.stringify({
    log: {
      entries: [
        jsonEntry({
          method: "GET",
          url: "https://api.example.test/v1/users?key=a",
          responseBody: { users: [] },
        }),
        jsonEntry({
          method: "GET",
          url: "https://api.example.test/v2/users?key=b",
          responseBody: { users: [] },
        }),
        jsonEntry({
          method: "GET",
          url: "https://third-party.example.test/search?key=c",
          responseBody: { users: [] },
        }),
      ],
    },
  });

  assert.equal(importHar(har, "capture.har", { include: "/v1/" }).endpoints.length, 1);
  assert.equal(
    importHar(har, "capture.har", { include: "**/v*/users" }).endpoints.length,
    2,
  );
});

function jsonEntry(options: {
  method: string;
  url: string;
  requestHeaders?: Array<{ name: string; value: string }>;
  responseHeaders?: Array<{ name: string; value: string }>;
  requestBody?: unknown;
  responseStatus?: number;
  responseBody: unknown;
}): object {
  return {
    request: {
      method: options.method,
      url: options.url,
      headers: options.requestHeaders ?? [],
      ...(options.requestBody === undefined
        ? {}
        : {
            postData: {
              mimeType: "application/json",
              text: JSON.stringify(options.requestBody),
            },
          }),
    },
    response: {
      status: options.responseStatus ?? 200,
      headers: options.responseHeaders ?? [],
      content: {
        mimeType: "application/json",
        text: JSON.stringify(options.responseBody),
      },
    },
  };
}
