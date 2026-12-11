---
paths:
  - "src/app/**"
  - "src/ui/**"
  - "src/modules/*/ui/**"
  - "messages/**"
---
# Frontend

- Server Components by default; `'use client'` only on leaves that need state, events or browser APIs. Server Components call module queries, never `fetch` our own API.
- Import UI only from `@/ui`. Missing component: add it to `src/ui/` and to docs/DESIGN-SYSTEM.md section 5, not inside a module.
- Use semantic tokens (docs/DESIGN-SYSTEM.md section 2), never raw colours or pixel values.
- Money with `MoneyText` / `MoneyInput`, dates with `DateInput` / `DateRangePicker`, statuses with `StatusBadge`.
- Forms: react-hook-form + the same Zod schema the server action uses; send an idempotency key.
- Every user-facing string in `messages/ro.json` and `messages/ru.json` (English UI not planned, OQ-09).
- WCAG 2.2 AA: labels, focus, keyboard, no colour-only signals. Servicing and QR screens are designed for phones first.
- The UI base is TailAdmin free (ADR-019), vendored into `src/ui/` per docs/DESIGN-SYSTEM.md section 10. Never import from the template or `@base-ui/react` directly in feature code.
