# Curly API Scenarios

Curly is a deterministic, no-LLM CLI that converts curl requests and committed
JSON response fixtures into portable API contracts for frontend development.

It generates:

- `scenarios.json`: grouped endpoints, partial request matchers, inferred JSON
  Schema, captured variants, and generated edge cases
- `handlers.ts`: multi-route MSW handlers with request matching and sequences
- `types.ts`: inferred TypeScript request and response unions
- `agent-context.md`: endpoint variants, triggers, and frontend-state checklist
- `api-context.md`: compatibility copy of `agent-context.md`
- `coverage.json`: generated scenario coverage and limitations

## Generate from one curl

```bash
npx --package=curly-api-scenarios curly generate request.curl
```

For a local checkout:

```bash
npm install
npm run build
node dist/cli.js generate request.curl --output .api-scenarios
```

Pair an explicit fixture when needed:

```bash
npx --package=curly-api-scenarios curly generate request.curl \
  --response request.response.json

# Local checkout
node dist/cli.js generate request.curl --response request.response.json
```

## Generate multiple variants

```bash
npx --package=curly-api-scenarios curly generate card.curl cash.curl
npx --package=curly-api-scenarios curly generate ./api-curls

# Local checkout
node dist/cli.js generate card.curl cash.curl
# or
node dist/cli.js generate ./api-curls
```

Sibling fixtures are discovered automatically:

```text
card.curl
card.response.json       # HTTP 200
cash.curl
cash.201.json            # HTTP 201
```

Curly groups requests by `METHOD + normalized path`. Numeric IDs and UUID path
segments become `:id`, so these belong to one endpoint:

```text
GET /orders/123
GET /orders/550e8400-e29b-41d4-a716-446655440000
```

Request query params, headers, and JSON bodies become partial match rules. A
committed fixture supplies the corresponding response payload.

## Import browser DevTools captures

```bash
npx --package=curly-api-scenarios curly import network.har
npx --package=curly-api-scenarios curly import network.har \
  --include "*/api/*" --output .api-scenarios
```

Import accepts URL/path substrings and glob patterns containing `*`, `**`, or
`?`. It skips static assets, OPTIONS requests, and empty successful responses,
redacts captured secrets, groups endpoints, and emits the same artifacts as
`generate`.

## Verify response fixtures

```bash
npx --package=curly-api-scenarios curly verify \
  .api-scenarios/scenarios.json latest-response.json
```

For multi-endpoint contracts, select the endpoint:

```bash
npx --package=curly-api-scenarios curly verify \
  .api-scenarios/scenarios.json latest-response.json \
  --endpoint "GET /orders/:id"
```

Matching responses and additive fields exit with `0`. Removed required fields,
type changes, and non-null-to-null changes exit with `1`. Use `--strict` to
also fail on additive fields.

## Scenario resolution

MSW handlers resolve in this strict order:

1. `x-api-scenario` request header
2. `__scenario` query parameter
3. first partial request matcher
4. default `success`

Available deterministic scenarios include:

- captured success variants
- empty list and minimal-field variants inferred from fixtures
- 400, 401, 403, 404, 422, 429, and 500
- slow response, timeout, offline, and malformed JSON
- `retry-succeeds`, which fails once and then remains successful

Select a scenario:

```ts
fetch("/orders/123", { headers: { "x-api-scenario": "offline" } });
fetch("/orders/123?__scenario=unauthorized");
```

## Fixture format

A response fixture can contain plain JSON:

```json
{
  "id": "order-123",
  "items": []
}
```

Or explicit metadata:

```json
{
  "status": 201,
  "headers": {
    "x-request-id": "test-request"
  },
  "body": {
    "id": "order-123"
  }
}
```

## Safety and determinism

Authorization, cookie, X-API-Key, bearer/basic tokens, token-like query values,
and sensitive JSON fields are replaced before output. No LLM, network request,
API key, or remote service is used.

Review generated artifacts before committing them. Redaction is conservative,
but custom secret formats still require a developer check.

## Scope

The MVP supports common REST curl commands and JSON response fixtures. It does
not execute curl requests, infer undocumented business rules, parse OpenAPI,
or invent domain-specific state transitions. Add captured variants for
business behavior rather than relying on generic errors.

Generated MSW handlers require `msw` in the consuming frontend project.

## Development

```bash
npm test
npm run test:frontend
npm pack --dry-run
```
