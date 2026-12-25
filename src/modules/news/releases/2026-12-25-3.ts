import type { Release } from "../engine/news";

/** CRM update 2026.12.25.3 on crm.lift.md: change an amount on a draft statement, delete drafts. */
export const v20261225_3: Release = {
  name: "2026.12.25.3",
  date: "2026-12-25",
  items: [
    {
      id: "statement-line-amount",
      section: "finance",
      text: {
        ro: "Schimbă Suma Direct În Act: într-o ciornă, creionul de lângă prețul ascensorului schimbă suma doar pentru luna aceasta sau din luna aceasta înainte, în contract. Motivul rămâne în istoricul actului.",
        ru: "Изменить Сумму Прямо В Акте: в черновике карандаш у цены лифта меняет сумму только на этот месяц или с этого месяца и дальше, в договоре. Причина остаётся в истории акта.",
        en: "Change an Amount on the Statement: on a draft, the pencil by an elevator's price changes the amount for this month only, or from this month on in the contract. The reason stays in the statement's history.",
      },
      help: "billing-periods",
    },
    {
      id: "delete-drafts",
      section: "finance",
      text: {
        ro: "Șterge Ciornele: ciornele unei luni se pot șterge toate, doar cele bifate sau una singură. Actele aprobate nu se ating, iar luna rămasă fără acte devine din nou Negenerată.",
        ru: "Удалить Черновики: черновики месяца можно удалить все, только отмеченные или один. Утверждённые акты не затрагиваются, а месяц без актов снова становится «Не Сформирован».",
        en: "Delete Drafts: a month's drafts can be deleted all at once, only the ticked ones, or one at a time. Approved statements are not touched, and a month left without statements is Not Generated again.",
      },
      help: "billing-periods",
    },
  ],
};
