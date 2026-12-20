export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS";

export interface ParsedRequest {
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  rawBody?: string;
}

export interface RequestMatcher {
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface ResponseFixture {
  status: number;
  headers?: Record<string, string>;
  body: unknown;
  source?: string;
}

export type ScenarioKind = "http" | "timeout" | "offline" | "malformed";

export interface SequenceStep {
  status: number;
  delayMs?: number;
  headers?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
}

export interface Scenario {
  id: string;
  kind: ScenarioKind;
  description: string;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  delayMs?: number;
  rawBody?: string;
  match?: RequestMatcher;
  sequence?: SequenceStep[];
}

export interface ScenarioManifest {
  version: 1 | 2;
  request: ParsedRequest;
  scenarios: Scenario[];
}

export interface RequestVariant {
  id: string;
  source: string;
  request: ParsedRequest;
  match: RequestMatcher;
  response?: ResponseFixture;
}

export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  additionalProperties?: false;
}

export interface EndpointManifest {
  id: string;
  method: HttpMethod;
  normalizedPath: string;
  routeUrl: string;
  variants: RequestVariant[];
  scenarios: Scenario[];
  requestSchema: JsonSchema;
  responseSchema: JsonSchema;
}

export interface ProjectScenarioManifest {
  version: 2;
  endpoints: EndpointManifest[];
}

export interface CoverageReport {
  operation?: string;
  operations?: string[];
  generated: number;
  coveredScenarioIds: string[];
  categories: {
    success: number;
    clientErrors: number;
    serverErrors: number;
    transportErrors: number;
    responseIntegrity: number;
  };
  limitations: string[];
}

export type DriftKind = "breaking" | "additive";

export interface DriftChange {
  kind: DriftKind;
  path: string;
  message: string;
}

export interface DriftReport {
  endpoint: string;
  clean: boolean;
  changes: DriftChange[];
}
