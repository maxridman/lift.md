/**
 * @mentions in a group message (Max 2026-12-14: "@ivan ..." gives Ivan a CRM
 * task). Pure: reads Telegram's message entities, which count offsets in
 * UTF-16 code units, the same units as JavaScript string indices.
 */
export interface MentionEntity {
  type: string;
  offset: number;
  length: number;
  user?: { id: number; is_bot: boolean };
}

export interface Mentions {
  /** `@username` mentions, lower case, without the "@", in order, once each. */
  usernames: string[];
  /** Text mentions of people without a username: their Telegram user ids, once each. */
  userIds: number[];
  /** The words without the mentions, spaces folded. */
  rest: string;
}

/** Telegram bot usernames always end in "bot": a mention of a bot is never a person. */
export function isBotUsername(username: string): boolean {
  return /bot$/i.test(username);
}

const USERNAME = /^@([A-Za-z0-9_]{5,32})$/;

export function mentionsIn(text: string, entities: readonly MentionEntity[] | undefined): Mentions {
  const usernames: string[] = [];
  const userIds: number[] = [];
  const cuts: { from: number; to: number }[] = [];
  const sorted = [...(entities ?? [])].sort((a, b) => a.offset - b.offset);
  for (const entity of sorted) {
    const from = entity.offset;
    const to = entity.offset + entity.length;
    if (from < 0 || entity.length <= 0 || to > text.length) continue;
    if (entity.type === "mention") {
      const match = USERNAME.exec(text.slice(from, to));
      if (!match) continue;
      const name = match[1]!.toLowerCase();
      if (!isBotUsername(name) && !usernames.includes(name)) usernames.push(name);
      cuts.push({ from, to });
    } else if (entity.type === "text_mention" && entity.user) {
      if (!entity.user.is_bot && !userIds.includes(entity.user.id)) userIds.push(entity.user.id);
      cuts.push({ from, to });
    }
  }
  let rest = "";
  let at = 0;
  for (const cut of cuts) {
    if (cut.from < at) continue;
    rest += `${text.slice(at, cut.from)} `;
    at = cut.to;
  }
  rest += text.slice(at);
  return {
    usernames,
    userIds,
    rest: rest
      .replace(/\s+/g, " ")
      .replace(/^[\s,.:;!-]+/, "")
      .trim(),
  };
}
