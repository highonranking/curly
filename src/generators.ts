import { inferSchema, schemaToType } from "./contract.js";
import type {
  EndpointManifest,
  ProjectScenarioManifest,
  ScenarioManifest,
} from "./types.js";

type AnyManifest = ScenarioManifest | ProjectScenarioManifest;

export function generateMswHandlers(manifest: AnyManifest): string {
  const endpoints =
    "endpoints" in manifest
      ? manifest.endpoints
      : [
          {
            id: "legacy-request",
            method: manifest.request.method,
            normalizedPath: new URL(manifest.request.url).pathname,
            routeUrl: manifest.request.url,
            variants: [],
            scenarios: manifest.scenarios,
            requestSchema: inferSchema([manifest.request.body]),
            responseSchema: inferSchema(
              manifest.scenarios.map((scenario) => scenario.body),
            ),
          } satisfies EndpointManifest,
        ];

  const handlers = endpoints.map(renderEndpointHandler).join("\n\n");
  const endpointJson = JSON.stringify(
    endpoints.map((endpoint) => ({
      id: endpoint.id,
      scenarios: endpoint.scenarios,
    })),
  );

  return `import { delay, http, HttpResponse } from "msw";

type Matcher = {
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
};
type SequenceStep = {
  status: number;
  delayMs?: number;
  headers?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
};
type Scenario = {
  id: string;
  kind: "http" | "timeout" | "offline" | "malformed";
  description: string;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  delayMs?: number;
  rawBody?: string;
  match?: Matcher;
  sequence?: SequenceStep[];
};

const generatedEndpoints = ${endpointJson} as Array<{
  id: string;
  scenarios: Scenario[];
}>;
const endpointScenarios = new Map<string, Scenario[]>(
  generatedEndpoints.map((endpoint) => [endpoint.id, endpoint.scenarios]),
);
const sequenceCalls = new Map<string, number>();

function advanceSequenceCall(
  calls: Map<string, number>,
  key: string,
  sequenceLength: number,
): number {
  const call = calls.get(key) ?? 0;
  calls.set(key, Math.min(call + 1, sequenceLength));
  return Math.min(call, sequenceLength - 1);
}

export const scenarioIds = Array.from(
  new Set(Array.from(endpointScenarios.values()).flatMap((scenarios) =>
    scenarios.map((scenario) => scenario.id),
  )),
);

function partialMatch(actual: unknown, expected: unknown): boolean {
  if (expected === undefined) return true;
  if (Array.isArray(expected)) {
    return Array.isArray(actual) &&
      expected.every((value, index) => partialMatch(actual[index], value));
  }
  if (expected !== null && typeof expected === "object") {
    if (actual === null || typeof actual !== "object") return false;
    return Object.entries(expected).every(([key, value]) =>
      partialMatch((actual as Record<string, unknown>)[key], value),
    );
  }
  return Object.is(actual, expected);
}

async function requestBody(request: Request): Promise<unknown> {
  if (request.body === null) return undefined;
  try {
    return await request.clone().json();
  } catch {
    return undefined;
  }
}

function matches(request: Request, body: unknown, matcher?: Matcher): boolean {
  if (!matcher) return false;
  const url = new URL(request.url);
  if (matcher.query &&
      !Object.entries(matcher.query).every(([key, value]) =>
        key !== "__scenario" && url.searchParams.get(key) === value)) {
    return false;
  }
  if (matcher.headers &&
      !Object.entries(matcher.headers).every(([key, value]) =>
        key.toLowerCase() !== "x-api-scenario" &&
        request.headers.get(key)?.toLowerCase() === value.toLowerCase())) {
    return false;
  }
  return !matcher.body || partialMatch(body, matcher.body);
}

function resolveScenario(
  endpointId: string,
  request: Request,
  body: unknown,
): Scenario | undefined {
  const scenarios = endpointScenarios.get(endpointId) ?? [];
  const headerScenario = request.headers.get("x-api-scenario");
  const queryScenario = new URL(request.url).searchParams.get("__scenario");
  const explicitId = headerScenario ?? queryScenario;
  if (explicitId) return scenarios.find((scenario) => scenario.id === explicitId);
  return scenarios.find((scenario) => matches(request, body, scenario.match)) ??
    scenarios.find((scenario) => scenario.id === "success");
}

function selectedStep(endpointId: string, scenario: Scenario): Scenario | SequenceStep {
  if (!scenario.sequence?.length) return scenario;
  const key = endpointId + ":" + scenario.id;
  const call = advanceSequenceCall(sequenceCalls, key, scenario.sequence.length);
  return scenario.sequence[Math.min(call, scenario.sequence.length - 1)]!;
}

async function respond(
  endpointId: string,
  request: Request,
  body: unknown,
): Promise<Response> {
  const scenario = resolveScenario(endpointId, request, body);
  if (!scenario) {
    const requested = request.headers.get("x-api-scenario") ??
      new URL(request.url).searchParams.get("__scenario") ?? "";
    return HttpResponse.json(
      { error: { code: "UNKNOWN_SCENARIO", message: \`Unknown scenario: \${requested}\` } },
      { status: 400 },
    );
  }
  const step = selectedStep(endpointId, scenario);
  const kind = "kind" in step ? step.kind : scenario.kind;
  if (step.delayMs) await delay(step.delayMs);
  if (kind === "timeout") return new Promise<never>(() => {});
  if (kind === "offline") return HttpResponse.error();
  if (kind === "malformed") {
    return HttpResponse.text(step.rawBody ?? "<not-json>", {
      status: step.status ?? 200,
    });
  }
  return HttpResponse.json(step.body ?? null, {
    status: step.status ?? 200,
    ...(step.headers ? { headers: step.headers } : {}),
  });
}

export const handlers = [
${indent(handlers, 2).replace(/\n$/, "")}
];
`;
}

