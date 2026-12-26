# Plan: parts price assistant for purchase requests

**Status:** confirmed by Max 2026-12-26 (card option "The whole plan, step by step"; questions 1 to 3 in section 14 answered yes). Step 1a merged 2026-12-26 (#189); 1b merged 2026-12-26 (#190); National Bank rates built 2026-12-26 with ADR-107; 2 merged 2026-12-26 (#192); 3 merged 2026-12-26 (#193); 5 audited 2026-12-26 ([PARTS-PRICE-ASSISTANT.md](../../docs/audits/PARTS-PRICE-ASSISTANT.md)). Decision record: [ADR-106](../../docs/DECISIONS.md#adr-106).

**Changed while building 1a:** offer and certificate files move to 1b together with their own file owner; `supplier` gets no country, website or currency (the quote carries what is needed); a minimum quantity is the quote's bought quantity, no separate column; duty, fee and VAT follow today's rates until ordering freezes them, only the exchange rate has its own date.

**Changed while building 1b:** an item without an answer stops the order only when its name looks like a safety part; certificates are read with `procurement.read`; files of supplier offers are left out until they are needed; National Bank rates wait for access to bnm.md.

**Changed while building 3:** built without waiting for the test on 30 parts, which Max put off (it concerns the search only); the request is also written in Russian; it is made from fixed phrases, not by a model; answers are read on the search's budget and permission; savings are a page by year, counted on reading. Decision record: [ADR-109](../../docs/DECISIONS.md#adr-109).

**Asked by Max (2026-12-25, in Russian):** a helper for orders that looks for parts online on different marketplaces and compares prices, to save money on spare parts. Mostly China. "Think how to do it correctly."

## 1. Short answer

1. **Compare the delivered cost, not the price on the page.** A board at $100 with $60 of express delivery, duty and VAT can lose to a European one at €140. The CRM counts the full cost in lei for every quote.
2. **Search the web through a search service, not by scraping the marketplaces.** Alibaba.com and 1688 forbid automated collection from their sites; Made-in-China forbids copying without consent. The assistant uses Claude with its web search tool, on demand, for one part at a time, and gives links that a person opens.
3. **A price found online is a lead, a supplier's quote is a price.** The assistant also writes the request for quotation in English and Chinese. The person sends it; the answers land in the same comparison table.
4. **It never buys, pays or writes to a supplier by itself.**

## 2. What exists today (checked in the repo, `01933f6`)

| Need | State |
|---|---|
| Purchase requests | `procurement.purchase_request` with lines (`name`, `code`, `quantity`, `unit`), photos (`purchase_request_file`), one `reference_url`, a Buyer, statuses new to received |
| Where requests come from | By hand, from a project stage, from an approved spare part |
| Suppliers | `procurement.supplier`: name, IDNO, phone, email, note. No country, website or currency |
| **Purchase price** | **Not stored anywhere.** A request has no price or quote. `servicing.spare_part_charge.unit_price_bani` is what the client pays, not what we pay |
| Exchange rates | None |
| Elevator make and model | `register.elevator.manufacturer`, `model` (free text, often empty) |
| Claude | `integrations/anthropic/structurer.ts` over `fetch`, worker only |
| Cost limit for paid calls | Planned in the AI assistant ([ai-assistant plan, PR #188](https://github.com/maxridman/lift.md/pull/188)), section 5 |

So today nobody can say whether a part was bought cheaply. **Storing quotes and prices comes first**, and is useful without any AI.

## 3. Marketplaces (search first, read 2026-12-25)

| Source | Official access for a buyer | Automated collection | Use here |
|---|---|---|---|
| **Made-in-China.com** | No buyer API found | Terms V.3: no copying or "grasping" of site information without written consent | Through web search only: link, title, short quoted text. Many elevator listings are indexed by part number |
| **Alibaba.com** | Open platform exists; its documentation did not load without a browser, so buyer search access is **not verified** | Terms 3.2 (from 17 March 2026): "systematic retrieval" by "robots, spiders, automatic devices or manual processes" to build a collection or database needs written permission | Web search links; quotes through the site's own request for quotation (RFQ), sent by a person |
| **1688.com** | Cross-border API with keyword and image search, for partner sites; the public notes list Japan, Vietnam and Malaysia only. Partners must be approved, data may not go to third parties | Same clause as Alibaba.com | Not connected. Chinese only, needs a buying agent. Revisit if we get an agent |
| **AliExpress** | Two APIs (affiliate, dropshipping) with keyword search and prices; developer profile and app need approval. Both are meant for resale or advertising; **purchases for own use are not addressed** | Not found in the membership agreement; not a permission | Candidate for step 4, only after AliExpress confirms our use in writing |
| **eBay** | Browse API; production is "intended for eBay partners only", approval 10 business days, contracts | — | Web search links |
| **European parts shops** (Raloe Multilifts: about 26,000 references with prices and stock; Lift-parts, Netherlands: price after login) | None found | Each has its own terms | Web search links; ask them for price lists. The comparison China against Europe is the point |
| **Accio Work** (Alibaba's own sourcing agent; sourcing toolkit from July 2026) | Works inside Alibaba with the buyer's account: finds suppliers, sends requests, negotiates | It is their own product | **Try by hand now, no development.** Its price for the toolkit is not published |

**Rejected**
- **Our own scraper, or a paid scraping service (Apify and similar).** The service moves the technical work, not the responsibility: the terms above still forbid it. It also breaks each time a page changes, and Max's own Alibaba account could be blocked.
- **Copying marketplace catalogues into the CRM.** Exactly what the terms name.
- **A person's marketplace login stored in the CRM.**

**What stays uncertain.** Reading search results on demand is much safer than collecting pages, but it isn't an explicit permission from the marketplaces. The limits that keep it modest: only on a person's click, one part at a time, no page downloads by the CRM or by Claude (`web_fetch` is not enabled), no listing photos or descriptions stored, unused results deleted after 30 days. A lawyer has not looked at this.

**A small trial** (web search, three real part numbers): an Otis number restricted to Alibaba, AliExpress and Made-in-China gave ten results, nine on Made-in-China, one on Alibaba, **none on AliExpress**. A KONE number gave no exact match but its neighbours, which is the mistake the matching rules must catch. A Monarch board gave Alibaba, eBay and manuals. One opened listing showed $150 for 1 to 9 pieces and $100 from 10, no delivery cost, and did not say whether the part is original or a copy. This shows that finding works and that prices need confirmation. It does not prove how often a price can be read; step 2 measures that.

## 4. What the buyer sees

On a purchase request, a new card **Quotes and Prices**:

1. **Find Prices** on a line. A drawer shows exactly what will be searched: part name, part number, make, model, notes for the search. The person corrects it and starts.
2. After about a minute, candidates appear in groups: **Exact number**, **Compatible or copy**, **Not sure**. Each has the seller, country, site, price as found ("not confirmed" until a person checks), minimum quantity, condition (new original, new compatible, refurbished, unknown), the quoted text and a link.
3. **Add to Comparison** turns a candidate into a quote; the person checks the price on the site and fills in delivery.
4. **Write a Request** makes a message in English, Chinese or Russian: numbers, quantity, photos to attach, questions about original or copy, warranty, certificate, delivery terms to Chisinau, price for 1, 5 and 10 pieces. Copy it, or send it from CRM Mail. On Alibaba one RFQ reaches several suppliers.
5. **Paste an Answer:** the supplier's text becomes a draft quote the person checks.
6. **Compare:** quotes side by side with the delivered cost in lei per piece, days, condition, warranty, certificate. What we paid for the same number before is a row of its own.
7. **Choose** picks one quote for the request; Mark Ordered then takes the supplier from it. Only quotes that cover every line are ranked. If two sellers together are better, the buyer splits the request in two first. Choosing a dearer quote is fine; the reason is optional.

On receipt the buyer types what was actually paid in total; without it the price is called "last ordered quote", not "last price paid". Cancelled requests don't count.

A small report shows the **estimated saving**: the chosen quote against the reference (last price paid, or the local supplier's quote). With no reference it shows no saving, not a guess.

## 5. Matching: the right part before the cheap part

A wrong board costs more than any saving.

- Rules in code, not in the model: numbers are compared after removing spaces, dashes and letter case. **Exact** means the whole number is in the listing's title or quoted text. A different suffix or version (`GCA26800KX1` and `GCA26800KX10`) is never exact.
- The model may propose compatible numbers, always marked "check with the technician".
- No number and no make and model: the CRM asks for the nameplate first and doesn't start a paid search on a word like "button".
- **Sellers hide brands** ("Ot\*\*" in titles), a sign of copies. Unknown origin shows as "Original or copy: unknown". Branded copies can also be held at customs.
- **Safety parts** (door locks, safety gear, overspeed governors, buffers, hydraulic rupture valves, electronic safety circuits, unintended movement protection) fall under the lifts regulation, Government Decision 8/2016, which follows EU Directive 2014/33. The names are free text, so a person sets the safety kind on the request line (the CRM suggests it from the name; "not a safety part" is an answer too). Mark Ordered refuses a safety line without the CE declaration of conformity attached, **also when no quote was used**. The list of kinds is confirmed by the Head of Servicing against the decision's text.

## 6. Delivered cost

```
customs value = goods + delivery to the border + insurance
duty          = customs value × duty rate
procedure fee = by the customs fee table
VAT           = (customs value + duty + fee) × 20 %
delivered     = customs value + duty + fee + delivery inside Moldova + broker + bank fee  (+ VAT, shown apart)
```

- **Two kinds of quote.** The formula above is for imports. A quote from a Moldovan supplier has no customs step: price plus delivery, with a mark whether VAT is already inside.
- **VAT is shown apart**, because whether we get it back depends on what the part is used for: residential servicing is VAT-free. The accountant decides which figure ranks quotes (question 4). Default: ranked with VAT.
- **The 150 EUR rule no longer helps.** Since 1 November 2026 parcels up to 150 EUR carry 20 % VAT too. The customs notice describes individuals; goods "of a commercial character" are taxed in full whatever their value, so a company purchase counts all charges from the first euro.
- **Duty rate and procedure fee are not confirmed.** Lift parts are tariff heading 8431 31, electronics and cables may have others. No official page with today's Moldovan rate was readable. They are dated settings that the accountant or broker fills in, by tariff code, and each quote line carries its code and country of origin. Until then the comparison says "duty not set" and does not assume 0.
- **Unknown is never zero.** A quote without delivery cost shows "from … lei" and can't be marked cheapest.
- Delivery is spread over the lines by value. If the seller sells from 10 pieces and we need 1, quotes rank by the **total we pay to get what we need**, with the cost per bought piece beside it. The line gets an ordered quantity, and goods are received against it; today the CRM refuses to receive more than was requested.
- **Exchange rates:** the National Bank of Moldova's daily official rate, typed by hand in step 1a and fetched by the worker from step 1b, once its address and format are checked (bnm.md is closed to this session). The exchange, duty, fee and VAT rates used are all frozen on the quote.
- All in whole minor units (`bigint`), rounding only through `platform/money`. The formula is a pure function in `procurement/engine`.

## 7. Architecture

```mermaid
flowchart LR
  B[Buyer: Find Prices] -->|server action| R[(sourcing_search + outbox)]
  R --> W[Worker job procurement.search]
  W --> C[Claude with web search]
  C -->|results with links and quoted text| W
  W --> K[Checks in code: link, number, price]
  K --> D[(candidates)]
  D -->|person adds| Q[(quotes)]
  M[Supplier's answer, typed or pasted] --> Q
  Q --> E[Engine: delivered cost, ranking]
  N[National Bank rates] --> E
```

- **Inside the `procurement` module**, no new module: quotes belong to purchase requests. Ports `PartSearch`, `QuoteReader`, `ExchangeRates`, wired in `src/composition/`, each with a fake.
- **Tables** (schema `procurement`): `quote` (request, supplier or seller name, domestic or import, source, link, currency, VAT inside or not, delivery terms, five separate costs that may each be unknown: to the border, insurance, inside Moldova, broker, bank; days, valid until, frozen rates, chosen), `quote_line` (request line, unit price, minimum and bought quantity, tariff code, origin, condition, match), `quote_file` (certificate, offer PDF), `sourcing_search`, `sourcing_candidate`, `exchange_rate`, `import_cost_rate` (dated). `supplier` gets country, website, currency; `purchase_request_line` gets the safety kind and the ordered quantity; `purchase_request` gets the amount paid.
- **Quote files have their own file owner** that needs `procurement.quote.read`. Today every procurement file opens with `procurement.read`, which would show prices in an offer PDF.
- Ordering freezes the chosen quote; corrections are a new quote. Every change writes an audit row.
- **Two model calls per search:** first with the search tool, then one without tools that fills the JSON schema. Whether one call can do both is checked in step 2.
- **Code checks the model:** a link that isn't among the search results is dropped; a price whose digits aren't in the quoted text shows as "price on request"; currency must be written, never assumed.
- **No double payment:** a search has states and a claim, one live search per number; the budget is reserved before each call; the first call's result is saved before the second; at most one retry. The existing Claude adapter needs an extension: it has no tools and drops token usage.
- **Clean-up:** procurement tables allow no deletes today. Only `sourcing_candidate` gets that grant, with a daily worker job for the 30 days.
- **Same number searched within 7 days:** the earlier result is shown first, with its date, so nobody pays twice.
- **Budget:** the paid-call ledger of the AI assistant is reused, with its own limit line. So step 2 waits for PR #188; steps 1a and 1b do not.
- **No new npm dependency, no new paid subscription.** New calls: Anthropic's web search tool on the existing key, and the National Bank.
- Later the assistant can offer a guide "Find prices for a part". It gets no access to quotes.

## 8. Security and privacy

- **What leaves the CRM:** part name, number, quantity, make, model and the search note, all shown to the person first. Never the client, address, elevator code, request note, target price or what we paid before. The part number is a separate checked field and is never altered. The free search note refuses elevator codes, emails, phones and names of clients in the register. The bot's `redactIdentifiers` can't be used as it is: it replaces long digit runs, which would destroy part numbers and price lists; the shared cleaning moves to `platform/` with its own tests. A pasted supplier answer goes to Anthropic too, with emails, phones and bank details removed first. A person's name in it can remain.
- Photos are **not** sent in this plan. Reading a nameplate from a photo would help, but photos can show people and addresses; it needs Max's separate yes.
- **Web pages are untrusted.** A listing can contain text written for the model. The model has no tool except search and changes nothing; answers are plain text; only `https` links are shown, with the real site name, opened in a new tab without a referrer. The CRM itself never opens them.
- **Bank details from a supplier's answer are not copied into the CRM**, because changed bank details are the usual fraud in such purchases.
- **Permissions:** `procurement.quote.read` (procurement, admin, management, accounting), because purchase prices should not be visible to everyone with `procurement.read`, such as the installation head; `procurement.manage` together with it edits and chooses; `procurement.sourcing.use` starts paid searches (procurement, admin); `procurement.sourcing.settings` for rates, safety parts and limits (admin, accounting). Global Admin has all.

## 9. Cost

Claude's price page, 2026-12-25: web search $10 per 1,000 searches; Sonnet 5.6 $2 in and $10 out per million tokens.

| Per part | Assumption | Cost |
|---|---|---|
| Searches | up to 5 | $0.05 |
| Reading results | 30,000 to 90,000 tokens | $0.06 to $0.18 |
| Answers, both calls | about 5,000 tokens | $0.05 |
| **Together** | | **about $0.16 to $0.28** |

- 100 parts a month: **about $16 to $28**. Token counts are estimates; step 2 measures them. VAT not included.
- Limits: **$30 a month**, 20 searches per person a day, 5 web searches per part.
- Haiku 5.5 is tried in the same test; the search fee stays.

## 10. Steps (one PR each)

| # | Step | Result | Needs |
|---|---|---|---|
| 0 | **By hand, now:** the buyer looks for 3 recently bought parts in Accio Work and Made-in-China | A first idea of the possible saving, before any development | Max or the buyer, no code |
| 1a | **Quotes and delivered cost, no AI.** Tables, engine, comparison, typed rates, amount paid, permissions | Quotes compared fairly; purchase prices stored | migration, 2 permissions (`quote.read`, `sourcing.settings`) |
| 1b | **Safety parts, previous prices, National Bank rates** | Certificate gate in Mark Ordered | migration; bnm.md opened |
| 2 | **Find Prices.** Search job, checks, candidates, budget; test on 30 parts | Candidates with links | after PR #188; migration, 1 permission (`sourcing.use`) |
| 3 | **Write a Request and Paste an Answer**, savings report | Real quotes from several suppliers | — |
| 4 | Only if step 2 shows a gap: AliExpress API | Structured prices | AliExpress's written yes, Max's yes |
| 5 | Final gate: verification loop, reviews, audit | Max's live check | — |

**After step 2 there is a stop:** if the test misses the numbers below, step 3 still goes on (it doesn't depend on search), and the search button is not opened to staff.

Docs per step: DATABASE, API, SECURITY, ARCHITECTURE, DEPLOYMENT, TESTING, DECISIONS, ROADMAP, PROGRESS, the help article for the request page in three languages and a CRM update file.

## 11. Acceptance criteria

- [ ] 1. The delivered cost of 10 worked examples, checked by the accountant, matches to the ban. *(golden test)*
- [ ] 2. A quote with an unknown cost is never marked cheapest. *(property test)*
- [ ] 3. Without `procurement.quote.read` no price reaches the page, the API or a quote file's download. *(integration, permission tests)*
- [ ] 4. A safety part can't be ordered without a certificate file, with or without a quote. *(integration)*
- [ ] 5. On 30 real part numbers: at least 20 have one or more correct exact matches; **no wrong part is marked Exact**; every shown price is on its page when a person opens it, or marked as changed. *(real test, results in the audit)*
- [ ] 6. Invented links, prices without quoted text and a listing with instructions for the model are caught. *(unit tests with fixtures)*
- [ ] 7. The search text never holds the client, address or elevator code. *(unit test on the port's input)*
- [ ] 8. The budget stops searches; quotes keep working. *(integration)*
- [ ] 9. Every change of quotes, rates and the choice is audited. *(integration)*
- [ ] 10. Standard gate green, reviews recorded. *(CI, audit)*

## 12. Risks

| Risk | Answer |
|---|---|
| Cheap copy fails in a working elevator | Condition always visible, technician check for compatible parts, certificate for safety parts |
| Prices on pages are bait or old | "Not confirmed" until a person checks; the request for quotation gives the real price |
| Web search finds little for old Soviet or rare parts | Honest "nothing found"; the request text still helps |
| Marketplaces change their terms | Search sits behind a port; blocked sites are a setting |
| Seller doesn't deliver | Advice next to the choice: Alibaba Trade Assurance or Made-in-China's secured trading, a sample first, no transfer to a changed account |
| Nobody fills in quotes | Step 1a is measured on the first 20 requests before step 2 is opened |

## 13. Review of this plan (2026-12-25)

The ECC `architect` agent read the draft against the code: no critical finding, six high, three medium, one low, all worked into the sections above. The main ones: offer files would have shown prices, the safety check could be bypassed by ordering without a quote, partial quotes would have looked cheapest, and more pieces than requested could not be received. The `security-reviewer` runs on the code of each step.

## 14. Questions for Max

| # | Question | Default |
|---|---|---|
| 1 | Build the plan as written, steps 1 to 3? | Yes |
| 2 | May part names and numbers go to Anthropic's web search, with a $30 monthly limit? | Yes |
| 3 | Safety parts can't be ordered without a CE declaration? | Yes |
| 4 | For the accountant: is VAT on imported parts deducted, and which duty rate and procedure fee did the last imports pay? | Rank with VAT, duty "not set" |
| 5 | Who delivers from China today (own agent, DHL, a forwarder), and how many parts a month? | Delivery typed in per quote |

## Sources (read 2026-12-25)

[Alibaba.com terms](https://cdn.contract.alibaba.com/terms/b_platform_service_agreement/20260629111612931/20260629111612931.html?lng=en), [1688 terms](https://terms.alicdn.com/legal-agreement/terms/common_platform_service/20240913201059451/20240913201059451_1_0_24980.html), [1688 developer agreement](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_b2b/suit_bu1_b2b202002111645_28701.html), [1688 cross-border API notes (third party)](https://hackmd.io/@tucq88/ByAttgyJa), [Made-in-China terms](https://www.made-in-china.com/help/terms/), [AliExpress API access (vendor's guide)](https://rowbarn.com/guides/aliexpress-api-alternative/), [AliExpress affiliate agreement](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_aliexpress/suit_bu1_aliexpress202003132026_84536.html), [AliExpress Business](https://terms.alicdn.com/legal-agreement/terms/c_end_product_protocol/20240204100040824/20240204100040824.html), [eBay Buy API requirements](https://www.developer.ebay.com/api-docs/buy/buy-requirements.html), [Accio sourcing toolkit](https://agenticcommercedaily.com/alibaba-accio-sourcing-toolkit/), [Raloe Multilifts](https://www.raloe.com/en/multilifts-by-raloe-the-multi-brand-spare-parts-store-with-26-000-references-and-24-hour-delivery/), [Claude web search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool), [Claude prices](https://platform.claude.com/docs/en/about-claude/pricing), [Moldovan customs on parcels from 1 November 2026](https://customs.gov.md/ro/articles/noi-reguli-de-taxare-incepand-cu-1-noiembrie-2026-4160-ro), [import charges, trade.gov.md](https://trade.gov.md/ro/articles/titlul-ro), [lifts regulation, Decision 8/2016](https://particip.gov.md/ro/document/stages/proiectul-hotararii-de-guvern-pentru-modificarea-hotararii-guvernului-nr-82016-cu-privire-la-aprob/16680).
