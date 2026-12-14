# QR sticker printing on an office Zebra ZD421t

Status: **confirmed and built 2026-12-14** (Max: "Build and add demo to crm simulating real printer"; gateway "Inside the worker (free)" on the decision card). Phases 1 to 5 are built with a demo printer; phase 0 waits for the hardware. Changes against this plan are listed in ADR-072 ("Built 2026-12-14"). Plan branch `claude/project-thread-v7xy7p`. Proposed decision: [ADR-072](../../docs/DECISIONS.md#adr-072).

## Why and for whom

M1 phase 11 prints stickers as A4 sheets (24 labels of 70 x 37 mm, ADR-048) and leaves "sticker material and who prints them" open (ADR-018). On 2026-12-14 Max chose how stickers will be made (thread "Print QR stickers on Zebra ZD421t"):

- **Print in the office, in advance**, not on site. Handheld printers (Brother, Niimbot, Zebra ZQ, 4G models) were compared and dropped: the durable ones can't be driven from the Telegram Mini App, and the ones a page can drive print fading direct-thermal labels.
- **Printer: Zebra ZD421t** (thermal transfer, 203 dpi, with the Wi-Fi or Ethernet module), sold in Chișinău.
- **Labels: Zebra 880253-031D**, white polyester, **70 x 32 mm**, 2,100 per roll, desktop core, sold by Melitax (1,139 MDL). **Ribbon:** resin (for example ARMOR AXR1 110 mm x 300 m). Polyester printed with resin resists oil, heat and rubbing.
- **"Print" straight from the CRM** (Max: "direct web control"). The ZD421t supports Zebra's Cloud Connect (Weblink): the printer opens a WebSocket to our server and we send it ZPL. No office PC or agent is needed.

Users: whoever holds `register.qr.manage` (admin, Head of Servicing) prints stickers for new lifts, a building or every unprinted tag. An admin adds the printer once.

## Gate check before planning (quality-gates.md, "before starting")

1. **ECC:** the agents and skills this work needs are in the session: `ecc:architect`, `ecc:tdd-guide`, `ecc:typescript-reviewer`, `ecc:security-reviewer`, `ecc:database-reviewer`, `ecc:e2e-runner`, and the `ecc:search-first`, `ecc:tdd-workflow` and `ecc:verification-loop` skills. Nothing is missing. Architect review of this plan: see "Review" at the end.
2. **PRD and architecture reviewed:** PRD (QR stickers per elevator, MVP); ARCHITECTURE section 6 (QR), 3.5 (jobs), 3.6 (outbox), 3.7 (adapters); ADR-018, ADR-037 (`qr.lift.md`), ADR-048 (label sheet), ADR-051 and ADR-064 (Railway); SECURITY (secrets sealed in `platform.integration_credential`, rate limits).
3. **Search first** (sources at the end). Zebra Cloud Connect / Weblink is built into Link-OS printers except "Link-OS Basic" (ZD220, ZD230). No Node library implements Weblink; Zebra ships a Java SDK only. Weblink is a plain RFC 6455 WebSocket with subprotocol `v1.weblink.zebra.com`, so we need a WebSocket server: **`ws` 8.23.2** (MIT, no dependencies, the standard Node server). Node 24 has a WebSocket client but no server. Next.js route handlers can't accept an upgrade, so the endpoint is its own small service. ZPL has a built-in QR command (`^BQ`), so no image library is needed.
4. **Acceptance criteria:** below, copied into ROADMAP ("QR sticker printing").

## What exists today

- `register/engine/qr.ts`: token, URL, `LABEL_SHEET` (A4, 3 x 8 of 70 x 37 mm), `labelSheetHtml` (QR SVG from `qrcode`, internal code, address, entrance, service phone).
- `register/service/qr.ts`: `issueQrTags`, `rotateQrTag`, `renderQrLabels` (Gotenberg in the request, marks tags printed, audit `register.qr.print`).
- `POST /api/v1/qr-labels.pdf` (form post with an Origin check): elevator ids, a building, or `unprinted=true`, at most `MAX_LABELS`.
- Buttons on the elevator page and the elevators list (M1 phase 11).
- Secrets for integrations are sealed in `platform.integration_credential` (SMS, mail).

## Design

```mermaid
sequenceDiagram
  participant U as Office user (browser)
  participant A as app
  participant DB as Postgres
  participant G as print-gateway (new service)
  participant P as Zebra ZD421t (office Wi-Fi)
  P->>G: wss://print.lift.md/weblink (Basic auth, subprotocol v1.weblink.zebra.com)
  G->>DB: check printer serial + secret, mark online
  G->>P: open channel v1.raw.zebra.com
  U->>A: Print stickers (lifts, building or unprinted) on printer X
  A->>DB: one transaction: print_job (ZPL) + audit
  G->>DB: poll every 2 s for queued jobs of its connected printers
  G->>P: ZPL over the raw channel (binary frames)
  G->>P: ~HQES status query
  P-->>G: status (ok, paper out, ribbon out, head open)
  G->>DB: job done, failed or unknown; on done, event printing.job.done.v1 marks the tags printed (register)
  A-->>U: job status on the page, bell on failure
```

### Modules

- **`register`** keeps everything about the sticker's content. New pure `engine/zpl.ts`: `labelZpl(label, layout)` builds one label in ZPL (`^XA ^CI28 ^PW560 ^LL256 ... ^BQN,2,7 ... ^XZ`). The QR stays error correction M with the same URL. `LABEL_ROLL` (70 x 32 mm at 203 dpi = 560 x 256 dots) sits next to `LABEL_SHEET`. New service `printQrLabels(db, ctx, printing, input)` takes the same filter as `renderQrLabels`, builds the ZPL and asks `printing` to queue it in the same transaction. Tags are marked printed only when the job is done (event `printing.job.done.v1`, consumed once by a register job with a `processed_event` row, filtered on `source_module = 'register.qr'`). The consumer marks only tags that are still live and match the queued tag ids, so a tag rotated in between is not marked. A partial print (paper out at label 30 of 50) marks nothing; the user resends, and "unprinted only" picks up exactly what is missing.
- **New module `printing`** owns printers and jobs and knows nothing about lifts. Its payload is opaque ZPL plus a `source` reference (`register.qr`, tag ids). Exports `listPrinters`, `queuePrintJob(tx, ctx, ...)`, `getPrintJob`, printer admin services, and the gateway's own `claimNextJob(printerIds)`, `finishJob` and `markPrinterSeen`. `claimNextJob` takes only jobs for printers with a live socket in the calling process (`printer_id = ANY($1)`, `FOR UPDATE SKIP LOCKED`), so the two gateways that briefly overlap during a Railway redeploy never send the same job.
- **New service `print-gateway`**: the same Docker image, start command `tsx src/print-gateway/main.ts` (like the worker), public domain `print.lift.md`, 1 replica, a database pool of 2, no pg-boss. It holds the printers' WebSockets, sends jobs, answers pings and records status. A separate service keeps this public endpoint out of the worker, which has no public ingress today (architect review). It calls `printing` services only, with its own system actor `print-gateway` (permission `printing.gateway`), so the module rules hold.
- **Composition:** a `PrinterLink` port in `printing` (send bytes, query status). The Weblink adapter goes in `src/integrations/zebra-weblink`, with a fake for tests that speaks the same protocol over a loopback socket.

### Data (migration, `printing` schema)

- `printing.printer`: id, name, serial (`device.unique_id`, unique), `secret_hash` (argon2id, as for other secrets), `enabled`, `status` (`offline`, `online`, `error`), `status_detail`, `last_seen_at`, `firmware`, created and updated stamps.
- `printing.print_job`: id, printer_id, `source_module`, `source_ref` (jsonb: tag ids), `payload` (ZPL text; labels hold only the code, address and sticker URL), `label_count`, `status` (`queued`, `sending`, `done`, `failed`, `unknown`, `cancelled`), `sending_since`, `error_code`, `requested_by`, timestamps. Index on `(printer_id, status, created_at)`. Payload is cleared 30 days after `done` by the worker's existing interval sweep (the audit row stays).
- **No automatic resend.** Weblink gives no per-job acknowledgement, only the printer's state. `done` means the bytes were written and the next status query was OK. A job left `sending` when the gateway restarts, or past a 60 s lease, becomes `unknown` and is never resent by itself; the page says "Check the printer; resend if needed". A duplicate sticker does no harm (same token, ADR-018).
- Database review (`database-reviewer`) before merge.

### Permissions (catalogue + SECURITY.md)

- `printing.printers.manage`: add, rename, disable a printer, issue a new secret, Test Print (Global Admin, Admin).
- Sending stickers to a printer needs `register.qr.manage`, as printing the A4 sheet does today; no separate print permission (architect review: it would only duplicate it). Listing printers for the picker needs either permission.
- `printing.gateway`: system actor only.

### Printer connection and security

- **Pairing:** an admin adds the printer (name, serial from its config label) and gets a one-time secret, shown once and stored hashed. On the printer (Zebra Printer Setup app or its web page) the admin sets `weblink.ip.conn1.location = https://print.lift.md/weblink` and adds the HTTP credentials (`weblink.ip.conn1.authentication.add`: serial and secret). The gateway answers the first upgrade with `401` and `WWW-Authenticate: Basic`, the printer retries with its credentials, and the gateway refuses an unknown serial, a wrong secret or a disabled printer. The newest authenticated connection for a serial replaces the old one and closes it (after a Wi-Fi drop the old socket can stay half-open until its ping times out); a leaked secret is handled by New Secret, not by refusing connections. Every refusal is logged without the secret and rate-limited per IP.
- **TLS:** Railway terminates TLS for `print.lift.md` with a public (Let's Encrypt) certificate, possibly ECDSA. The printer must accept that key type and trust the chain (ISRG Root X1 loaded onto the printer), and needs a correct clock. Zebra also offers Zebra-signed server certificates (a CSR emailed to Zebra, 7 to 10 days, 3 years). **This is the main risk and is tested first (phase 0).**
- The gateway accepts only binary frames on the Weblink subprotocol, caps frame size (64 KB in, the printer only sends status), sends only ZPL that the app queued, and never forwards anything from the printer to the app except parsed status fields.
- **Audit:** `printing.printer.create`, `.update`, `.secret_rotated`, `.disable`; `printing.job.queue` (count, printer, source, no addresses); `register.qr.print` as today, with the printer id and `via = printer`.

### Fallbacks (work on day one, without the gateway)

- **"Download for Zebra (ZPL)"**: the same ZPL as a `.zpl` file, sendable from the Zebra Setup Utilities on a PC (or by USB). A roll PDF through the Windows driver was dropped after review: the ZPL file prints the identical label with less machinery.
- The A4 sheet stays as it is for office laser printers.

### Text and fonts

ZPL with `^CI28` (UTF-8) and the printer's scalable font 0. The address line prints Romanian letters (ă, â, î, ș, ț). If phase 0 shows that ș and ț (comma below) don't print, we fall back to ş and ţ (cedilla), which Latin-2 printer fonts carry, or download a font subset once to the printer. Russian addresses are out of scope: the register stores Romanian addresses.

### UI (from `@/ui`, existing patterns)

- Administration, Settings, **Printers**: list (name, status badge, last seen, firmware), Add Printer (drawer, secret shown once with copy and setup steps), Disable, New Secret, Test Print (one sample label). Loading, empty, error and disabled states.
- Elevator page, elevators list (bulk selection), building page: the "Print Stickers" menu gets **"Send to Printer"** (printer picker, default the last used one) next to the existing downloads. After sending, a toast and a small job status line (queued, printing, done, failed with the reason: paper out, ribbon out, head open, offline). A failure also rings the bell for the requester.
- All strings in `ro`, `ru`, `en`.

## Phases

0. **Hardware spike (needs the printer, labels and ribbon).** A throwaway gateway on a Railway preview domain proves: the TLS handshake with the printer (key type and chain), the Basic-auth challenge, the Weblink connection and raw channel, how fast the printer reconnects after a redeploy, one ZPL label at 70 x 32 with a QR, the code and a Romanian address, the status query, and scans from 5 to 25 cm in dim light with an older Android phone and an iPhone. **Go/no-go for phase 3.** If TLS can't be made to work, bring Max the fallback: a small print agent on an office PC or Raspberry Pi that fetches jobs from the CRM over HTTPS and sends ZPL to the printer on port 9100 (ADR-072, alternatives).
1. **Label layout and ZPL (no hardware needed).** `LABEL_ROLL` 70 x 32, `labelZpl` with golden tests (exact ZPL for 3 fixtures: short, long and diacritic addresses; long text wraps to 2 lines and is cut with an ellipsis), and the "Download for Zebra (ZPL)" option. TDD.
2. **`printing` module.** Migration, permissions, services, admin Printers page, audit. Integration tests on real Postgres (RBAC, secret hashing, job lifecycle including the `unknown` lease).
3. **`print-gateway` service.** `ws` server, Weblink handshake and channels, auth, dispatch (2 s poll of local printers' jobs, one job per printer at a time, `sending` lease), `~HQES` status parsing (pure, unit-tested), reconnect, ping and pong, graceful shutdown. Protocol tests against the fake printer over loopback. Dockerfile start command, Railway service, domain `print.lift.md`, DEPLOYMENT.md.
4. **Print from the CRM.** `printQrLabels`, the job-done consumer that marks tags printed, Send to Printer on the elevator page, list and building, job status, bell on failure. e2e with the fake printer.
5. **Hardening and gates.** Security review (auth, secrets, the new public endpoint), TypeScript review, database review, verification loop, docs, ECC audit.

Phases 1 and 2 can start before the printer arrives. Phase 3 waits for phase 0.

## Docs this changes

ARCHITECTURE (containers, module catalogue, section 6), DATABASE (`printing` schema), API (new endpoints and options), SECURITY (permissions, printer auth, new public endpoint), DEPLOYMENT (service `print-gateway`, domain, variables `PRINT_GATEWAY_URL` and `PRINT_PUBLIC_HOST`), FRONTEND-ARCHITECTURE (Printers page), TESTING (fake printer), DECISIONS (ADR-072; ADR-048 amended by it), ROADMAP and PROGRESS.

## Acceptance criteria (also in ROADMAP)

1. `zpl.test.ts`: golden ZPL for three labels (short, long, diacritics) matches exactly; the encoded QR URL equals `qrUrl()`; 100% branch coverage of `engine/zpl.ts`.
2. `printing` integration tests: only `printing.printers.manage` adds or changes printers, only `register.qr.manage` holders queue sticker jobs; the secret is stored hashed and shown once; every change writes its audit row.
3. Gateway protocol tests against the fake printer: wrong secret, unknown serial, disabled printer, text frames and oversized frames are refused; a newer authenticated connection for the same serial replaces the old one; a queued job reaches the fake printer once and is marked `done`; paper out and offline end as `failed` with the reason and a bell; a gateway killed mid-send leaves the job `unknown`, never resent; two gateways running at once never send the same job.
4. Tags are marked printed only after the job is `done`, once, and only while still live (integration test: a tag rotated before `done` stays unprinted); a failed or partial job leaves them unprinted.
5. **On the real ZD421t (Max or the office):** "Send to Printer" for one lift prints a sticker within 10 seconds; 50 stickers for a building print in one job; each printed sticker scans to the right lift page from 5 to 25 cm in dim light on an older Android phone and an iPhone (recorded in PROGRESS with photos).
6. The fallback works without the gateway: the ZPL download prints the same label from the Zebra Setup Utilities.
7. All quality gates pass; no critical or high security findings; axe passes on the Printers page and the print dialogs (light, dark, phone); `ws` is the only new dependency.

## Risks

| Risk | Effect | Mitigation |
|---|---|---|
| The printer won't trust the Let's Encrypt chain, or Railway's TLS settings don't match the printer's | No direct printing | Phase 0 first; load ISRG Root X1 on the printer; Zebra-signed certificate (7 to 10 days); else the agent option |
| Romanian comma-below letters missing in the printer font | Wrong letters in addresses | Cedilla fallback or a font subset downloaded once |
| Printer offline or out of labels | Jobs wait or fail | Status on the Printers page, failure bell, the job can be resent; downloads as fallback |
| Someone learns a printer secret | They could receive our label jobs (sticker URLs) | One connection per serial, New Secret, disable, audit; stickers grant nothing without a staff login (ADR-018) |
| One more Railway service | About 0.1 vCPU and 128 MB in use, a few dollars a month | Max approves the paid service (CLAUDE.md, paid infrastructure) |

## Questions for Max (defaults used until answered)

1. **Label 70 x 32 replaces 70 x 37 for the printer**; the A4 sheet stays 70 x 37. Default: yes.
2. **Service phone on the sticker:** it doesn't fit beside the address at 32 mm. Default: code, address and entrance only; the phone shows on the page a logged-out scan opens (as today).
3. **Who may send to the printer:** holders of `register.qr.manage` (Global Admin, Admin, Head of Servicing), the same people who print the A4 sheet today.
4. **The extra Railway service** (`print-gateway`, a few dollars a month): default yes, needed for direct printing.

## Review

`ecc:architect` reviewed this plan on 2026-12-14; all findings are applied above: no automatic resend and an `unknown` state with a lease (critical); jobs claimed only for this process's printers so overlapping redeploys can't double-send, the newest printer connection wins, marking printed skips rotated tags, and the auth challenge and certificate type join the phase 0 spike (high); a 2 s poll instead of LISTEN/NOTIFY and no unused outbox event (medium); the roll PDF and the separate print permission dropped, partial prints spelled out (low). It confirmed the module split (register queues into `printing` in its own transaction, allowed by ARCHITECTURE 4.1) and the separate service.

## Sources (checked 2026-12-14)

- Zebra Cloud Connect: https://www.zebra.com/us/en/software/printer-software/cloud-connect.html (all Link-OS printers except Link-OS Basic; WebSocket, through firewalls)
- Zebra app note "Creating a Weblink endpoint": https://qac-downloads.zebra.com/content/dam/support-dam/en/documentation/unrestricted/application-notes/appnotes-creating-weblink-endpoint-rev1-english.pdf (handshake, subprotocol, channels, binary frames, ping every 60 s)
- Weblink certificate notes (public or self-signed chain loaded on the printer; Zebra-signed SHA-256 option; SHA-1 refused from Link-OS 7.2; `weblink.ip.conn1.location`; printer clock): https://github.com/Komisio/komisio/issues/525
- Printer and media in Moldova: https://imprimante-etichete.md/en/product/zebra-zd421, https://shop.melitax.md/etichete-termice-zebra-880253-031d-70x32mm-tt-2100-etichete-white-polyester/, https://shop.melitax.md/consumabile/riboane-si-cartuse/riboane-imprimante-de-etichete/
- `ws` on npm: version 8.23.2, MIT, no dependencies (checked with `npm view` 2026-12-14)
