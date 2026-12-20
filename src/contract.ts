import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import {
  isSensitiveHeader,
  isSensitiveKey,
  parseCurlFile,
  redactSecretValue,
  redactString,
} from "./curl.js";
import { createScenarios } from "./scenarios.js";
import type {
  EndpointManifest,
  JsonSchema,
  ParsedRequest,
  ProjectScenarioManifest,
  RequestMatcher,
  RequestVariant,
  ResponseFixture,
  Scenario,
} from "./types.js";

interface FixtureLoadOptions {
  explicitResponses?: string[];
}

export async function buildProjectManifest(
  inputs: string[],
  options: FixtureLoadOptions = {},
): Promise<ProjectScenarioManifest> {
  const curlFiles = await resolveCurlFiles(inputs);
  if (curlFiles.length === 0) {
    throw new Error("No .curl files were found.");
  }

  const explicitResponses = options.explicitResponses ?? [];
  if (
    explicitResponses.length > 0 &&
    explicitResponses.length !== curlFiles.length
  ) {
    throw new Error(
      "Provide one --response file per curl input, in the same order.",
    );
  }

  const variants = await Promise.all(
    curlFiles.map(async (curlFile, index): Promise<RequestVariant[]> => {
      const request = await parseCurlFile(curlFile);
      const explicitResponse = explicitResponses[index];
      const responses =
        explicitResponse === undefined
          ? await discoverResponseFixtures(curlFile)
          : [await readResponseFixture(explicitResponse)];

      if (responses.length === 0) {
        return [
          {
            id: "variant-1",
            source: path.basename(curlFile),
            request,
            match: requestMatcher(request),
          },
        ];
      }

      return responses.map((response, responseIndex) => ({
        id: `variant-${responseIndex + 1}`,
        source: path.basename(curlFile),
        request,
        match: requestMatcher(request),
        response,
      }));
    }),
  );

  return buildManifestFromVariants(variants.flat());
}

export function buildManifestFromVariants(
  variants: RequestVariant[],
): ProjectScenarioManifest {
  if (variants.length === 0) {
    throw new Error("No API variants were found.");
  }
  const groups = new Map<string, RequestVariant[]>();
  for (const variant of variants) {
    const key = endpointKey(variant.request);
    const existing = groups.get(key) ?? [];
    existing.push(variant);
    groups.set(key, existing);
  }
  const endpoints = [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, requestVariants]) => createEndpointManifest(key, requestVariants));

  return { version: 2, endpoints };
}

export function normalizePathname(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) => {
      const decoded = safeDecode(segment);
      if (
        /^\d+$/.test(decoded) ||
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          decoded,
        )
      ) {
        return ":id";
      }
      return segment || "";
    })
    .join("/");
}

export function inferSchema(values: unknown[]): JsonSchema {
  const nonUndefined = values.filter((value) => value !== undefined);
  if (nonUndefined.length === 0) {
    return {};
  }
  const unique = deduplicateSchemas(nonUndefined.map(inferSingleSchema));
  return unique.length === 1 ? unique[0]! : { anyOf: unique };
}

export function schemaToType(schema: JsonSchema): string {
  if (schema.anyOf) {
    return [...new Set(schema.anyOf.map(schemaToType))].join(" | ");
  }
  if (schema.type === "null") {
    return "null";
  }
  if (Array.isArray(schema.type)) {
    return [...new Set(schema.type.map(typeToType))].join(" | ");
  }
  if (schema.type === "array") {
    return `Array<${schema.items ? schemaToType(schema.items) : "unknown"}>`;
  }
  if (schema.type === "object") {
    const required = new Set(schema.required ?? []);
    const properties = Object.entries(schema.properties ?? {}).map(
      ([name, propertySchema]) =>
        `  ${renderPropertyName(name)}${required.has(name) ? "" : "?"}: ${schemaToType(
          propertySchema,
        )};`,
    );
    return properties.length === 0
      ? "Record<string, unknown>"
      : `{\n${properties.join("\n")}\n}`;
  }
  return typeToType(schema.type ?? "unknown");
}

