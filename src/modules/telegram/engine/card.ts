/**
 * A visit's live card (Max 2026-12-14, ADR-063 amendment): the one message a
 * chat shows for a lift on a day, rewritten after every report, button and
 * office decision. Pure: the service gathers the facts, this draws the text.
 */
/**
 * An item's state as the chat should read it (Max 2026-12-14): sent to the
 * office, recorded in the CRM at once (a technician's own stop or its end),
 * confirmed by the office, or rejected. Nothing reads "done": a fault is not.
 */
export type CardItemStatus = "pending" | "recorded" | "confirmed" | "rejected";

export interface CardItem {
  kind: string;
  /** What was said: the stop's reason, the part and quantity, the report's summary. */
  detail: string | null;
  status: CardItemStatus;
  rejectReason: string | null;
}

export interface CardFacts {
  lift: string;
  /**
   * The lift's open stop now (any chat's), or null: in service. `broken` (red) or
   * not (orange: no power or another problem, Max 2026-12-14).
   */
  stop: { from: string; status: "reported" | "confirmed"; broken?: boolean } | null;
  items: readonly CardItem[];
  photos: number;
  updatedAt: Date;
  closedAt: Date | null;
  /** Why it was closed (CRM revision 2 T2), if a technician said. */
  closeReason?: string | null;
}

/** The bot texts the card uses (telegramBot.card*), already in the reader's language. */
export interface CardTexts {
  stopped(from: string): string;
  stoppedConfirmed(from: string): string;
  stoppedOther(from: string): string;
  stoppedOtherConfirmed(from: string): string;
  inService: string;
  kind(kind: string): string;
  pending: string;
  recorded: string;
  confirmed: string;
  rejected(reason: string): string;
  photos(n: number): string;
  updated(time: string): string;
  closed(time: string, reason?: string | null): string;
}

const ICON: Record<CardItemStatus, string> = {
  pending: "📨",
  recorded: "📌",
  confirmed: "☑️",
  rejected: "❌",
};
/** Telegram's limit is 4096; the oldest items give way first. */
const MAX_TEXT = 4000;
const MAX_DETAIL = 160;

/** "14:05" in Chisinau. */
export function chisinauTime(at: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Chisinau",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

/** "14.12" from an ISO day. */
function shortDay(day: string): string {
  const [, month, date] = day.split("-");
  return `${date}.${month}`;
}

function flat(text: string | null, max: number): string | null {
  const one = (text ?? "").replace(/\s+/g, " ").trim();
  if (!one || one === "-") return null;
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

function itemLine(item: CardItem, t: CardTexts, mark: string): string {
  const detail = flat(item.detail, MAX_DETAIL);
  const state =
    item.status === "rejected"
      ? t.rejected(flat(item.rejectReason, MAX_DETAIL) ?? "")
      : t[item.status];
  return `${mark} ${t.kind(item.kind)}${detail ? `: ${detail}` : ""} — ${ICON[item.status]} ${state}`;
}

/**
 * `numbered`: items read "1.", "2." instead of "•", so buttons can name them
 * (the lift card /problems opens, Max 2026-12-14); a number stays with its
 * item when older ones give way.
 */
function stopLine(stop: NonNullable<CardFacts["stop"]>, t: CardTexts): string {
  const from = shortDay(stop.from);
  const confirmed = stop.status === "confirmed";
  if (stop.broken === false) {
    return `🟠 ${confirmed ? t.stoppedOtherConfirmed(from) : t.stoppedOther(from)}`;
  }
  return `🔴 ${confirmed ? t.stoppedConfirmed(from) : t.stopped(from)}`;
}

export function renderCard(
  facts: CardFacts,
  t: CardTexts,
  opts: { numbered?: boolean } = {},
): string {
  const head = `🛗 ${facts.lift}`;
  const status = facts.stop ? stopLine(facts.stop, t) : `🟢 ${t.inService}`;
  const tail = [
    ...(facts.photos > 0 ? [`📷 ${t.photos(facts.photos)}`] : []),
    facts.closedAt
      ? `✔️ ${t.closed(chisinauTime(facts.closedAt), facts.closeReason)}`
      : t.updated(chisinauTime(facts.updatedAt)),
  ];
  const lines = facts.items.map((item, i) => itemLine(item, t, opts.numbered ? `${i + 1}.` : "•"));
  const fixed = [head, status, ...tail].join("\n").length + 16;
  // Keep the newest items when a long day doesn't fit one message.
  let kept = lines;
  while (kept.length > 0 && fixed + kept.join("\n").length > MAX_TEXT) kept = kept.slice(1);
  const dropped = lines.length - kept.length;
  const body = dropped > 0 ? [`… +${dropped}`, ...kept] : kept;
  return [head, status, "", ...(body.length > 0 ? [...body, ""] : []), ...tail].join("\n");
}