export function generateTypeDefinitions(
  manifest: ProjectScenarioManifest,
): string {
  const declarations = manifest.endpoints.flatMap((endpoint) => {
    const prefix = pascalCase(endpoint.id);
    const requestBodies = endpoint.variants
      .map((variant) => variant.request.body)
      .filter((body) => body !== undefined);
    const responseBodies = endpoint.variants
      .filter((variant) => variant.response !== undefined)
      .map((variant) => variant.response?.body)
      .filter((body) => body !== undefined);
    return [
      renderUnionType(`${prefix}Request`, requestBodies),
      renderUnionType(`${prefix}Response`, responseBodies),
    ];
  });

  return `// Generated by Curly. Do not edit.

${declarations.join("\n\n")}
`;
}

export function generateAgentContext(manifest: AnyManifest): string {
  if (!("endpoints" in manifest)) {
    return generateLegacyAgentContext(manifest);
  }
  const endpoints = manifest.endpoints;

  const summaries = endpoints
    .map(
      (endpoint) =>
        `- \`${endpoint.method} ${endpoint.normalizedPath}\` — ${endpoint.variants.length} request variant(s), ${endpoint.scenarios.length} triggerable scenario(s)`,
    )
    .join("\n");
  const variants = endpoints
    .map((endpoint) => {
      const rows = endpoint.variants
        .map((variant) => {
          const response = variant.response;
          return `| \`${endpoint.method} ${endpoint.normalizedPath}\` | \`${variant.id}\` | ${formatMatcher(
            variant.match,
          )} | ${
            response === undefined
              ? "Generic generated response"
              : `HTTP ${response.status}: ${variant.response?.source ?? "inline fixture"}`
          } |`;
        })
        .join("\n");
      return rows;
    })
    .join("\n");
  const scenarios = endpoints
    .flatMap((endpoint) =>
      endpoint.scenarios.map(
        (scenario) =>
          `- \`${scenario.id}\`${scenario.sequence ? " (sequence)" : ""}: ${scenario.description}`,
      ),
    )
    .filter((line, index, lines) => lines.indexOf(line) === index)
    .join("\n");
  const exactScenarioIds = endpoints
    .map(
      (endpoint) =>
        `- \`${endpoint.method} ${endpoint.normalizedPath}\`: ${endpoint.scenarios
          .map((scenario) => `\`${scenario.id}\``)
          .join(", ")}`,
    )
    .join("\n");
  const checklist = endpoints
    .flatMap((endpoint) =>
      endpoint.scenarios.map((scenario) =>
        stateChecklistItem(scenario.id, scenario.description),
      ),
    )
    .filter((line, index, lines) => lines.indexOf(line) === index)
    .join("\n");

  return `# Curly API Agent Context

