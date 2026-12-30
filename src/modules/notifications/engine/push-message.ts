/**
 * One push (ADR-119) as declarative web push JSON: Safari 18.4 and later
 * shows it by itself, other browsers through `public/sw.js`. Pure.
 */
export interface PushMessage {
  title: string;
  body?: string;
  /** Absolute address on our own origin. */
  navigate: string;
  /** The same tag replaces a notification instead of adding a second one. */
  tag: string;
  silent: boolean;
  /** The app icon's number: unread bell notices. */
  badge: number;
}

/** Push services take about 4 kB encrypted; every one takes this much. */
export const MAX_PUSH_BYTES = 3000;
const MAX_TITLE = 120;
const MAX_BODY = 400;

/** Cuts whole characters (never half an emoji) and marks the cut. */
function cut(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

export function pushPayload(message: PushMessage): string {
  const render = (maxBody: number) =>
    JSON.stringify({
      web_push: 8030,
      notification: {
        title: cut(message.title, MAX_TITLE),
        ...(message.body && maxBody > 0 ? { body: cut(message.body, maxBody) } : {}),
        navigate: message.navigate,
        tag: message.tag,
        silent: message.silent,
        app_badge: String(message.badge),
      },
    });
  for (let max = MAX_BODY; max > 0; max = Math.floor(max / 2)) {
    const payload = render(max);
    if (bytes(payload) <= MAX_PUSH_BYTES) return payload;
  }
  return render(0);
}
