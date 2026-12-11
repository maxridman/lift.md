---
paths:
  - "src/**"
---
# Module boundaries

- Import another module only via `@/modules/<name>` (its `index.ts`). Never deep-import `@/modules/<name>/service/...`, `db/...` or `engine/...` from outside that module.
- A module's Drizzle tables are referenced only from its own `db/` folder. No SQL joins across schemas; reporting reads `v_public_*` views.
- Service and query functions have the signature `fn(ctx: ActorContext, input: T, tx?: Tx)` and call `authorize(ctx, '<permission>')` first.
- Upstream modules needing a downstream decision define a port in `ports.ts`; `src/composition/` wires it (docs/ARCHITECTURE.md section 4.3).
- Adapters in `src/integrations/` are imported only by `src/composition/`. Every port has a fake.
- Shared code goes to `src/platform/` (non-UI) or `src/ui/` (UI), not copied between modules.
- New module, table, event or port: update docs/ARCHITECTURE.md section 4.2 in the same change.
