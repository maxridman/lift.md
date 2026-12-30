import { z } from "zod";

import { searchCompanies } from "@/modules/companydir";
import { currentRates } from "@/modules/currency";
import { getHelpArticle, searchHelp } from "@/modules/help";
import { listStaff } from "@/modules/identity";
import { getThread, listInboxMailboxes, listThreads } from "@/modules/mail";
import { listNews } from "@/modules/news";

import { day, listed, minute, text, tool, unknownRecord } from "./kit";

const MAIL_TEXT = 1200;

export const help = tool({
  name: "help",
  description: "How to do something in the CRM: the steps and the window it is done in.",
  input: z.object({
    question: z.string().trim().min(2).max(120).describe("Two or three key words"),
  }),
  async run(ctx, { question }) {
    const locale = ctx.locale;
    const found = await searchHelp(ctx.actor, { query: question, locale });
    const first = found[0] ? await getHelpArticle(ctx.actor, { id: found[0].id, locale }) : null;
    return {
      data: {
        windows: found.slice(0, 5).map((a) => ({ title: a.title, about: a.purpose })),
        best: first && {
          title: first.text.title,
          about: first.text.purpose,
          how_to: first.text.howTo.map((h) => ({ title: h.title, steps: h.steps })),
        },
      },
    };
  },
});

export const exchangeRates = tool({
  name: "exchange_rates",
  description: "Today's exchange rates to the leu: the National Bank's and our bank's.",
  input: z.object({}),
  async run(ctx) {
    const rates = await currentRates(ctx.db, ctx.actor, { now: () => ctx.now });
    return {
      data: {
        today: rates.today,
        national_bank: rates.official.map(({ currency, rate, day: on }) => ({
          currency,
          rate,
          on,
        })),
        our_bank: rates.bank.map(({ currency, buy, sell, day: on }) => ({
          currency,
          buy,
          sell,
          on,
        })),
      },
    };
  },
});

/** The caller's own mailbox only; the shared ones are other people's letters too. */
export const myMail = tool({
  name: "my_mail",
  description:
    "The caller's own mailbox: latest letters, or letters found by a word or sender. Give a thread to read its last letters.",
  input: z.object({
    search: z.string().trim().max(100).optional(),
    thread: z.string().max(20).optional().describe("Record name from an earlier my_mail answer"),
  }),
  async run(ctx, input) {
    const boxes = (await listInboxMailboxes(ctx.db, ctx.actor)).filter(
      (b) => b.kind === "personal",
    );
    if (boxes.length === 0) return { data: { error: "No personal mailbox is connected." } };
    if (input.thread) {
      const known = ctx.refs.find("thread", input.thread);
      if (!known) return unknownRecord("thread");
      const t = await getThread(ctx.db, ctx.actor, { threadId: known.id });
      if (t.mailbox.kind !== "personal") return unknownRecord("thread");
      return {
        data: {
          subject: text(t.subject),
          letters: t.messages
            .filter((m) => !m.trashed)
            .slice(-3)
            .map((m) => ({
              direction: m.direction,
              at: minute(m.sentAt),
              from: text(m.fromName),
              text: text(m.bodyText, MAIL_TEXT),
              attachments: m.attachments.length,
            })),
        },
      };
    }
    const lists = await Promise.all(
      boxes.map((b) =>
        listThreads(ctx.db, ctx.actor, {
          mailboxId: b.id,
          folder: "inbox",
          q: input.search || undefined,
        }),
      ),
    );
    const threads = lists
      .flatMap((l) => l.items)
      .toSorted((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
    return {
      data: {
        unread: boxes.reduce((n, b) => n + b.unread, 0),
        ...listed(
          threads,
          (t) => ({
            thread: ctx.refs.of("thread", t.id, t.subject),
            subject: text(t.subject),
            from: text(t.fromName),
            at: minute(t.lastMessageAt),
            unread: t.unread > 0,
            start: text(t.snippet, 160),
          }),
          { shown: 8, cut: lists.some((l) => l.nextCursor !== null) },
        ),
      },
    };
  },
});

export const news = tool({
  name: "news",
  description: "The company's own news and the latest CRM updates.",
  input: z.object({ kind: z.enum(["company", "crm_updates"]).default("company") }),
  async run(ctx, { kind }) {
    const { entries } = await listNews(
      ctx.db,
      ctx.actor,
      { type: kind === "crm_updates" ? "release" : "all", limit: 20 },
      { now: () => ctx.now },
    );
    const words = (t: { ro?: string; ru?: string; en?: string }) =>
      t[ctx.locale] ?? t.ro ?? t.ru ?? t.en ?? null;
    const shown = entries.filter((e) => (e.type === "release") === (kind === "crm_updates"));
    return {
      data: listed(
        shown,
        (e) =>
          e.type === "release"
            ? {
                version: e.release.name,
                on: e.release.date,
                changes: e.release.items.slice(0, 6).map((i) => text(i.text[ctx.locale], 200)),
              }
            : { title: text(words(e.post.title)), on: day(e.at), text: text(words(e.post.body)) },
        { shown: 5, cut: true },
      ),
    };
  },
});

export const staff = tool({
  name: "staff",
  description: "Active colleagues and their roles in the CRM. No phones, no pay.",
  input: z.object({}),
  async run(ctx) {
    const people = await listStaff(ctx.db, ctx.actor, { permission: "help.read" });
    return {
      data: listed(people, (p) => ({ name: p.name, role: p.roleCode }), { shown: 60 }),
    };
  },
});

export const companyRegister = tool({
  name: "company_register",
  description:
    "The state register of companies of Moldova: whether a firm exists, its address and status. Not our clients.",
  input: z.object({ name: z.string().trim().min(3).max(100) }),
  async run(ctx, { name }) {
    const found = await searchCompanies(ctx.db, ctx.actor, { q: name, limit: 5 });
    return {
      data: listed(
        found,
        (c) => ({
          name: text(c.name),
          legal_form: text(c.legalForm),
          address: text(c.address),
          status: c.status,
          registered: c.registeredOn,
          liquidated: c.liquidatedOn,
        }),
        { cut: found.length >= 5 },
      ),
    };
  },
});
