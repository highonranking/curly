# Changelog

## 0.1.0

- Added deterministic curl-to-scenario generation for frontend API work.
- Added HAR import with filtering, redaction, grouping, and deduplication.
- Added response contract drift verification with strict and additive modes.
- Added multi-variant query, header, and body matchers.
- Added fixture-derived types, empty-list, and minimal-field scenarios.
- Added sequential scenarios such as `retry-succeeds`.
- Added MSW handlers, coverage reports, and agent-readable context.
- Added deterministic secret redaction for common headers, tokens, query
  parameters, and sensitive JSON fields.
