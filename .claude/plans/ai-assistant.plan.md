# Plan: AI assistant inside the CRM

**Status:** confirmed 2026-12-25 (Max confirmed on 2026-12-25 with the card option "The whole plan, step by step"), which covers Driver.js, sending questions and recordings to Anthropic and ElevenLabs, the $50 monthly pilot limit and a pilot for Max only. Step 1 is built on PR #188. Decision record: [ADR-105](../../docs/DECISIONS.md#adr-105). Acceptance criteria: [ROADMAP](../../docs/ROADMAP.md#ai-assistant-in-the-crm-adr-105).

**Asked by Max (2026-12-25):** an assistant inside the CRM that people talk to by voice and text, and that shows how to do something with a cursor on the real interface: the pages to open, the buttons, the actions.

## 1. What the user gets

An **Assistant** button in the top bar opens a small panel that stays open while pages change.

1. The person types or says: "How do I confirm a stop?" (ro, ru or en).
2. The assistant answers in two to five sentences and offers **Show me**.
3. **Show me** plays a guide on the live CRM: it opens the right page, dims the rest, moves a drawn cursor to the control, and says what to do in a bubble next to it. It waits for the person's click, then goes to the next step. Back, Next and Stop are always there; Esc stops.
4. Buttons that save, approve, send or delete are **pointed at, never pressed**. The person presses them.
5. If the help has no answer, the assistant says so and offers the existing "Suggest an improvement" form.

## 2. Scope

**In:** office pages on a computer; text and voice questions; optional spoken answers; guides built from the Help scenarios; limits and a cost view.

**Out of this plan (each needs its own decision):**
- **Doing the action for the person** ("approve all statements for me"). It needs write tools, a confirmation for each action and a much larger security review.
- **Answering from company data** ("how much does client X owe?"). It would send client data to the model provider.
- Phone pages (`/m`), the Telegram Mini App and the Telegram bot. The same guides can be added there later.
- Continuous hands-free conversation (section 8, option C).

## 3. What already exists (checked in the repo, 2026-12-25)

| Need | Already there |
|---|---|
| Knowledge | Module `help`: 61 articles covering every page, ro/ru/en, with 188 step-by-step scenarios (572 steps) and 400 described screen parts. A test refuses a new page without an article |
| Who may read what | `getHelpForPage`, `getHelpArticle` and `searchHelp` already hide an article when the reader lacks its page's permission |
| Finding controls on a page | `tests/help-screens/shots/` finds the numbered screen parts for the screenshots, but through test code only; the app has no stable names for its controls |
| Speech to text | `integrations/elevenlabs/scribe.ts`, `VoiceRecorder` in `@/ui` |
| Claude | `integrations/anthropic/structurer.ts` over `fetch`, structured output checked again with Zod |
| Running paid calls | Worker with queues polled every 0.5 s, the outbox relay every 250 ms, `actorOnBehalfOf`. The bot's daily limit is a pattern to follow, not reusable: it counts calls per Telegram user, not cost |

**Missing:** names for controls, a guide player, the assistant module and panel, text to speech, token usage from the Claude adapter (it is thrown away today).

## 4. Main design decision: the model picks a guide, it doesn't invent one

The model answers with the **id of a guide that we wrote and tested**, never with a selector, a URL or a button name of its own.

- **Guides sit on the article, once for all languages:** `guides: [{ id, howTo, permissions, steps: [{ textStep, page, target }] }]`. The bubble shows the scenario's existing step text in the reader's language, so help and guides can't drift apart; several guide steps may share one text ("press Confirm, then Confirm again"). Today a scenario has no id and its steps live separately in each language, so a test is added that ro, ru and en have the same scenarios and steps.
- **`target` is a name from one typed registry.** A control carries it as `data-guide="stops.confirm"`, set through a `guideId` prop on the `@/ui` components.
- **What the player may do belongs to the target in the registry**, not to the guide's author: `look` (point), `open` (link, tab, menu, drawer: opened when the person presses Next), `fill` (wait for the person to type), `commit` (point only, the person presses). Controls that save at once, like the Broken / Out of Service choice, are `commit`. A test fails if an `open` target submits or changes anything.
- **A guide never chooses a record.** On "open a stop" it waits until the person clicks a row. The model never sees record ids.
- Before the first `commit` step the bubble says that this changes real data and that Stop is safe.
- **`permissions` lists every right the whole guide needs.** Reading an article is not enough: a technician may read about stops but not confirm them. Such a person gets a text answer that says who can do it, and no Show Me.

