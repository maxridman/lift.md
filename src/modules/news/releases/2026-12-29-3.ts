import type { Release } from "../engine/news";

/** CRM update 2026.12.29.3 on crm.lift.md: the grid of acts keeps one line per act. */
export const v20261229_3: Release = {
  name: "2026.12.29.3",
  date: "2026-12-29",
  items: [
    {
      id: "act-edits-one-line",
      section: "finance",
      text: {
        ro: "Corectarea Actelor: numărul contractului are acum coloana lui, „Contract”, iar fiecare act ocupă un singur rând.",
        ru: "Правка Актов: у номера договора теперь свой столбец «Договор», а каждый акт занимает одну строку.",
        en: "Edit Statements: the contract number now has its own column, Contract, and each statement takes one line.",
      },
      help: "act-edits",
    },
  ],
};
