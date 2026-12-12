import { type ExpenseCategory, listExpenseCategories } from "@/modules/bank";
import { describeClients } from "@/modules/register";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";

/** Client labels for the queue (register.read; names only). */
export async function clientLabels(actor: ActorContext, ids: readonly (string | null)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0 || !can(actor, "register.read")) return new Map<string, string>();
  const rows = await describeClients(getDb(), actor, { ids: wanted });
  return new Map(rows.map((c) => [c.id, c.name]));
}

export function categoryName(c: ExpenseCategory, locale: string): string {
  return locale === "ru" ? c.nameRu : locale === "en" ? c.nameEn : c.nameRo;
}

export async function categoryLabels(actor: ActorContext, locale: string) {
  const all = await listExpenseCategories(getDb(), actor);
  return { all, names: new Map(all.map((c) => [c.id, categoryName(c, locale)])) };
}