**Why:** the model can't point to a button that doesn't exist, can't offer an action the person has no right to do, and a changed screen fails a test before release, not in front of a user. The cost is that only written guides can be shown; other questions get a text answer from the help.

**Rejected:** the model reads the page's HTML or screenshots and clicks by itself ("computer use"). It is slower, costs several times more per question, can press the wrong button, and sends whatever client data is on the screen to the provider.

## 5. Architecture

```mermaid
flowchart LR
  P[Assistant panel] -->|server action: question| DB[(assistant tables + outbox)]
  DB --> W[Worker job assistant.answer]
  W -->|help articles the person may read| H[help module]
  W --> C[Claude API]
  W --> E[ElevenLabs: speech to text, text to speech]
  W -->|checked answer + guide id| DB
  DB -->|panel asks every 0.5 s| P
  P --> G[Guide player in the browser]
```

- **New module `assistant`** (schema `assistant`), importing `help` through its `index.ts` only. The ports `AssistantModel`, `Transcriber` and `Speaker` are wired in `src/composition/`; every port has a fake.
- **No external call inside a request** (ADR-008 stays as it is). The question is a row plus an outbox event; the worker calls the providers; the panel polls a small route. This adds about 1 second and keeps the API keys on the worker only. If the pilot shows this feels slow, streaming needs its own ADR.
- **The job, two model calls:**
  1. Input: rules, the list of articles and guides this person may see, the current page, the question, the last 4 turns. The model names up to 3 articles.
  2. Input: those articles in the person's language, with company notes. Output (JSON schema, checked with Zod): `answer`, `guideId` or null, `articleIds`, `answered: true/false`.
- The worker loads the person's permissions when it runs (`actorOnBehalfOf`), so a deactivated person gets no answer. A `guideId` or article id that isn't in the list given to the model is dropped.
- **Paid calls:** table `assistant.paid_call` (person, provider, units, model that answered, cost). The worker reserves the highest possible cost under a lock before each call and settles it after; a call with an unknown outcome keeps its reservation. Each question has a lease, so a job delivered twice doesn't pay twice; retries count.
- **Polling:** its own rate-limit bucket (the normal 120 requests a minute would be used up), 0.5 s slowing to 2 s, stops after 60 s; another person's question answers 404.
- **Guide player** in `@/ui` (`GuidePlayer`): lives in the app frame, so it survives page changes; state in `sessionStorage`; loaded only when a guide starts. It uses Driver.js for the dimmed background, bubble and waiting for controls, and draws the cursor itself. It respects "reduce motion", the keyboard and screen readers.
- **Starting from the Help tab:** the window under it is hidden and inert, so the player closes Help first and waits until the control is really visible.
- **Unsaved work:** the existing guard sees only clicks on real links, not page changes made by code. So Next in the bubble is a real link when the page changes, and a half-filled form asks first.
- **Audio (questions and spoken answers):** a short-lived table with a size limit and a file-type check, outside the `documents` module because that module keeps files and has no delete. A question's recording is erased once transcribed, 1 hour at most; a spoken answer after 1 day. The table's data is left out of the nightly dump. The transcript shows in the panel, so the person sees what was understood.

## 6. Search first: libraries (npm registry, 2026-12-25)

