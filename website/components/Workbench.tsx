"use client";

import { Check, LoaderCircle, RotateCcw, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CodeBlock } from "./CodeBlock";

const presets = ["Yatra autoSuggest (GET)", "Checkout Error (POST)", "HAR Export (Multi-endpoint)"] as const;
type Preset = (typeof presets)[number];
type Output = "types.ts" | "handlers.ts" | "agent-context.md" | "coverage.json";
type Scenario = "default" | "empty-list-airports" | "empty-list-nearbyAirports" | "unauthorized" | "bad-request" | "retry-succeeds";

const output: Record<Preset, Record<Output, string>> = {
  "Yatra autoSuggest (GET)": {
    "types.ts": `export type GetNearbyServiceAutosuggestResponse = {
  id: string;
  key: string;
  airports: Array<{
    city: string;
    country: string;
    esKey: string;
    alias?: string;
    flight: Array<{ ac: string; ct: string; cn: string }>;
  }>;
  nearbyAirports: Array<{
    city: string;
    flight: Array<{ ac: string; dt: number; isNearby: boolean }>;
  }>;
};`,
    "handlers.ts": `http.get("/nearby-service/autoSuggest", async ({ request }) => {
  const scenario = request.headers.get("x-api-scenario")
    ?? new URL(request.url).searchParams.get("__scenario");

  if (scenario) return resolveExactScenario(scenario);
  if (matches(request, variantMatcher)) return successResponse;
  return defaultResponse;
});`,
    "agent-context.md": `## Exact scenario IDs

- \`default\`
- \`empty-list-airports\`
- \`empty-list-nearbyAirports\`
- \`unauthorized\`
- \`bad-request\`
- \`retry-succeeds\`

Trigger with x-api-scenario or __scenario.
Resolution: header → query → matcher → default.`,
    "coverage.json": `{
  "generated": 16,
  "categories": {
    "success": 5,
    "clientErrors": 6,
    "transportErrors": 2,
    "responseIntegrity": 1
  }
}`,
  },
  "Checkout Error (POST)": {
    "types.ts": `export type PostCheckoutRequest =
  | { method: "card"; items: Array<{ sku: string; quantity: number }> }
  | { method: "upi"; vpa: string };

export type PostCheckoutResponse =
  | { id: string; state: "confirmed" }
  | { errors: Record<string, string[]> };`,
    "handlers.ts": `http.post("/checkout", async ({ request }) => {
  const body = await request.clone().json();
  if (matchesBody(body, { method: "card" })) {
    return HttpResponse.json(cardResponse, { status: 201 });
  }
  return HttpResponse.json(validationResponse, { status: 422 });
});`,
    "agent-context.md": `## Request variants

| Match body | Response |
| --- | --- |
| \`{ method: "card" }\` | 201 checkout |
| \`{ method: "upi" }\` | 422 provider validation |

Explicit scenarios: \`bad-request\`, \`validation-error\`, \`server-error\`.`,
    "coverage.json": `{
  "operations": ["POST /checkout"],
  "generated": 14,
  "capturedVariants": 2,
  "transportErrors": 2
}`,
  },
  "HAR Export (Multi-endpoint)": {
    "types.ts": `export type GetApiOrdersIdResponse = {
  id: string;
  state: "pending" | "confirmed";
};

export type GetApiCustomersResponse = Array<{
  id: string;
  name: string;
}>;`,
    "handlers.ts": `export const handlers = [
  http.get("/api/orders/:id", orderHandler),
  http.get("/api/customers", customerHandler),
  http.post("/api/orders", createOrderHandler),
];

// Imported HAR entries are deduplicated by method, path, matcher, and status.`,
    "agent-context.md": `## Endpoint Summary

- GET /api/orders/:id — 4 scenarios
- GET /api/customers — 13 scenarios
- POST /api/orders — 15 scenarios

Secrets were redacted before schema inference.
Static assets and OPTIONS requests were excluded.`,
    "coverage.json": `{
  "operations": 3,
  "generated": 32,
  "importedEntries": 7,
  "deduplicatedEntries": 2
}`,
  },
};

const inputs: Record<Preset, { request: string; fixture: string }> = {
  "Yatra autoSuggest (GET)": {
    request: `curl "https://www.yatra.com/nearby-service/autoSuggest?key=bom" \\
  -H "accept: application/json" \\
  -H "authorization: Bearer [REDACTED]"`,
    fixture: `{
  "id": "908b…",
  "key": "bom",
  "airports": [
    { "city": "Mumbai", "country": "India", "esKey": "bom" },
    { "city": "Bom Jesus Da Lapa", "country": "Brazil" }
  ],
  "nearbyAirports": [
    { "city": "Pune", "flight": [{ "dt": 121 }] }
  ]
}`,
  },
  "Checkout Error (POST)": {
    request: `curl -X POST "https://api.example.test/checkout" \\
  -H "authorization: Bearer [REDACTED]" \\
  -d '{"method":"card","coupon":"[REDACTED]"}'`,
    fixture: `{
  "status": 422,
  "body": {
    "errors": {
      "card": ["Provider temporarily declined"]
    }
  }
}`,
  },
  "HAR Export (Multi-endpoint)": {
    request: `log.entries: [
  GET /api/orders/17
  GET /api/customers?segment=active
  POST /api/orders
  GET /assets/app.js  ← skipped
  OPTIONS /api/orders ← skipped
]

--include "/api/"`,
    fixture: `response.headers:
  Set-Cookie: [REDACTED]
  Content-Type: application/json

response.content:
  { "id": "order-17", "state": "confirmed" }`,
  },
};

