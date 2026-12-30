# Voice secretary: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-jeuq07` before its merge into `main` |
| **Date** | 2026-12-30 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Calls to a voice secretary from the CRM. Plan [voice-secretary.plan.md](../../.claude/plans/voice-secretary.plan.md), approved 2026-12-30, [ADR-123](../DECISIONS.md#adr-123). Migration `0133`, permissions `secretary.call` and `secretary.manage`, a voice process, dependency `@elevenlabs/client` 1.45.0 |
| **ECC** | plugin `ecc` 2.2.3; skill `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in progress**: criteria 1 to 7 verified; no real call has been made yet (criteria 9 to 11) |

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
SQL:       PASS (module boundaries hold; no schema drift)
Tests:     PASS unit and component 3,956 of 3,956
           Integration: secretary, secretary-tools, voice-gateway, roles 40 of 40;
           the whole integration suite runs in CI
           e2e: secretary.spec.ts against a production build and a stand-in for both
           providers; axe clean. The call gets its line; no sound is exchanged
Outside:   NOT VERIFIED. No request was made to ElevenLabs or Anthropic: the key lacks
           rights and paid checks wait for Max. The adapters follow the providers' docs
Coverage:  floors enforced by CI; not measured by hand
Security:  PASS no secrets in the change
Overall:   READY for merge once CI is green
Target:    NOT PERFORMED (crm.lift.md): needs the voice service, its address and a new key
```

## 2. Acceptance criteria

Listed with their tests in [ROADMAP.md](../ROADMAP.md#voice-secretary-adr-123).

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Plan first, Max's confirmation | PASS | the plan document, then "Ок начни реализовывать пока без sip от оператора" (2026-12-30) |
| Search first | PASS | provider agents, a pipeline of our own, the provider's server package compared (ADR-123) |
| Measurable acceptance criteria | PASS | ROADMAP section, 11 criteria |
| Tests | PASS | engine, adapters, tools, calls, gateway, component, e2e |
| Code review | PASS | `ecc:typescript-reviewer`: 0 critical, 2 high (a wrong house number matched, the debt total too low), 3 medium, 7 low; all fixed but the one import by path below |
| Security review | PASS | `ecc:security-reviewer`: 0 critical, 3 high (sockets of refused strangers, identifiers in speech, unredacted record names), 3 medium, 6 low; high fixed, medium fixed or the claim corrected, the low ones left are in section 4 |
| Database review | PASS | `ecc:database-reviewer`: 0 critical, 0 high, 2 medium, 6 low; all fixed |
| Review of the fixes | PARTIAL | the fixes came after the reviews; covered by new tests, not by a second agent review |
| Architecture compliance | PASS | cross-module only through `@/modules/<m>`; `authorize` first; provider calls only in the worker and the voice process. Exception: the settings screen takes the assistant's spend table and budget schema by path, as a client component can't import the module's server index |
| Docs and status | PASS | ADR-123 and the owning docs; Help in ro, ru, en; CRM update 2026.12.30.9 |
| Tech debt recorded | PASS | section 4 |

## 4. Findings left open

- **LOW** The provider's signature isn't bound to one conversation; replaying it needs a break-in on TLS.
- **LOW** The CSP allows ElevenLabs' addresses to every signed-in person, not only to those who may call.
- **LOW** An answer stopped after its request was sent keeps the highest price held, so the budget can look fuller than it is.
- The number of questions in a call isn't limited, only its ten minutes and the monthly budget.
- No Call button on the field home `/m`, no phone lines, no web search.
