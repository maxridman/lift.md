# AI assistant and on-screen guides: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-jeuq07`, PR #188, 2026-12-26 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | [ADR-105](../DECISIONS.md#adr-105), plan [ai-assistant.plan.md](../../.claude/plans/ai-assistant.plan.md) steps 1 to 5, and the answer test of step 6 |
| **ECC** | plugin `ecc` 2.2.3; skills `search-first`, `tdd-workflow`, `verification-loop`; agents `code-reviewer`, `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 4, 5, 8 and 10 need real AI calls, a pilot month or Max |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit and component 2,889 before the answer test, whose own tests pass (CI reruns all);
           integration 869 passed, 10 skipped (Postgres 17)
E2E:       PASS all 129 guides in ro, the player and the assistant panel against a local stand-in
Security:  PASS no secrets, no console.log in src
Overall:   READY for PR
Target:    NOT PERFORMED (no real call to Anthropic or ElevenLabs yet)
Next permitted step: pnpm assistant:test on Railway, once Max agrees; then his live check
```

## 2. Acceptance criteria

Status is in [ROADMAP.md](../ROADMAP.md#ai-assistant-in-the-crm-adr-105). Open:

| Criterion | Status | Why |
|---|---|---|
| 4. Right answers | NOT VERIFIED | `pnpm assistant:test` is built and was run against a stand-in only; the key is on Railway |
| 5. Speed | NOT VERIFIED | measured on the pilot; the answer test gives a first figure |
| 8. Cost against the bills | NOT VERIFIED | needs a pilot month |
| 10. Live check | NOT VERIFIED | Max; spoken answers also need the Text to Speech right on the ElevenLabs key |

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Search first, plan first | PASS | plan confirmed by Max 2026-12-25; `driver.js` chosen over two AGPL libraries |
| Code, security and database review | PASS | no CRITICAL. Guides review: 2 HIGH (steps of one guide shifted, another tied to the wrong scenario), 5 MEDIUM, 2 LOW, all fixed |
| Architectural compliance | PASS | module `assistant` behind its `index.ts`, authorize first, calls only in the worker through the outbox, audit rows, UI from `@/ui`, strings in three languages |
| Exception to the rule on personal data | PASS | approved by Max for this assistant only; recorded in SECURITY and ADR-105 |
| Docs and status | PASS | owning docs, help article, two CRM update files, PROGRESS |
| Unresolved issues recorded | PASS | section 4 and PROGRESS |

## 4. Open items and tech debt

1. Scenarios marked `LATER` in `src/modules/help/not-shown.ts` have no guide yet.
2. CI presses the last saving button in ten guides only.
3. The static check of guide controls can't tell which form a field name belongs to; the browser job does (it found one such mistake).
4. The provider terms of ElevenLabs don't say whether customer data is used for training (SECURITY).
