import type { Release } from "../engine/news";

/** CRM update 2026.12.29.4 on crm.lift.md: a draft act is deleted from the grid, with approval. */
export const v20261229_4: Release = {
  name: "2026.12.29.4",
  date: "2026-12-29",
  items: [
    {
      id: "act-edits-delete",
      section: "finance",
      text: {
        ro: "Corectarea Actelor: un act de prisos se poate șterge, unul sau mai multe deodată, cu un motiv. Se șterge după aprobarea Șefului Deservirii.",
        ru: "Правка Актов: ненужный акт можно удалить, один или сразу несколько, с причиной. Он удалится после согласования Руководителем Обслуживания.",
        en: "Edit Statements: a statement you don't need can be deleted, one or several at once, with a reason. It goes once the Head Of Servicing approves.",
      },
      help: "act-edits",
    },
  ],
};
