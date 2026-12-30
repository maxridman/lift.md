# Plan: dispatcher link and UPS on the elevator, half-yearly UPS discharge reminder

Asked by Max on 2026-12-30: "add to the elevator's specifications the dispatcher link (yes/no) and its type (GSM or phone cable), UPS (yes/no); the UPS can have a reminder for the servicing staff to discharge it fully every half year, to extend its life". Decision record: [ADR-118](../../docs/DECISIONS.md#adr-118).

## Scope

1. **Facts on the elevator** (`register.elevator`): dispatcher link yes/no/not known, its type GSM/phone cable, UPS yes/no/not known. A card "Dispatcher Link and UPS" on the desktop and phone lift pages. Technicians fill it in on site, so it has its own permission `register.elevator.link_ups` (the same roles as the serial number) and stays out of the big equipment form.
2. **List:** two filters and two hidden-by-default columns on Register > Elevators.
3. **Full UPS discharge:** recorded as a service log entry of the new kind `ups_discharge` (today or a past day), so it is in the lift's history with its author.
4. **Reminder:** due 6 months after the last recorded discharge, or after the day the UPS was marked when none is recorded. Every morning the worker tells the lift's assigned technicians (nobody assigned: the Head of Servicing), one notice per person with all their lifts, in the bell and in Telegram; again every 7 days until it is recorded. Due lifts show a warning on their page, a badge on the phone home and the filter "UPS discharge due".

Out of scope: the Excel import template, recording a discharge from the Telegram bot, changing the interval in settings.

## Defaults chosen (easy to change)

6 months for every UPS; reminder at 09:05 Chisinau, repeated weekly; a UPS without a recorded discharge counts from the day it was marked.

## Acceptance criteria

| # | Criterion | Proof |
|---|---|---|
| 1 | A technician sets link, type and UPS; "no link" clears the type; audited; refused without the permission | `elevator-link-ups.test.ts` |
| 2 | Due date: 6 months after the last discharge, else after the marking; month ends clamp | `src/modules/servicing/ups.test.ts` |
| 3 | A recorded discharge is in the history and moves the due date; a future day or a lift without a UPS is refused | `elevator-link-ups.test.ts` |
| 4 | Reminder reaches assigned technicians, else the Head of Servicing; once, then weekly; stops after recording, without UPS, on a decommissioned lift | same |
| 5 | Lint, types, i18n, SQL boundaries, unit, component, integration, build pass; no open critical or high review finding | CI and the PR |