| Library | Licence | Dependencies | Verdict |
|---|---|---|---|
| **Driver.js 1.14.0** | MIT | none; about 15 KB gzip | **Recommended, new dependency, needs Max's approval.** Waits for elements that appear later, moves on when the real control is clicked, reports missing elements, can block clicks on a control |
| React Joyride 3.2.0 | MIT | 10 packages | Good, heavier, same work left for us |
| Shepherd.js 16, Intro.js 8.8 | AGPL-3.0 | — | Rejected: AGPL would need a paid licence for a closed product |
| NextStep 2.3, Onborda 1.2.5 | MIT | need the `motion` / `framer-motion` animation library | Rejected: a second UI dependency; Onborda has had no release since 2024 |
| Our own on Base UI | — | none | Fallback if the phase 1 trial shows Driver.js clashing with our dialogs' focus handling |

No library shows a moving cursor or continues over page changes; we write those parts. No SDK is added for Claude or ElevenLabs: the existing `fetch` adapters are extended (ADR-063).

## 7. Which model

Prices per million tokens (Claude price page, 2026-12-25) and the calculated cost of one question.

| Model | Input / output | One question | Comment |
|---|---|---|---|
| Claude Haiku 5.5 | $0.10 / $0.50 | $0.001 to $0.003 | About 20 times cheaper; Romanian and Russian quality on our help is untested |
| **Claude Sonnet 5.6** | $2 / $10 | $0.03 to $0.06 | **Default for the pilot.** Same family as the bot's current model |
| Claude Opus 5.6 | $4 / $20 | $0.05 to $0.11 | Twice the price; the provider must keep the data 30 days |

**The choice is made by a test, not by opinion:** in phase 2 the same 90 questions run on Haiku and Sonnet. If Haiku meets the acceptance numbers, it is used and the model cost becomes almost zero.

## 8. Voice options

| Option | What | Price | Verdict |
|---|---|---|---|
| A. Voice question, text answer | Existing Scribe | $0.20 per hour of audio | In the plan, phase 3 |
| **B. A + spoken answers** | ElevenLabs Flash v2.5 or v4 Turbo (both speak Romanian and Russian); each person switches it on, off by default | $0.04 per 1,000 characters, about $0.012 per answer | **Recommended, phase 4** |
| C. Live conversation like a phone call | ElevenLabs agents | $0.08 per minute, the model may be extra | Not now: several times the price of B, and the browser would talk to the provider directly, past our limits and permissions |

## 9. Cost

The earlier "$20 to $100 a month" was a rough guess. This is the calculation, for **1,500 questions a month** (7 people, about 10 a working day).

| Part | How it is counted | Haiku 5.5 | Sonnet 5.6 |
|---|---|---|---|
| Model | per question: 12,000 tokens of rules and article list (cached at best), 7,000 of articles and history, 1,100 of output with thinking | $2 to $4 | $41 to $84 |
| Voice questions | all 1,500 spoken, 15 s each = 6.25 hours at $0.20 | $1 | $1 |
| Spoken answers | all 1,500 spoken, 300 characters each at $0.04 per 1,000 | $18 | $18 |
| **Total, everything by voice** | | **$21 to $24** | **$60 to $103** |
| **Total, text answers only** | | **$3 to $6** | **$42 to $85** |

- At 500 questions a month: about $7 to $8 with Haiku, $20 to $35 with Sonnet, everything by voice.
- The lower number means the provider still had our article list in its cache; the upper one means it never did.
- **Token counts are estimates** from the help's size (about 23,000 characters of titles and purposes, about 3,700 per article). Phase 2 measures them.
- Not included: Railway (the existing worker does the work) and any ElevenLabs subscription Max already pays. VAT not included.
- **Hard limit:** a monthly budget in Settings, **$50 for the pilot** (Global Admin only). It covers all paid calls: model, recognition and speech. At 80 % the Global Admin gets a bell; at 100 % paid calls stop until the next month, while Help and Show Me keep working. Before everyone gets access the limit is set again from the measured cost, because Sonnet for the whole office could pass $50.
- **Per person:** 40 questions a day, one at a time. The server limits question length, recording length (60 s), answer length and speech length. A spoken answer is made once and replayed from storage.

