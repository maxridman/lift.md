---
paths:
  - "src/app/**"
  - "src/ui/**"
  - "src/modules/*/ui/**"
  - "src/dev/**"
  - "messages/**"
---
# Frontend

- Before building UI, check docs/UI-COMPONENTS.md and `/ui-preview`; extend an existing component before adding one. A new component goes in `src/ui/`, gets a registry row, a `/ui-preview` section and a component test in the same change.
- Layers and imports follow docs/FRONTEND-ARCHITECTURE.md section 1. Feature code imports UI only from `@/ui`, never from TailAdmin files, `@base-ui/react` or the chart library directly. The one exception is Lucide glyphs: screens import them from `lucide-react` to pass to `Icon` or a Button's `iconLeft`/`iconRight` (Max, 2026-12-14, after the ECC audit).
- Style only with tokens (docs/DESIGN-SYSTEM.md section 2): no hex colours, arbitrary pixel values or inline colour/spacing styles. Icons only Lucide, rendered through `Icon` from `@/ui`; lint blocks other icon sets.
- Server Components by default; `'use client'` only on leaves. Server Components call module queries, never `fetch` our own API. Filter, sort, page and tab state live in the URL.
- Money with `MoneyText` / `MoneyInput`, dates with `DateText` / `DateInput` / `DateRangePicker`, statuses with `StatusBadge`, tables with `DataTable` only.
- Forms: react-hook-form + the same Zod schema the server action uses; idempotency key; `ConfirmDialog` for destructive actions; `UnsavedChangesGuard` on editable forms.
- Every user-facing string in `messages/{ro,ru,en}.json`; formats via `platform/money` and `platform/dates` (Moldovan formats in every locale).
- `src/dev/` and `page.preview.tsx` files are dev-only: never import them from real code (ADR-030).
- WCAG 2.2 AA: labels, focus, keyboard, no colour-only signals; light and dark both checked. Field screens are designed for phones, not shrunk.
- New UI dependencies follow docs/FRONTEND-ARCHITECTURE.md section 9 (`search-first`, ADR, registry; a UI framework needs Max's approval).
