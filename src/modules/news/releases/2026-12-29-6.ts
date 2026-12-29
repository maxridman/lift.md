import type { Release } from "../engine/news";

/** CRM update 2026.12.29.6 on crm.lift.md: one act per address, one invoice per client (ADR-115). */
export const v20261229_6: Release = {
  name: "2026.12.29.6",
  date: "2026-12-29",
  items: [
    {
      id: "act-per-address",
      section: "finance",
      text: {
        ro: "Un contract cu ascensoare la mai multe adrese are acum câte un act pentru fiecare adresă. Factura rămâne una singură pentru client. Actele deja aprobate nu se schimbă; ciornele se împart după „Generează din nou”.",
        ru: "У договора с лифтами по нескольким адресам теперь свой акт на каждый адрес. Счёт у клиента остаётся один. Уже утверждённые акты не меняются, а черновики разделятся, когда вы нажмёте «Сформировать заново».",
        en: "A contract with elevators at several addresses now gets a statement for each address. The client still gets one invoice. Approved statements don't change; drafts are split when you press “Generate again”.",
      },
      help: "billing-periods",
    },
    {
      id: "bank-invoice-match",
      section: "finance",
      text: {
        ro: "Plăți bancare: dacă un client plătește exact suma facturii, CRM propune toate actele acelei facturi, nu datoriile mai vechi.",
        ru: "Банк: если клиент заплатил ровно сумму счёта, CRM предлагает закрыть все акты этого счёта, а не более старые долги.",
        en: "Bank: when a client pays exactly an invoice's total, the CRM suggests all statements of that invoice instead of older debts.",
      },
      help: "bank",
    },
  ],
};
