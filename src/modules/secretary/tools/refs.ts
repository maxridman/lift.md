/**
 * Short names for records ("client-3") that stand in for their ids during one
 * call: the model can't invent an id or mistype one, and only a record a tool
 * has returned can be opened. The person's rights are checked again anyway.
 */
export const REF_KINDS = ["client", "elevator", "project", "thread"] as const;
export type RefKind = (typeof REF_KINDS)[number];
export interface Known {
  ref: string;
  kind: RefKind;
  id: string;
  label: string;
}

const MAX_KNOWN = 400;
/** Names repeated to the model with each question. */
const RECENT = 12;

export class Refs {
  private readonly byRef = new Map<string, Known>();
  private readonly byId = new Map<string, Known>();
  private readonly opened: string[] = [];
  private next = 1;

  /** The record's short name, the same one each time. */
  of(kind: RefKind, id: string, label: string): string {
    const known = this.byId.get(id);
    if (known) return known.ref;
    if (this.byRef.size >= MAX_KNOWN) this.forgetOldest();
    const entry = { ref: `${kind}-${this.next++}`, kind, id, label };
    this.byRef.set(entry.ref, entry);
    this.byId.set(id, entry);
    return entry.ref;
  }

  find(kind: RefKind, ref: string): Known | null {
    const known = this.byRef.get(ref.trim().toLowerCase());
    return known?.kind === kind ? known : null;
  }

  /** Marks a record as talked about, so the next question can be about it. */
  touch(ref: string): void {
    const at = this.opened.indexOf(ref);
    if (at >= 0) this.opened.splice(at, 1);
    this.opened.push(ref);
  }

  /** The records talked about last, for the next question. */
  recent(): Known[] {
    return this.opened.slice(-RECENT).flatMap((ref) => this.byRef.get(ref) ?? []);
  }

  private forgetOldest(): void {
    const kept = new Set(this.opened.slice(-RECENT));
    for (const known of this.byRef.values()) {
      if (kept.has(known.ref)) continue;
      this.byRef.delete(known.ref);
      this.byId.delete(known.id);
      return;
    }
  }
}
