# Plan: voice secretary in the CRM

Status: built, in review; approved by Max 2026-12-30 ("Ок начни реализовывать пока без sip от оператора, будем через приложение тестировать звонки"). Decision: [ADR-123](../../docs/DECISIONS.md#adr-123). The text Max approved is a Russian document, "Голосовой секретарь lift.md: план"; this file is the build plan.

**Ask.** Staff press Call in the CRM and ask any question by voice ("has client X paid?"). The secretary answers like a colleague: says hello, calls the person by name, can be interrupted, speaks Romanian, Russian and English.

## Scope

1. **Call from the CRM** on a computer, a phone and in the Telegram Mini App. One call per person, 10 minutes at most.
2. **Answers from the whole CRM, read only**, with the caller's own rights checked again before every question. Payroll is left out; the caller's own mail is in (Max: "Зарплаты нет, только почта").
3. **One voice and one character for everyone**, set by the Global Admin: name, voice, speed, steadiness, tone, length, jokes, extra instructions, quick or thorough model.
4. **A format per person**, set by the Global Admin: language, how to address them in each language ("Как обращаться", so a patronymic fits), tone, length, jokes.
5. **Money:** its own budget line, $50 a month, held before the call and before each model request.
6. **A list of questions it could not answer**, so the missing part can be added.

**Not in this PR:** phone lines (a SIP trunk comes later), outgoing calls, changes to data, web search, payroll.

## Design

- **Module `secretary`** (nobody imports it). It reads other modules through their public functions with the caller's own `UserActor`, so `authorize` in each of them decides. No SQL from the model.
- **Start of a call.** The app writes a `requested` call and an event. The worker makes sure the ElevenLabs engine for that language matches the settings, gets a one-time token and writes it to the row. The browser asks for its call until the token is there; the token is erased when it is read. No request waits for a provider (ADR-008 holds).
- **During a call.** A separate process, `src/voice/main.ts` (same image), takes ElevenLabs' WebSocket connection. It checks the signature and that the conversation belongs to a call we started. For each thing said it loads the caller's rights, asks Claude with the read tools and streams the answer back. New speech stops the answer in progress.
- **Tools.** Each returns named fields only (no IDNO, IBAN, phones or emails), a count, and whether the list is complete. Sums are added up in code. A final pass replaces identifiers left in free text.
- **Finding by ear.** Client names and addresses are compared by sound: Cyrillic to Latin, letters that sound alike, small mistakes. Two close matches make it ask again.
- **Kept:** who called, when, how long, which records were opened, and unanswered questions; 90 days. No recordings and no transcript.

## Dependency

`@elevenlabs/client` 1.45.0 (MIT) in the browser, loaded when a call starts: microphone, echo and sound over WebRTC. Search first: a WebRTC client of our own would mean writing the provider's protocol; LiveKit's client alone misses it. The server side uses `ws`, which we have, and Node's own ML-DSA check: the provider's server package is 37 MB for four small messages.

## Checks

| Criterion | How |
|---|---|
| Rights: nothing about a section the caller can't open | integration test: every tool, a caller without rights |
| No payroll, no identifiers | unit test over the tools; redaction test |
| Rights withdrawn during a call stop the next answer | integration test |
| Only ElevenLabs can connect, only for our calls | signature tests with a real ML-DSA key; gateway test |
| One call per person, 10 minutes, budget stops new calls | integration tests |
| New speech stops the old answer | gateway test |
| 150 questions, 95 % right, no invented number; first words within 3 s in 9 of 10; client found or asked again 95 % | on real models and demo data, after Max's go-ahead for the cost |
| Microphone in iPhone, Android, Telegram | Max's live check |