## Endpoint Summary

${summaries}

Types are generated in \`types.ts\`. Treat them as inferred from committed fixtures,
not as proof of undocumented backend constraints.

## Payload-to-Response Variants

| Endpoint | Variant | Partial match | Response |
| --- | --- | --- | --- |
${variants}

## Triggerable Scenarios

Use these exact IDs; do not shorten suffixed IDs to a generic alias:

${exactScenarioIds}

Set \`x-api-scenario: <id>\` or append \`?__scenario=<id>\`.
Resolution order is header, query parameter, first request matcher, then default.
Control values are excluded from query/header matching.

${scenarios}

## Frontend States to Handle

${checklist}

## Deterministic Limitations

- Response shapes are inferred only from supplied JSON fixtures.
- Request matchers use partial structural equality.
- Business rules and domain-specific state transitions are not invented.
- Sequence counters advance per endpoint/scenario and remain on the final step.
- No model or network service was used to generate this context.
`;
}

function renderEndpointHandler(endpoint: EndpointManifest): string {
  const method = endpoint.method.toLowerCase();
  return `http.${method}(${JSON.stringify(
    endpoint.routeUrl,
  )}, async ({ request }) => {
  return respond(
    ${JSON.stringify(endpoint.id)},
    request,
    await requestBody(request),
  );
})`;
}

function renderUnionType(name: string, values: unknown[]): string {
  const schemas = values.map((value) => inferSchema([value]));
  const unique = [...new Map(schemas.map((schema) => [
    JSON.stringify(schema),
    schemaToType(schema),
  ])).values()];
  const type = unique.length === 0 ? "unknown" : unique.join(" | ");
  return `export type ${name} = ${type};`;
}

function stateChecklistItem(id: string, description: string): string {
  if (id === "timeout" || id === "offline") {
    return `- [ ] Handle transport failure: ${description}`;
  }
  if (id === "minimal-fields") {
    return "- [ ] Render nullable and minimally populated responses safely.";
  }
  if (id.startsWith("empty-list")) {
    return "- [ ] Render an explicit empty collection state.";
  }
  if (id === "retry-succeeds") {
    return "- [ ] Keep retry/polling state valid across repeated calls.";
  }
  if (id === "slow-response") {
    return "- [ ] Show loading state without layout shift or duplicate submission.";
  }
  return `- [ ] Handle ${id}: ${description}`;
}

function formatMatcher(matcher: EndpointManifest["variants"][number]["match"]): string {
  const parts = [
    matcher.query ? `query ${JSON.stringify(matcher.query)}` : undefined,
    matcher.headers ? `headers ${JSON.stringify(matcher.headers)}` : undefined,
    matcher.body !== undefined ? `body ${JSON.stringify(matcher.body)}` : undefined,
  ].filter(Boolean);
  return parts.length === 0 ? "none" : parts.join("; ");
}

function pascalCase(value: string): string {
  return value
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
}

function indent(source: string, spaces: number): string {
  const prefix = " ".repeat(spaces);
  return source
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");
}

function generateLegacyAgentContext(manifest: ScenarioManifest): string {
  const list = manifest.scenarios
    .map(
      (scenario) =>
        `- \`${scenario.id}\`: ${scenario.description}${
          scenario.status === undefined ? "" : ` (HTTP ${scenario.status})`
        }`,
    )
    .join("\n");
  return `# API scenario context

Operation: \`${manifest.request.method} ${manifest.request.url}\`

Select a mock scenario with the \`x-api-scenario\` request header or the
\`__scenario\` query parameter. The default is \`success\`.

## Generated scenarios

${list}

## Important limitations

- Response payloads are generic placeholders, not captured backend behavior.
- Replace the \`success\` payload with a real response example.
- Business-specific errors and state transitions must be added explicitly.
- Generated artifacts contain no LLM output and are deterministic.
`;
}

export function advanceSequenceCall(
  calls: Map<string, number>,
  key: string,
  sequenceLength: number,
): number {
  const call = calls.get(key) ?? 0;
  calls.set(key, Math.min(call + 1, sequenceLength));
  return Math.min(call, sequenceLength - 1);
}
