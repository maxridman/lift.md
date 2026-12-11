---
paths:
  - "src/**"
  - "tests/**"
---
# Testing

- Domain logic is test-first: failing test, minimal code, refactor.
- SQL behaviour is tested against real Postgres 17 (integration tests), never mocks.
- External systems only through fakes at the ports. No test calls a real external service.
- Never skip, delete or weaken a test to get CI green.
- Every bug fix starts with a failing regression test.
- Coverage floors and journeys: docs/TESTING.md sections 4 and 5. New mutating service function: the permission coverage test must include it.