export async function resolveCurlFiles(inputs: string[]): Promise<string[]> {
  const files = (
    await Promise.all(
      inputs.map(async (input) => {
        const absolute = path.resolve(input);
        const details = await stat(absolute);
        if (details.isFile()) {
          if (!absolute.endsWith(".curl")) {
            throw new Error(`Input is not a .curl file: ${input}`);
          }
          return [absolute];
        }
        if (!details.isDirectory()) {
          throw new Error(`Unsupported input: ${input}`);
        }
        const entries = await readdir(absolute, { withFileTypes: true });
        return entries
          .filter((entry) => entry.isFile() && entry.name.endsWith(".curl"))
          .map((entry) => path.join(absolute, entry.name));
      }),
    )
  ).flat();

  return [...new Set(files)].sort();
}

export async function readResponseFixture(
  fixturePath: string,
): Promise<ResponseFixture> {
  const source = await readFile(path.resolve(fixturePath), "utf8");
  const value = JSON.parse(source) as unknown;
  const statusFromName = fixturePath.match(/\.(\d{3})\.json$/)?.[1];
  const status = statusFromName === undefined ? 200 : Number(statusFromName);
  const envelope =
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "body" in value &&
    ("status" in value ||
      Object.keys(value).every((key) =>
        ["body", "status", "headers"].includes(key),
      ))
      ? (value as {
          status?: unknown;
          headers?: unknown;
          body?: unknown;
        })
      : undefined;

  const result: ResponseFixture = {
    status:
      envelope?.status !== undefined && typeof envelope.status === "number"
        ? envelope.status
        : status,
    body: redactSecretValue(envelope?.body ?? value),
    source: path.basename(fixturePath),
  };
  if (isStringRecord(envelope?.headers)) {
    result.headers = redactFixtureHeaders(envelope.headers);
  }
  return result;
}

function createEndpointManifest(
  key: string,
  variants: RequestVariant[],
): EndpointManifest {
  const orderedVariants = variants.map((variant, index) => ({
    ...variant,
    id: `variant-${index + 1}`,
  }));
  const firstRequest = orderedVariants[0]!.request;
  const parsedUrl = new URL(firstRequest.url);
  const normalizedPath = normalizePathname(parsedUrl.pathname);
  const responseValues = orderedVariants
    .filter(
      (variant) =>
        variant.response?.status !== undefined &&
        variant.response.status >= 200 &&
        variant.response.status < 300,
    )
    .map((variant) => variant.response?.body);
  const fallbackSuccess =
    firstRequest.method === "POST" ? 201 : 200;
  const fixtureSuccessValues = responseValues.length > 0 ? responseValues : [
    firstRequest.method === "GET" ? [] : { ok: true },
  ];
  const scenarios = createScenarios(firstRequest);
  const capturedResponses = createCapturedResponseScenarios(
    orderedVariants,
    fixtureSuccessValues[0],
    fallbackSuccess,
  );

  const standardScenarios = scenarios.filter(
    (scenario) => scenario.id !== "success" && scenario.id !== "slow-response",
  );
  const success =
    capturedResponses.find((scenario) => scenario.id === "success") ??
    scenarios[0]!;
  const slowResponse = scenarios.find(
    (scenario) => scenario.id === "slow-response",
  )!;
  slowResponse.body = success.body;
  if (success.status !== undefined) {
    slowResponse.status = success.status;
  }
  if (success.match !== undefined) {
    slowResponse.match = success.match;
  }

  const dataScenarios = createDataScenarios(success.body, fixtureSuccessValues);
  const retryScenario: Scenario = {
    id: "retry-succeeds",
    kind: "http",
    description: "First request fails with HTTP 500; the retry succeeds.",
    sequence: [
      {
        status: 500,
        body: {
          error: { code: "INTERNAL_ERROR", message: "Temporary failure." },
        },
      },
      {
        status: success.status ?? fallbackSuccess,
        body: success.body,
        ...(success.headers === undefined ? {} : { headers: success.headers }),
      },
    ],
  };

  return {
    id: endpointId(key),
    method: firstRequest.method,
    normalizedPath,
    routeUrl: `${parsedUrl.origin}${normalizedPath}`,
    variants: orderedVariants,
    scenarios: [
      success,
      ...capturedResponses.filter((scenario) => scenario.id !== "success"),
      ...dataScenarios,
      ...standardScenarios,
      slowResponse,
      retryScenario,
    ],
    requestSchema: inferSchema(
      orderedVariants.map((variant) => variant.request.body ?? {}),
    ),
    responseSchema: inferSchema(fixtureSuccessValues),
  };
}