## 10. Security and privacy

- **Permission first.** Asking needs `assistant.use` and `help.read`; settings and the cost view need `assistant.manage`. The pilot gives `assistant.use` to the Global Admin only. Guides are filtered by their own permissions in the worker and again when Show Me starts; every page and action still checks permissions itself.
- **No write access.** The model has no tools that change or read business data. The player never presses a `commit` target.
- **What leaves the CRM, to Anthropic:** the question or its transcript, the last 4 turns, the page's route pattern (matched on the server; the address and its search text are never sent), help articles and company notes. **To ElevenLabs:** the recording and, for spoken answers, the answer's text. IBANs, IDNO/IDNP, emails and phones are replaced in every text that goes out (`redactIdentifiers`, moved to `platform/`). Page contents, client lists and amounts are never sent.
- **Exception to a written rule, needs Max's yes (question 3).** `.claude/rules/security.md` forbids sending client IDNO, IBAN or contact data to these providers. Text is cleaned, but **names a person types and anything they dictate can't be**. Max approved this for the Telegram bot (2026-12-13), not for the assistant. A notice next to the microphone says so; ADR-105 records the exception.
- **Providers.** ElevenLabs offers "zero retention" to selected enterprise customers only, so recordings and texts may stay in its history. Both providers' terms on training and retention are read and recorded before the pilot (already open in SECURITY.md).
- **Prompt injection.** Questions and company notes are marked as data and ids are checked against the list. What remains possible is misleading advice or the wrong allowed guide, so: Show Me shows the guide's own title and starts only on a click; web addresses, IBANs and phone numbers in answers are removed; nothing in an answer becomes a link except help articles; what comes from a company note is labelled "Company rule".
- **Storage.** Questions, answers, transcripts and audio are visible to their author only, the Global Admin included. Text is deleted after 90 days from the live database but stays in backups for up to 12 months, as all CRM data does; Railway's volume backups may hold audio for up to 1 month. The Global Admin sees counts and cost. An unanswered question reaches them only if the person sends it through the existing suggestion form. Audit rows, events and logs hold ids and lengths, not text.

## 11. Steps (one PR each)

| # | Step | Result | New |
|---|---|---|---|
| 0 | Gate: ECC check, provider terms (before step 2), criteria | This plan confirmed | — |
| 1 | **Guides without AI.** Driver.js trial inside a dialog, registry, `guideId`, guide format, `GuidePlayer`, guide check in CI, "Show me" in Help for 10 scenarios | Useful on its own, no running cost | Driver.js, no migration |
| 2 | **Text assistant.** Module, panel, job, limits, budget, cost view; the 90-question test on Haiku and Sonnet; pilot for the Global Admin | Typed questions, answers, Show Me | migration, 2 permissions |
| 3 | **Voice questions** | Microphone in the panel | migration if needed |
| 4 | **Spoken answers**, off by default | Speaker switch in the panel | `Speaker` adapter; Max adds text to speech to the ElevenLabs key, which allows speech to text only |
| 5 | **More guides:** the remaining scenarios that can be shown, by module | Coverage test with a backlog list that may only shrink | — |
| 6 | Final gate: verification loop, reviews, audit `docs/audits/AI-ASSISTANT.md`, then opening it to everyone | Max's live check | — |

**First 10 guides (default, Max may change them):** confirm a stop, mark an elevator back in service, generate the month's statements, approve a statement, change an amount on a draft, add a client, add an elevator, approve a spare part, import a bank statement, create a task.

Files: `src/modules/assistant/`, `src/modules/help/engine/article.ts` and the articles, `src/ui/patterns/guide-player.tsx`, `src/ui/primitives/*` (`guideId`), `app-frame.tsx`, `src/integrations/{anthropic,elevenlabs}/`, `src/composition/`, `src/worker/main.ts`, `drizzle/`, `messages/`.

