/**
 * A short question to the bot about using it (Max 2026-12-14: he wrote
 * "Как ее исправить ?" and "?" in the private chat and the bot said
 * nothing). Pure: RO, RU and EN, diacritics folded. A report ("lift
 * stopped, how do we fix the door?") is longer or names a lift, so it stays
 * a report.
 */
const MAX_HELP_LENGTH = 80;

const ALONE = new Set(["?", "??", "???", "help", "помощь", "помоги", "ajutor", "ajutati", "ajuta"]);

const HOW = /(^|[^\p{L}])(как|cum|how)([^\p{L}]|$)/u;
/** Word starts only ("fac" must not match "facut", "use" not "usa"). */
const DO =
  /(^|[^\p{L}])(исправ|поправ|измен|удал|убра|отмен|пользова|сделать|corect|modific|sterg|anulez|folosesc|fix|change|remove|delete|undo|use)/u;
const MEANS = /(что (значит|означает)|ce (inseamna|e asta)|what (does|is) .* mean)/u;
const LIFT_CODE = /\bl-?\d{3,}/u;

function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
}

export function isHelpQuestion(text: string | null | undefined): boolean {
  const words = fold(text ?? "");
  if (!words || words.length > MAX_HELP_LENGTH || LIFT_CODE.test(words)) return false;
  if (ALONE.has(words.replace(/[!.]+$/u, ""))) return true;
  if (MEANS.test(words)) return true;
  return HOW.test(words) && DO.test(words);
}