function createCapturedResponseScenarios(
  variants: RequestVariant[],
  fallbackBody: unknown,
  fallbackStatus: number,
): Scenario[] {
  const captured = variants.filter((variant) => variant.response !== undefined);
  if (captured.length === 0) {
    return [
      {
        id: "success",
        kind: "http",
        description: "Default successful response using a generic payload.",
        status: fallbackStatus,
        body: fallbackBody,
        ...(variants[0]?.match === undefined
          ? {}
          : { match: variants[0].match }),
      },
    ];
  }

  let successIndex = 0;
  const statusCounts = new Map<number, number>();
  const scenarios: Scenario[] = [];
  for (const variant of captured) {
    const response = variant.response!;
    const isSuccess = response.status >= 200 && response.status < 300;
    let id: string;
    if (isSuccess) {
      successIndex += 1;
      id = successIndex === 1 ? "success" : `success-${successIndex}`;
    } else {
      const count = (statusCounts.get(response.status) ?? 0) + 1;
      statusCounts.set(response.status, count);
      id =
        count === 1
          ? `captured-${response.status}`
          : `captured-${response.status}-${count}`;
    }
    scenarios.push({
      id,
      kind: "http",
      description: `HTTP ${response.status} response captured from ${response.source ?? "fixture"}.`,
      status: response.status,
      body: response.body,
      match: variant.match,
      ...(response.headers === undefined ? {} : { headers: response.headers }),
    });
  }
  return scenarios;
}

function createDataScenarios(
  body: unknown,
  responseValues: unknown[],
): Scenario[] {
  const result: Scenario[] = [];
  for (const arrayPath of findArrayPaths(body)) {
    result.push({
      id: arrayPath.length === 0 ? "empty-list" : `empty-list-${arrayPath.join("-")}`,
      kind: "http",
      description: `Successful response with the ${arrayPath.length === 0 ? "root" : arrayPath.join(".")} array empty.`,
      status: 200,
      body: replaceAtPath(body, arrayPath, []),
    });
  }

  const schema = inferSchema(responseValues);
  const minimalBody = minimalValue(body, schema);
  if (!deepEqual(minimalBody, body)) {
    result.push({
      id: "minimal-fields",
      kind: "http",
      description: "Successful response containing only inferred required fields.",
      status: 200,
      body: minimalBody,
    });
  }
  return result;
}