Docs per step: ARCHITECTURE (module, ports, jobs), DATABASE, SECURITY, API, UI-COMPONENTS, DEPLOYMENT (env), TESTING, help article and CRM update file, PROGRESS.

## 12. Tests

- **Unit:** guide schema, permission filter, id check, budget, redaction, prompt building. Test first.
- **Integration (real Postgres, fake providers):** ask, answer, limits, budget stop, another person's conversation refused, recording erased, retention.
- **Every PR, no browser:** each guide's target is in the registry, each registry target is used in the code, permissions and texts are complete.
- **Guide check (Playwright, throwaway seeded database):** plays every guide to its last step. The test itself fills forms and presses the `commit` buttons, so the control the guide exists for is checked too. Plus: a role without the rights sees no Show Me; a half-filled form asks before Next leaves the page. Its own CI job, run when help, `@/ui` or a module's screens change: one language on PRs, all three on `main` (amends ADR-073).
- **Answer test (real API, run by hand, costs under $10):** 90 questions, 30 per language: 75 covered by the help in people's own words, 15 not covered, and extra cases that try to mislead the assistant through a question and a company note. Re-run when the model or the rules change.

## 13. Risks

| Risk | Answer |
|---|---|
| Driver.js fights our dialogs' focus or click handling | Tried first in step 1; fallback is our own player on Base UI |
| Screens change and guides break | Static check on every PR, browser check when screens change; names live on components, not on texts |
| An empty list has nothing to point at | The step shows its text and says that nothing is there now |
| Answers sound sure but are wrong | Answers only from the help; "I don't know" is tested; a link to the article under each answer |
| Weak recognition of Romanian and Russian work terms | The transcript is shown and can be corrected before the next question |
| Nobody uses it | Step 1 is useful without AI; the numbers from the pilot decide steps 3 to 5 |

## 14a. Changes while building step 1 (2026-12-25)

- The player lives in `src/modules/help/ui`, not in `@/ui`: it plays help steps and has no other user.
- Forms and tables name their own controls (`<formId>.<field>`, `<formId>.submit`, `table.<tableId>`); only the other buttons carry a `guideId` or `data-guide` by hand.
- Driver.js draws the dimming and places the bubble. The bubble's content, the moving cursor, Esc and the step logic are ours, so a guide can wait for the person and go on from page to page.
- While the person has a field's list open, the guide steps aside: the bubble would cover the list.

## 14. Reviews of this plan (2026-12-25)

The ECC `architect` and `security-reviewer` agents read the first draft against the code. Neither found a critical issue; their 10 high findings (guide format, action permissions, unsaved forms, how guides are tested, record selection, audio and backups, what leaves the CRM, budget) and the medium ones are worked into the sections above.

The architect also suggested confirming only step 1 now and the AI steps later. That stays possible: step 1 has no provider, no migration and no running cost.

## 15. Questions for Max

All answered with the default on 2026-12-25 (the card above).

| # | Question | Default |
|---|---|---|
| 1 | Build the plan as written: show, never press for the person? | Yes |
| 2 | New dependency Driver.js (MIT, free)? | Yes |
| 3 | Send questions and recordings to Anthropic and ElevenLabs, as the bot does, knowing that names and dictated data can't be cleaned out? | Yes |
| 4 | Budget limit for the pilot | $50 a month |
| 5 | Spoken answers | Yes, off by default for each person |

## Sources (read 2026-12-25)

[Claude prices](https://platform.claude.com/docs/en/about-claude/pricing), [Claude data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), [covered models](https://support.claude.com/en/articles/15425996), [ElevenLabs API prices](https://elevenlabs.io/pricing/api), [ElevenLabs models](https://elevenlabs.io/docs/overview/models), [ElevenLabs zero retention](https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode), npm registry for versions, licences and dependencies.
