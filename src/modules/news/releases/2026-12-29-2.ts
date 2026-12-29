import type { Release } from "../engine/news";

/** CRM update 2026.12.29.2 on crm.lift.md: edits of acts with approval (ADR-114). */
export const v20261229_2: Release = {
  name: "2026.12.29.2",
  date: "2026-12-29",
  items: [
    {
      id: "act-edits",
      section: "finance",
      text: {
        ro: "Corectarea Actelor: contabilitatea corectează toate ciornele lunii într-un singur tabel: numărul contractului, tipul clădirii, suma, prețul fiecărui ascensor, zilele de oprire și ascensoarele. Corectările se trimit spre aprobare Șefului Deservirii, iar actul se schimbă doar după aprobare.",
        ru: "Правка Актов: бухгалтерия исправляет все черновики месяца в одной таблице: номер договора, тип здания, сумму, цену за каждый лифт, дни простоя и лифты. Правки уходят на согласование Руководителю Обслуживания, и акт меняется только после согласования.",
        en: "Edit Statements: accounting corrects all the month's drafts in one table: contract number, building type, amount, the price of each elevator, stopped days and elevators. The edits go to the Head Of Servicing, and a statement changes only once approved.",
      },
      help: "act-edits",
    },
    {
      id: "act-approvals",
      section: "servicing",
      text: {
        ro: "Corectări De Acte: Șeful Deservirii vede ce era, ce va fi și cum se schimbă suma, și aprobă deodată mai multe acte sau returnează cu un motiv.",
        ru: "Правки Актов: Руководитель Обслуживания видит, что было, что станет и как изменится сумма, и согласует сразу много актов или возвращает с причиной.",
        en: "Statement Edits: the Head Of Servicing sees what was there, what it becomes and how the amount changes, and approves many statements at once or returns them with a reason.",
      },
      help: "act-approvals",
    },
    {
      id: "billed-contracts",
      section: "finance",
      text: {
        ro: "Contracte: dacă un contract are deja acte, numărul, prețurile, ascensoarele și tipul clădirii lui se schimbă doar prin Corectarea Actelor, cu aprobare.",
        ru: "Договоры: если по договору уже есть акты, его номер, цены, лифты и тип здания меняются только через Правку Актов, с согласованием.",
        en: "Contracts: once a contract has statements, its number, prices, elevators and building type change only under Edit Statements, with approval.",
      },
      help: "contracts",
    },
    {
      id: "reject-confirmed-stop",
      section: "servicing",
      text: {
        ro: "Opriri: o oprire deja confirmată poate fi din nou respinsă; înainte apărea o eroare.",
        ru: "Простои: уже подтверждённый простой снова можно отклонить; раньше появлялась ошибка.",
        en: "Stops: a stop that was already confirmed can be rejected again; before, this gave an error.",
      },
      help: "stops",
    },
  ],
};