export function requestMatcher(request: ParsedRequest): RequestMatcher {
  const url = new URL(request.url);
  const query = Object.fromEntries(
    [...url.searchParams.entries()].filter(
      ([key]) => key !== "__scenario" && !isSensitiveKey(key),
    ),
  );
  const headers = Object.fromEntries(
    Object.entries(request.headers).filter(
      ([name]) => !isSensitiveHeader(name),
    ),
  );
  return {
    ...(Object.keys(query).length > 0 ? { query } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(request.body === undefined ? {} : { body: request.body }),
  };
}

async function discoverResponseFixtures(
  curlFile: string,
): Promise<ResponseFixture[]> {
  const directory = path.dirname(curlFile);
  const baseName = path.basename(curlFile, ".curl");
  const entries = await readdir(directory);
  const names = entries.filter((name) => {
    if (name === `${baseName}.response.json`) {
      return true;
    }
    return new RegExp(
      `^${escapeRegExp(baseName)}\\.\\d{3}\\.json$`,
    ).test(name);
  });
  return Promise.all(
    names.sort().map((name) => readResponseFixture(path.join(directory, name))),
  );
}

function endpointKey(request: ParsedRequest): string {
  return `${request.method} ${normalizePathname(new URL(request.url).pathname)}`;
}

function endpointId(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function inferSingleSchema(value: unknown): JsonSchema {
  if (value === null) {
    return { type: "null" };
  }
  if (Array.isArray(value)) {
    return {
      type: "array",
      items: inferSchema(value.length === 0 ? [] : value),
    };
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return {
      type: "object",
      properties: Object.fromEntries(
        entries.map(([key, child]) => [key, inferSingleSchema(child)]),
      ),
      required: entries.map(([key]) => key).sort(),
      additionalProperties: false,
    };
  }
  return { type: typeof value };
}

function deduplicateSchemas(schemas: JsonSchema[]): JsonSchema[] {
  const unique = new Map<string, JsonSchema>();
  for (const schema of schemas) {
    unique.set(JSON.stringify(schema), schema);
  }
  const values = [...unique.values()];
  const objectSchemas = values.filter((schema) => schema.type === "object");
  if (objectSchemas.length < values.length) {
    return values;
  }
  if (objectSchemas.length <= 1) {
    return values;
  }

  const keys = [...new Set(objectSchemas.flatMap((schema) => Object.keys(schema.properties ?? {})))].sort();
  const required = keys.filter((key) =>
    objectSchemas.every((schema) => schema.required?.includes(key)),
  );
  const properties = Object.fromEntries(
    keys.map((key) => [
      key,
      inferSchemaFromSchemas(
        objectSchemas.flatMap((schema) => {
          const child = schema.properties?.[key];
          return child === undefined ? [] : [child];
        }),
      ),
    ]),
  );
  return [{ type: "object", properties, required, additionalProperties: false }];
}

function inferSchemaFromSchemas(schemas: JsonSchema[]): JsonSchema {
  const values = deduplicateSchemas(schemas);
  return values.length === 1 ? values[0]! : { anyOf: values };
}

function findArrayPaths(value: unknown, pathSegments: string[] = []): string[][] {
  if (Array.isArray(value)) {
    return [pathSegments];
  }
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      findArrayPaths(child, [...pathSegments, key]),
    );
  }
  return [];
}

function replaceAtPath(
  value: unknown,
  pathSegments: string[],
  replacement: unknown,
): unknown {
  if (pathSegments.length === 0) {
    return replacement;
  }
  if (Array.isArray(value)) {
    return [...value];
  }
  if (value !== null && typeof value === "object") {
    const [head, ...tail] = pathSegments;
    const copy = { ...(value as Record<string, unknown>) };
    copy[head!] = replaceAtPath(copy[head!], tail, replacement);
    return copy;
  }
  return value;
}

function minimalValue(value: unknown, schema: JsonSchema): unknown {
  if (schema.anyOf) {
    const variants = schema.anyOf.map((variant) => minimalValue(value, variant));
    return variants.sort(
      (left, right) => JSON.stringify(left).length - JSON.stringify(right).length,
    )[0];
  }
  if (Array.isArray(schema.type) && schema.type.includes("null")) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? [] : [minimalValue(value[0], schema.items ?? {})];
  }
  if (
    value !== null &&
    typeof value === "object" &&
    schema.type === "object"
  ) {
    const required = new Set(schema.required ?? []);
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, child]) => {
        if (!required.has(key)) {
          return [];
        }
        const childSchema = schema.properties?.[key] ?? {};
        return [[key, minimalValue(child, childSchema)]];
      }),
    );
  }
  return value;
}

function renderPropertyName(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
    ? name
    : JSON.stringify(name);
}

function typeToType(type: string): string {
  if (
    type === "string" ||
    type === "number" ||
    type === "boolean" ||
    type === "null" ||
    type === "unknown"
  ) {
    return type;
  }
  return "unknown";
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every((child) => typeof child === "string")
  );
}

function redactFixtureHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      isSensitiveHeader(name)
        ? `{{${name.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}}}`
        : redactString(value),
    ]),
  );
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function deepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
