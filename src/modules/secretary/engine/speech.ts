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

function clean(text: string): string {
  return text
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
      if (at < 0) return "";
      const ready = held.slice(0, at + 1);
      held = held.slice(at + 1);
      return give(ready);
    },
    end() {
      const rest = held;
      held = "";
      return give(rest);
    },
  };
}