export function Workbench() {
  const [preset, setPreset] = useState<Preset>(presets[0]);
  const [tab, setTab] = useState<Output>("types.ts");
  const [scenario, setScenario] = useState<Scenario>("default");
  const [retryFailed, setRetryFailed] = useState(false);

  return (
    <div className="workbench" data-inspect="Interactive workbench" data-inspect-name="Workbench">
      <div className="preset-bar">
        <span className="mono-label">INPUT PRESET</span>
        <div className="preset-tabs" role="tablist" aria-label="Workbench preset">
          {presets.map((item) => (
            <button type="button" key={item} role="tab" aria-selected={preset === item} className={preset === item ? "active" : ""} onClick={() => { setPreset(item); setScenario("default"); setRetryFailed(false); }}>
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="workbench-grid">
        <div className="workbench-input">
          <CodeBlock code={inputs[preset].request} label="CAPTURED REQUEST" language="shell" />
          <CodeBlock code={inputs[preset].fixture} label="RESPONSE FIXTURE" language="json" />
        </div>
        <div className="workbench-output">
          <div className="output-tabs" role="tablist" aria-label="Generated output">
            {(Object.keys(output[preset]) as Output[]).map((item) => (
              <button type="button" role="tab" aria-selected={tab === item} key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>
                {item}
              </button>
            ))}
          </div>
          <CodeBlock code={output[preset][tab]} label={tab} language={tab.endsWith(".ts") ? "typescript" : tab.endsWith(".json") ? "json" : "markdown"} />
        </div>
      </div>

      {preset === "Yatra autoSuggest (GET)" ? (
        <div className="scenario-stage">
          <div>
            <span className="mono-label">SCENARIO STATE</span>
            <h3>Drive the response with the generated ID.</h3>
          </div>
          <div className="scenario-pills" role="group" aria-label="Autosuggest scenarios">
            {(["default", "empty-list-airports", "empty-list-nearbyAirports", "unauthorized", "bad-request", "retry-succeeds"] as Scenario[]).map((item) => (
              <button type="button" className={scenario === item ? "active" : ""} key={item} onClick={() => { setScenario(item); setRetryFailed(item === "retry-succeeds"); }}>
                {item}
              </button>
            ))}
          </div>
          <Preview scenario={scenario} retryFailed={retryFailed} onRetry={() => setRetryFailed(false)} />
        </div>
      ) : null}
    </div>
  );
}

function Preview({ scenario, retryFailed, onRetry }: { scenario: Scenario; retryFailed: boolean; onRetry: () => void }) {
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => setLoading(false), 180);
    return () => window.clearTimeout(timer);
  }, [scenario, retryFailed]);

  const hasPrimary = scenario !== "empty-list-airports";
  const hasNearby = scenario !== "empty-list-nearbyAirports";
  const error = scenario === "unauthorized" ? "401 · Authentication required" : scenario === "bad-request" ? "400 · Search request is invalid" : retryFailed ? "500 · Temporary failure" : null;

  return (
    <div className="preview">
      <div className="preview-top">
        <span className="mono-label">LIVE PREVIEW</span>
        <span className="preview-route">GET /nearby-service/autoSuggest</span>
      </div>
      <div className="search-shell">
        <Search size={17} />
        <span>bom</span>
        <kbd>⌘ K</kbd>
      </div>
      <div className="preview-result" aria-live="polite">
        {loading ? <div className="loading-state"><LoaderCircle className="spin" size={18} /> Resolving contract…</div> : error ? (
          <div className="error-state">
            <X size={18} />
            <div><strong>{error}</strong><span>{scenario === "retry-succeeds" ? "Sequence step 1 of 2" : "No automatic retry"}</span></div>
            {scenario === "retry-succeeds" ? <button type="button" onClick={onRetry}><RotateCcw size={14} /> Retry</button> : null}
          </div>
        ) : !hasPrimary ? <div className="empty-state">No primary airport suggestions found.</div> : (
          <div className="result-list">
            <div><i> </i><span><strong>Mumbai</strong><small>Chhatrapati Shivaji International · BOM</small></span><b>IN</b></div>
            <div><i> </i><span><strong>Bom Jesus Da Lapa</strong><small>Bom Jesus Da Lapa · LAZ</small></span><b>BR</b></div>
            {!hasNearby ? null : <div className="nearby-line"><Check size={14} /> 5 nearby airport variants available</div>}
          </div>
        )}
      </div>
    </div>
  );
}
