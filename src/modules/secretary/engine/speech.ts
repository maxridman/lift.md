import { redactIdentifiers } from "@/platform/redact";

/**
 * Text from the model on its way to the voice (ADR-123). Pure. Marks that make
 * sense only on a screen are dropped, and so are the short record names the
 * tools use ("client-3"). It works on whole words, so a mark or a record name
 * split between two chunks is still caught.
 */
const MARKS = /[*_#`|~<>[\]{}\\]+/g;
const LINK = /https?:\/\/\S+/gi;
/** Kept in step with `RefKind` (tools/refs.ts). */
const REF = /\(?\b(?:client|elevator|project|thread)-\d+\b\)?/gi;

/** Sums and dates, which the search for phone and account numbers must not touch. */
const FIGURE =
  /\d[\d\s.,]*(?=\s*(?:de\s+)?(?:lei|leu|mdl|le[ij]|ле[йяею]|леев|euro?|евро)(?!\p{L}))|\b\d{4}-\d{2}-\d{2}\b/giu;
const CUT_OUT = /\[(?:iban|email|phone|id|number)\]/g;

/** Account numbers, phones and emails are never said, wherever they came from. */
function withoutIdentifiers(text: string): string {
  let out = "";
  let from = 0;
  for (const figure of text.matchAll(FIGURE)) {
    out += redactIdentifiers(text.slice(from, figure.index)) + figure[0];
    from = figure.index + figure[0].length;
  }
  return (out + redactIdentifiers(text.slice(from))).replace(CUT_OUT, "");
}
/** Words at the end that may be the start of a longer number; they wait for the next word. */
const UNFINISHED = /(?:(?:\S*[\d@+]\S*|[A-Z]{1,4})\s+)+$/;

function clean(text: string): string {
  return withoutIdentifiers(text)
    .replace(LINK, "")
    .replace(REF, "")
    .replace(/^\s*[-•–]\s+/gm, "")
    .replace(MARKS, "")
    .replace(/\s*\n+\s*/g, " ")
    .replace(/[ \t]{2,}/g, " ");
}

export interface SpeechCleaner {
  /** The part ready to be said, maybe empty. */
  push(chunk: string): string;
  /** What is left at the end. */
  end(): string;
}

/** Cleans a stream; after `max` characters it says no more. */
export function speechCleaner(max: number): SpeechCleaner {
  let held = "";
  let said = 0;
  let spaced = true;
  const give = (raw: string) => {
    const whole = clean(raw);
    const text = (spaced ? whole.trimStart() : whole).slice(0, Math.max(0, max - said));
    said += text.length;
    if (text) spaced = text.endsWith(" ");
    return text;
  };
  return {
    push(chunk) {
      held += chunk;
      const at = Math.max(held.lastIndexOf(" "), held.lastIndexOf("\n"));
      const ready = held.slice(0, at + 1).replace(UNFINISHED, "");
      if (!ready) return "";
      held = held.slice(ready.length);
      return give(ready);
    },
    end() {
      const rest = held;
      held = "";
      return give(rest);
    },
  };
}
