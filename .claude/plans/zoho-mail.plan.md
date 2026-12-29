# Company mail from Google Workspace to Zoho Mail

**Status:** confirmed by Max 2026-12-27 ("пусть будет и google и zoho, переходим на zoho немедленно"): company mail switches to Zoho first and the CRM connector follows; Google stays alongside, and the CRM supports both. **State 2026-12-29:** Max opened the account in the EU and moved MX, SPF, DKIM and DMARC to it; still on the trial, nothing is paid. The connector (Z1 to Z3) is built in PR #200 and off until `MAIL_GATEWAY` names `zoho`. Section 12 says where the build differs from this plan.
**Decision:** [ADR-112](../../docs/DECISIONS.md#adr-112) (accepted). **Roadmap:** [Zoho Mail](../../docs/ROADMAP.md#zoho-mail-instead-of-google-workspace-adr-112).

**Asked by Max, 2026-12-27:** Google Workspace costs too much (about USD 65 a month for 10 mailboxes); after comparing Migadu, Purelymail, Fastmail and Namecheap, "okay lets go with zoho".

## 1. In short

- **Buy:** Zoho Mail Lite 10 GB, EU data centre, one licence per mailbox: about USD 150 a year for 10, against about USD 780 today.
- **Connect the CRM over IMAP and SMTP, not over Zoho's web API.** The API allows 30 requests a minute and documents no way to send a message we built ourselves (section 3). IMAP needs one new dependency, `imapflow`.
- **Order (Max):** free trial, switch everyone, copy the old mail, pay; the CRM connector is built after that. Google stays until Max himself cancels it. Until the connector is live, staff use Zoho's website and phone app, and the CRM's Mail page has no Zoho mail.
- **Don't connect Gmail to the CRM in the meantime.** Our notes show no real Gmail mailbox connected so far (Max confirms in Z0). If it stays so, there is nothing in the CRM to convert.

## 2. Facts checked 2026-12-27

"Not confirmed" means that no Zoho page we could read says it. Those points go to the trial (phase Z0).

| Topic | Fact | Source |
|---|---|---|
| Price | Mail Lite 5 GB USD 1, 10 GB USD 1.25, Premium (50 GB) USD 4 per user a month. **Billed yearly only.** Prices depend on the country; tax extra. 15-day trial of Premium, no card. | [pricing](https://www.zoho.com/mail/zohomail-pricing.html) |
| Not in Lite | Retention and eDiscovery, S/MIME. No file storage. | [pricing](https://www.zoho.com/mail/zohomail-pricing.html) |
| Sending | 50 to 500 external messages an **hour** per user, set by Zoho dynamically; 150 external recipients a message on paid plans. No daily figure is given. | [limits](https://www.zoho.com/mail/help/adminconsole/rates-and-limits.html) |
| Size | Attachments up to 30 MB on Lite; incoming messages up to 40 MB. The CRM's own limits are lower (18 MB of files, 25 MB a message). | pricing, limits |
| IMAP | 100 connections per account; 1 GB per 15 minutes. The Free plan has no IMAP. **Lite includes IMAP and POP**: Zoho's [subscription page](https://www.zoho.com/mail/help/adminconsole/subscription.html) says so for the 5 and 10 GB plans. SMTP is not named per plan; Zoho gives its server to all paid users with their own domain. IMAP is switched on per account, and one Lite customer reports not finding the switch ([forum](https://help.zoho.com/portal/en/community/topic/cannot-find-imap-smtp-enable-toggle-in-new-mail-admin-ui-mail-lite-plan), no answer shown). Servers: `imappro.zoho.com:993`, `smtppro.zoho.com:465/587`. | limits, subscription, [IMAP](https://www.zoho.com/mail/help/imap-access.html) |
| SMTP | Sender must be the account's address or alias. Zoho files a copy in Sent by itself. | [SMTP](https://www.zoho.com/mail/help/zoho-smtp.html) |
| Web API | 30 requests a minute; the page doesn't say per what. Listing, search, raw message, move and flags exist. No change feed is documented in the pages read. Sending takes fields (from, to, subject, content): no raw message, own headers or Message-ID documented. Plan availability not confirmed. | limits, [API](https://www.zoho.com/mail/help/api/email-api.html), [send](https://www.zoho.com/mail/help/api/post-send-an-email.html) |
| Sign-in for programs | App-specific passwords for IMAP and SMTP are documented. OAuth for IMAP is not described on the Zoho pages read; two uses by the same third party report that it works ([1](https://mcpemails.com/connect/zoho), [2](https://github.com/Albretsen/MCPEmails/pull/631)). OAuth for SMTP: not confirmed. | IMAP, SMTP pages |
| EU | The data centre is chosen by IP address at sign-up. **Moldova is not in Zoho's list**, and moving later means asking Zoho or starting again. EU server names (`*.zoho.eu`) are not on the Zoho pages read: the account shows its own. | [data centres](https://help.zoho.com/portal/en/kb/accounts/manage-your-zoho-account/articles/data-center-for-zoho-account) |
| Shared mailbox | Zoho's own "shared mailbox" (20 per organization) is a kind of group that members see in their account. IMAP access to it is not confirmed. | [shared mailbox](https://www.zoho.com/mail/help/adminconsole/collaborative-inbox-settings.html), limits |
| Migration | Zoho's console copies mail, contacts and calendars from Google Workspace with a super admin and a service account key. Drive is not included. **A Gmail label becomes a folder, and a message with several labels is copied into each**, so the mailbox grows. The second pass ("Sync") must be enabled by writing to support@zohomail.com. Lite includes the tool. | [migration](https://www.zoho.com/mail/help/adminconsole/gsuite-to-zoho-mail-migration.html), [comparison](https://www.zoho.com/workplace/plan-comparison.html) |
| Running both | Split delivery lets some people be on Zoho and others on Google under one domain. Zoho's subscription page lists Email Routing as a feature of paid plans, without naming Lite. | [coexistence](https://www.zoho.com/mail/help/adminconsole/coexistence-with-gsuite.html) |
| Stability | An EU IMAP outage of about 7 hours on 2026-12-02 is reported by one third party, with replies that left out the folder's UIDVALIDITY. | [report](https://github.com/planetaryescape/mxr/pull/1081) |
| Railway | Outgoing SMTP works only on the Pro plan, which we have (ADR-064). | [Railway docs](https://docs.railway.com/networking/outbound-networking#email-delivery) |

## 3. Search-first: how the CRM talks to Zoho

| Option | Verdict |
|---|---|
| **IMAP + SMTP** | **Chosen.** Raw messages in and out, so the parser, the reply builder, our Message-ID and the "send once" check stay. Not tied to Zoho: the same adapter could serve Migadu, Fastmail or our own server. |
| Zoho web API | Rejected. Ten mailboxes checked each minute, several folders each, pass 30 requests a minute if the cap covers the whole app. Without our own header or Message-ID, a retry after a lost answer could send a client the same email twice. |
| IMAP to read, web API to send | Rejected for the same double-sending reason, plus two protocols to keep. |
| Zoho's webmail only, no CRM Mail | Works from day one and stays the fallback, but drops the shared-inbox queue and client links built in M9. |

**Libraries.** `imapflow` 2.15.2 (MIT, updated 2026-12-23, 8 direct dependencies) for IMAP: a client of our own would be a lot of protocol code to maintain. `nodemailer`, already in the project, sends over SMTP. `postal-mime` keeps parsing. **`imapflow` needs Max's approval.**

## 4. Design

### Port
`MailboxGateway` (`src/modules/mail/ports.ts`) is Gmail-shaped: history ids, labels, Gmail search strings, a consent URL. It becomes provider-neutral, and Gmail's adapter moves behind the new shape with its tests kept. **The provider is set per mailbox** (`gmail` or `zoho`), because Max wants both side by side; `MAIL_GATEWAY` then lists which ones are on. An address is connected to one of them at a time.

**Errors.** Today only an error named `GmailError` counts as the provider's fault; any other is taken for one bad message, which is skipped for good. The new adapter must turn every connection fault into a provider error under a neutral name, or a dropped connection would lose mail. Test: the connection breaks in the middle of a message, and the next run imports it.

### Reading
- A worker job per mailbox each minute, as today, over one short IMAP connection.
- The CRM follows Inbox, Sent, Archive, Trash and the user's own folders. Drafts and Spam are never stored, as now.
- **New mail:** UIDs above the last seen one in each folder. **Read state and deletions:** the flags and UIDs of the last 90 days are compared with what the CRM holds. If the server offers change numbers (CONDSTORE) they shorten this, but nothing depends on them.
- **Gone means gone everywhere.** A message is removed only after all followed folders were read in one run and none has it, and a second run confirms it. Otherwise closing a shared conversation, which moves it to Archive, would delete it with its client links, assignee and linked work.
- A reply without UIDVALIDITY is a failed run, never a reason to import a folder again.

### One message, several folders
IMAP gives a message a new number when it moves, and the migration puts copies of one message into several folders. So:
- Each CRM message keeps a **fixed key** in the mailbox, made from its Message-ID and a hash of From, Date and Subject (the hash alone when there is no Message-ID). A sender who repeats someone else's Message-ID therefore can't hide a real message.
- A new table `mail.message_location` holds where its copies are now (folder, UIDVALIDITY, UID). A move changes only the location.
- Queued changes and attachment openings carry the fixed key, and the worker looks up the location when it runs. Today both end quietly on "not found", which after a move would lose the change.
- Read or unread applies to all copies; archive and trash move all copies.

### Conversations
IMAP has no thread id, and a stored message can't change its conversation. The key is, in this order: the first id in `References`; else the conversation of the message named in `In-Reply-To`, or that id if the CRM doesn't hold it; else the message's own id. The first copy runs oldest first, so parents come before replies. Conversations are never merged later, and subjects are not used: "Factura" would join strangers.

### Sending
- `nodemailer` sends the message we build over SMTP, from the worker, through the existing outbox.
- **Bcc:** Gmail removes the Bcc line for us, and our builder keeps it on purpose. Over SMTP the hidden recipients go only into the delivery instructions, and the message carries **no** Bcc header. A test checks the bytes sent.
- **Lost answer:** if the connection breaks before the message is handed over, the queue tries again. If it breaks after, the worker looks in Sent by our Message-ID and our own header. Not found there means "not confirmed": the writer is told to check, and the CRM **never** sends it again by itself.
- **Some recipients refused:** the message counts as sent and the writer sees which addresses were refused.
- Zoho files the Sent copy itself, so the CRM doesn't add another.

### Signing in
- **OAuth if the trial proves it for both IMAP and SMTP**; otherwise Zoho's documented app-specific password.
- With an app password, the person makes it in Zoho and pastes it once. It is sealed with `CREDENTIALS_MASTER_KEY` before it is stored, like today's token, and never put in a queue message, shown again or logged. The request only stores it; the worker tests it.
- An app password opens the whole mailbox over IMAP and SMTP, and the CRM can't revoke it. Disconnecting deletes our copy and tells the person to delete it in Zoho too. OAuth would avoid this, which is why it is tried first.
- Personal mailboxes stay visible only to their owner **in the CRM**. As with Google, the mail service's administrator may still have ways into a mailbox; the staff notice says so.
- Hosts are fixed in code (EU only), TLS certificates are checked, and `imapflow`'s own logging is off.

### Shared inboxes
`office@` and `service@` are ordinary paid mailboxes, connected once by an administrator, as today. Zoho's own "shared mailbox" is not used unless the trial shows IMAP access to it.

### CRM's own email (documents, sign-in codes, password links)
Phase 5 planned Google's SMTP relay, which ends with Google. **Default: ZeptoMail**, Zoho's service for emails sent by software, EU data centre, from `notify.lift.md`. The [first 10,000 emails are free](https://www.zoho.com/zeptomail/pricing.html), further ones come in packs of 10,000 valid for 6 months (the page we read shows no price). It is an SMTP service, so `SMTP_URL` and `MAIL_FROM` should be all that changes; its attachment limit is checked in Z0. An ordinary Zoho mailbox is not used: its hourly limit moves between 50 and 500, and a block there would also stop sign-in codes. Brevo (EU, free to 300 a day) is the fallback.

### If a Gmail mailbox was connected after all
The switch then also needs: the same mailbox row kept, its sync restarted, queued Gmail jobs finished first, stored messages matched by the fixed key, and Gmail attachments nobody opened yet fetched beforehand. That is a phase of its own, added only if needed.

## 5. Phases

| Phase | What | Done when |
|---|---|---|
| **Z0 Trial and switch** | Section 7: Max opens the 15-day trial in the EU data centre with `lift.md`, mail switches, old mail is copied. A throwaway script, not merged, checks section 6 on a test mailbox. | Mail works for everyone and section 6 has its answers written here **before Zoho is paid**. A failed must-have means going back to Google (section 7) or choosing Premium. |
| **Z1 Neutral port** | Port, errors, fixed key, `message_location` migration, conversation rule; Gmail adapter moved over. | All existing mail tests pass; database review done. |
| **Z2 Adapter** | IMAP and SMTP adapter in `src/integrations`, a fake, contract tests in CI against a real IMAP server in a container. | Move, copy, delete, flag, UIDVALIDITY and broken-connection tests pass. |
| **Z3 Connect and send** | Connect screen, sending, Help articles in three languages, release note. | Bcc and send-once tests pass; security review done. |
| **Z4 Connect** | `MAIL_GATEWAY` includes `zoho`; staff and shared inboxes connect. | ROADMAP criteria. |

The Gmail adapter stays. Z1 to Z3 are one PR each into `main`, test-first, with the project's quality gates. Z1 is the largest: it changes how every stored message is identified.

## 6. What the trial must answer

Must-have:
1. The account is in the EU (`mail.zoho.eu`).
2. IMAP can be switched on and SMTP accepts a message from a test mailbox. (That Lite includes IMAP is settled by Zoho's subscription page, 2026-12-27.)
3. Our Message-ID and `X-Lift-Message-Id` survive sending and can be searched in Sent.
4. A message moved in Zoho's webmail shows up correctly over IMAP.
5. The worker on Railway reaches both servers.

Good to know: whether a real Gmail mailbox is connected in the CRM (Max looks at Mail Accounts and Shared Inboxes; if so, the extra phase of section 4 is added); OAuth for IMAP and for SMTP; how fast Sent fills; CONDSTORE; folder names in Romanian and Russian accounts; whether the server strips Bcc; IMAP on a shared mailbox; whether split delivery is in Lite; ZeptoMail's attachment limit and price.

## 7. Switch and copy

Zoho's own order for coming from Google is: domain, users, MX, then the copy. Switching MX before copying also means that one copy is enough and the "Sync" pass isn't needed.

1. **Count first (Max, Google Admin):** size of each mailbox, list of aliases and groups, who uses Drive, Calendar and Meet, and which outside services sign in "with Google" on an `@lift.md` address. A mailbox over about 8 GB takes Premium (USD 4), because labels grow on copying. Plans can be mixed.
2. **Trial** in the EU; add `lift.md` and verify it with a TXT record; create every mailbox, alias and group. An address missing in Zoho would lose its mail after the switch.
3. **DNS before the switch:** DKIM, the joint SPF record, and the MX record's TTL at 300.
4. **Test** between two Zoho mailboxes and outwards to Gmail.
5. **Switch MX** in the evening or at a weekend, **not on days 1 to 3 of a month** (billing close): by 2026-12-30, or from 2027-01-04. Test mail in from outside at once.
6. **If the console offers it, turn on Dual Delivery to Google**, so Google keeps getting a copy of everything. That is "both" in practice and makes going back safe.
7. **Copy the old mail** with Zoho's tool a day later, leaving out "Important". Old mail stays readable in Google meanwhile.
8. **Pay** before the 15 days end, once section 6 is answered.
9. **Way back:** the MX record before the switch, which pointed to the web hosting (Amplica, `194.33.40.50`), **not to Google** as this plan assumed. Mail received by Zoho meanwhile must be copied back.
10. **If Max ever cancels Google:** Drive files exported, services from step 1 given another sign-in, message counts compared per mailbox. Whatever was not exported should be treated as lost after cancelling. Until then Google is still paid, so the saving hasn't started.

### DNS, by Max in Cloudflare ("DNS only")

The exact values come from Zoho's Admin Console for the account; the ones below are the expected form.

| Record | Value | When |
|---|---|---|
| TXT `lift.md` | Zoho's verification code | trial, step 2 |
| TXT `zoho._domainkey` (name may differ) | key from Zoho | before the switch |
| TXT `lift.md`, SPF | both services in **one** record: `v=spf1 include:_spf.google.com include:<Zoho EU value> ~all`; Google's part stays while Google is in use | before the switch |
| MX `lift.md` | Zoho's three servers (priorities 10, 20, 50) instead of the web hosting's | the switch |
| TXT `_dmarc` | an existing record stays as it is; else `p=none` with reports, then `quarantine` after 2 clean weeks, then `reject` | before the switch |
| `notify.lift.md` | ZeptoMail's records | with the CRM's sender |

Records of the website, `crm`, `staging` and `qr` are not touched. Today's records are listed before any change; this session could not read them.

## 8. Cost

| | A year |
|---|---|
| Google Workspace today | about USD 780 (Max's figure of 65 a month) |
| Zoho Mail Lite 10 GB, 10 mailboxes | USD 150 before tax |
| ZeptoMail | first 10,000 emails free |
| Google alongside | about USD 65 a month until Max cancels or reduces it |

Saves about USD 630 a year only once Google is cancelled. Each mailbox on Premium adds USD 33 a year.

## 9. Risks

| Risk | Answer |
|---|---|
| Account created outside the EU | Checked first in Z0, before the domain is tied to it |
| Lite lacks something the Premium trial had | IMAP is confirmed by Zoho in writing; a mailbox can move to Premium if something else is missing |
| Zoho blocks an account for "unusual sending" (users report it in Zoho's forum) | People's mail only; the CRM's own email goes through ZeptoMail |
| Email sent twice, or lost silently | "Not confirmed" state, send-once test, no automatic second send |
| Hidden recipients shown to others | Header never sent; own test |
| Server fault or a move empties CRM Mail | Deletion only when no folder has the message, twice in a row |
| Mailbox too small after copying | Sizes counted first, Premium for the large ones |
| Zoho down when someone needs a sign-in code | Trusted device for 30 days (ADR-068); Zoho's webmail does not depend on the CRM |
| Old habits | Short guide in Russian and Romanian; Zoho's webmail and phone app for whoever prefers them |
| Law 195/2024 | Zoho becomes a processor instead of Google: the lawyer updates the staff notice and Max accepts Zoho's data processing terms |

## 10. What Max does himself

1. Confirmed this plan, `imapflow` included (2026-12-27).
2. Opens the trial and checks that the address bar shows `mail.zoho.eu`.
3. Collects the counts in section 7, step 1, and creates the mailboxes.
4. Changes DNS, following exact steps he gets at each point.
5. Pays Zoho once section 6 is answered.
6. Decides if and when Google is cancelled.

## 11. Gates

The ECC agents and skills this needs are present in this session. Search-first: sections 2 and 3. The `architect` agent read the current mail code on 2026-12-27; its points on lost mail, moves, message identity, double sending, Bcc, conversations and queued changes are in section 4. Later: `database-reviewer` in Z1, `security-reviewer` in Z2 and Z3, `typescript-reviewer` in all code PRs; verification loop and ECC audit at the end. Docs that move with the code: DATABASE, ARCHITECTURE, SECURITY, DEPLOYMENT, TESTING, Help.

## 12. As built (2026-12-29)

Differences from the design above, each to keep the change small and Gmail's proven code untouched:

- **Gmail's adapter was not rebuilt on a neutral port.** `MailboxGateway` stays as it is. IMAP has its own small port (`ImapGateway`), and what both do for a message (find, change, read, send) meets in `MailClient` inside the module.
- **The fixed key lives in `message.gmail_id`** (64 hex characters) instead of a new column, so every query, link and queued change works for both providers.
- **Folders are compared, not followed by the last UID.** Each run compares the last 90 days with `mail.message_location`. A folder whose size and counters did not change is skipped; every 15 minutes all are read again. CONDSTORE is not used.
- **App-specific password**, not OAuth: documented by Zoho for both IMAP and SMTP, no trial of an undocumented way.
- **One PR** for Z1 to Z3 instead of three.

Still open, on a real Zoho mailbox: the server names `imappro.zoho.eu` and `smtppro.zoho.eu`; that Sent keeps our Message-ID and `X-Lift-Message-Id`; what a refused sign-in answers; IMAP limits with all mailboxes connected; whether a shared mailbox has IMAP; **whether signing in with an alias opens the main mailbox, which would copy the whole of it into the alias's inbox**.
