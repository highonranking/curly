import { readFile } from "node:fs/promises";
import path from "node:path";
import { inferSchema, readResponseFixture } from "./contract.js";
import type {
  DriftChange,
  DriftReport,
  EndpointManifest,
  JsonSchema,
  ProjectScenarioManifest,
} from "./types.js";

export interface VerifyOptions {
  endpoint?: string;
  strict?: boolean;
}

export async function verifyScenarioFixture(
  scenariosPath: string,
  responsePath: string,
  options: VerifyOptions = {},
): Promise<{ report: DriftReport; failed: boolean }> {
  const source = await readFile(path.resolve(scenariosPath), "utf8");
  const manifest = JSON.parse(source) as ProjectScenarioManifest;
  if (
    manifest.version !== 2 ||
    !Array.isArray(manifest.endpoints)
  ) {
    throw new Error("Expected a Curly v2 scenarios.json file.");
  }

  const endpoint = selectEndpoint(manifest.endpoints, options.endpoint);
  const fixture = await readResponseFixture(responsePath);
  const actual = inferSchema([fixture.body]);
  const changes = compareSchemas(endpoint.responseSchema, actual, "$");
  const report: DriftReport = {
    endpoint: `${endpoint.method} ${endpoint.normalizedPath}`,
    clean: changes.length === 0,
    changes,
  };
  const failed = changes.some((change) => change.kind === "breaking") ||
    (options.strict === true &&
      changes.some((change) => change.kind === "additive"));
  return { report, failed };
}

export function formatDriftReport(report: DriftReport): string {
  const lines = [`${report.endpoint}: ${report.clean ? "clean" : "contract drift"}`];
  for (const change of report.changes) {
    const label =
      change.kind === "breaking" ? "BREAKING" : "ADDITIVE";
    lines.push(`- ${label} ${change.path}: ${change.message}`);
  }
  if (report.clean) {
    lines.push("- No schema changes detected.");
  }
  return `${lines.join("\n")}\n`;
}

export function compareSchemas(
  expected: JsonSchema,
  actual: JsonSchema,
  jsonPath = "$",
): DriftChange[] {
  if (expected.anyOf) {
    const candidates = expected.anyOf.map((schema) =>
      compareSchemas(schema, actual, jsonPath),
    );
    candidates.sort((left, right) => changeWeight(left) - changeWeight(right));
    const best = candidates[0] ?? [];
    if (!best.some((change) => change.kind === "breaking")) {
      return best;
    }
    return [
      {
        kind: "breaking",
        path: jsonPath,
        message: `value type ${describeSchema(actual)} does not match ${describeSchema(expected)}`,
      },
    ];
  }

  if (actual.anyOf) {
    const candidates = actual.anyOf.map((schema) =>
      compareSchemas(expected, schema, jsonPath),
    );
    return candidates.flatMap((candidate) =>
      candidate.some((change) => change.kind === "breaking")
        ? candidate
        : [],
    );
  }

  const expectedTypes = schemaTypes(expected);
  const actualTypes = schemaTypes(actual);
  if (
    expectedTypes.length > 0 &&
    actualTypes.length > 0 &&
    !expectedTypes.some((type) => actualTypes.includes(type))
  ) {
    return [
      {
        kind: "breaking",
        path: jsonPath,
        message: `type changed from ${expectedTypes.join(" | ")} to ${actualTypes.join(" | ")}`,
      },
    ];
  }

  if (expected.type === "array" && actual.type === "array") {
    if (expected.items && actual.items) {
      return compareSchemas(expected.items, actual.items, `${jsonPath}[]`);
    }
    return [];
  }

  if (expected.type === "object" || actual.type === "object") {
    const changes: DriftChange[] = [];
    const expectedProperties = expected.properties ?? {};
    const actualProperties = actual.properties ?? {};
    const required = new Set(expected.required ?? []);

    for (const key of Object.keys(expectedProperties)) {
      if (actualProperties[key] === undefined) {
        if (required.has(key)) {
          changes.push({
            kind: "breaking",
            path: propertyPath(jsonPath, key),
            message: "required field was removed",
          });
        }
        continue;
      }
      changes.push(
        ...compareSchemas(
          expectedProperties[key]!,
          actualProperties[key]!,
          propertyPath(jsonPath, key),
        ),
      );
    }

    for (const key of Object.keys(actualProperties)) {
      if (expectedProperties[key] === undefined) {
        changes.push({
          kind: "additive",
          path: propertyPath(jsonPath, key),
          message: "new field was added",
        });
      }
    }
    return changes;
  }

  return [];
}

function selectEndpoint(
  endpoints: EndpointManifest[],
  requested?: string,
): EndpointManifest {
  if (endpoints.length === 1 && requested === undefined) {
    return endpoints[0]!;
  }
  if (requested === undefined) {
    throw new Error(
      `Multiple endpoints found. Pass --endpoint "<METHOD> <path>". Available: ${endpoints
        .map((endpoint) => `${endpoint.method} ${endpoint.normalizedPath}`)
        .join(", ")}`,
    );
  }

  const separator = requested.indexOf(" ");
  if (separator < 1) {
    throw new Error('Endpoint must use "<METHOD> <path>" format.');
  }
  const method = requested.slice(0, separator).toUpperCase();
  const requestedPath = requested.slice(separator + 1).trim();
  const found = endpoints.find(
    (endpoint) =>
      endpoint.method === method &&
      endpoint.normalizedPath === requestedPath,
  );
  if (found === undefined) {
    throw new Error(`Endpoint not found: ${requested}`);
  }
  return found;
}

function schemaTypes(schema: JsonSchema): string[] {
  if (Array.isArray(schema.type)) {
    return schema.type;
  }
  return schema.type === undefined ? [] : [schema.type];
}

function describeSchema(schema: JsonSchema): string {
  if (schema.anyOf) {
    return schema.anyOf.map(describeSchema).join(" | ");
  }
  return schemaTypes(schema).join(" | ") || "unknown";
}

function changeWeight(changes: DriftChange[]): number {
  return changes.reduce(
    (weight, change) =>
      weight + (change.kind === "breaking" ? 10_000 : 1),
    0,
  );
}

function propertyPath(parent: string, key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
    ? `${parent}.${key}`
    : `${parent}[${JSON.stringify(key)}]`;
}
