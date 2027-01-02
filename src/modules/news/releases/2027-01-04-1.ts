import type { Release } from "../engine/news";

/** CRM update 2027.01.04.1 on crm.lift.md: an approved act over several addresses can be split (ADR-115). */
export const v20270104_1: Release = {
  name: "2027.01.04.1",
  date: "2027-01-04",
  items: [
    {
      id: "split-approved-act",
      section: "finance",
      text: {
        ro: "Un act deja aprobat pentru mai multe adrese poate fi împărțit: deschide actul și apasă „Împarte pe adrese”. Suma și factura clientului nu se schimbă.",
        ru: "Уже утверждённый акт сразу на несколько адресов теперь можно разделить: откройте акт и нажмите «Разделить по адресам». Сумма и счёт клиента не меняются.",
        en: "An approved statement that covers several addresses can now be split: open it and click “Split by address”. The amount and the client's invoice don't change.",
      },
      help: "billing-periods",
    },
  ],
};
