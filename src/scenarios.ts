import type {
  CoverageReport,
  ParsedRequest,
  ProjectScenarioManifest,
  Scenario,
  ScenarioManifest,
} from "./types.js";

export function createManifest(request: ParsedRequest): ScenarioManifest {
  return {
    version: 1,
    request,
    scenarios: createScenarios(request),
  };
}

export function createScenarios(request: ParsedRequest): Scenario[] {
  const successStatus = request.method === "POST" ? 201 : 200;
  const successBody = request.method === "GET" ? [] : { ok: true };

  return [
    {
      id: "success",
      kind: "http",
      description: "Successful response using a generic empty payload.",
      status: successStatus,
      body: successBody,
    },
    {
      id: "bad-request",
      kind: "http",
      description: "Request is rejected as malformed.",
      status: 400,
      body: { error: { code: "BAD_REQUEST", message: "Invalid request." } },
    },
    {
      id: "unauthorized",
      kind: "http",
      description: "Authentication credentials are missing or expired.",
      status: 401,
      body: { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
    },
    {
      id: "forbidden",
      kind: "http",
      description: "Authenticated user is not allowed to perform the operation.",
      status: 403,
      body: { error: { code: "FORBIDDEN", message: "Access denied." } },
    },
    {
      id: "not-found",
      kind: "http",
      description: "Requested resource does not exist.",
      status: 404,
      body: { error: { code: "NOT_FOUND", message: "Resource not found." } },
    },
    {
      id: "validation-error",
      kind: "http",
      description: "Request is valid JSON but fails field validation.",
      status: 422,
      body: {
        error: {
          code: "VALIDATION_ERROR",
          message: "One or more fields are invalid.",
          fields: { example: ["Invalid value."] },
        },
      },
    },
    {
      id: "rate-limited",
      kind: "http",
      description: "Server asks the client to retry later.",
      status: 429,
      headers: { "Retry-After": "10" },
      body: { error: { code: "RATE_LIMITED", message: "Retry later." } },
    },
    {
      id: "server-error",
      kind: "http",
      description: "Backend fails unexpectedly.",
      status: 500,
      body: { error: { code: "INTERNAL_ERROR", message: "Try again." } },
    },
    {
      id: "slow-response",
      kind: "http",
      description: "Successful response after a significant delay.",
      status: successStatus,
      delayMs: 2500,
      body: successBody,
    },
    {
      id: "timeout",
      kind: "timeout",
      description: "Request never resolves, simulating a client timeout.",
    },
    {
      id: "offline",
      kind: "offline",
      description: "Transport fails before an HTTP response is received.",
    },
    {
      id: "malformed-response",
      kind: "malformed",
      description: "Backend returns invalid JSON.",
      status: successStatus,
      rawBody: "<not-json>",
    },
  ];
}

export function createCoverageReport(
  manifest: ScenarioManifest | ProjectScenarioManifest,
): CoverageReport {
  if ("endpoints" in manifest) {
    const scenarios = manifest.endpoints.flatMap((endpoint) => endpoint.scenarios);
    return {
      operations: manifest.endpoints.map(
        (endpoint) => `${endpoint.method} ${endpoint.normalizedPath}`,
      ),
      generated: scenarios.length,
      coveredScenarioIds: [
        ...new Set(scenarios.map((scenario) => scenario.id)),
      ],
      categories: createCoverageCategories(scenarios),
      limitations: [
        "Generic scenarios do not describe API-specific business rules.",
        "Schema inference reflects only committed response fixtures.",
        "A request matcher is a partial structural match, not a complete backend rules engine.",
        "Business-specific state transitions must be supplied as explicit sequence scenarios.",
      ],
    };
  }

  return {
    operation: `${manifest.request.method} ${manifest.request.url}`,
    generated: manifest.scenarios.length,
    coveredScenarioIds: manifest.scenarios.map((scenario) => scenario.id),
    categories: createCoverageCategories(manifest.scenarios),
    limitations: [
      "Generic scenarios do not describe API-specific business rules.",
      "A successful response payload must be replaced with a captured example.",
      "Schema constraints and required fields are not inferred without OpenAPI or JSON Schema.",
    ],
  };
}

function createCoverageCategories(scenarios: Scenario[]): CoverageReport["categories"] {
  return {
    success: scenarios.filter(
      (scenario) =>
        scenario.id.startsWith("success") ||
        scenario.id.startsWith("empty-list") ||
        scenario.id === "minimal-fields" ||
        scenario.id === "slow-response" ||
        scenario.id === "retry-succeeds",
    ).length,
    clientErrors: scenarios.filter(
      (scenario) =>
        scenario.status !== undefined &&
        scenario.status >= 400 &&
        scenario.status < 500,
    ).length,
    serverErrors: scenarios.filter(
      (scenario) =>
        scenario.status !== undefined && scenario.status >= 500,
    ).length,
    transportErrors: scenarios.filter(
      (scenario) => scenario.kind === "timeout" || scenario.kind === "offline",
    ).length,
    responseIntegrity: scenarios.filter(
      (scenario) => scenario.kind === "malformed",
    ).length,
  };
}
