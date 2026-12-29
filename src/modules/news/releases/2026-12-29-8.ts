import type { Release } from "../engine/news";

/** CRM update 2026.12.29.8 on crm.lift.md: a personal mailbox is called by its address in Mail. */
export const v20261229_8: Release = {
  name: "2026.12.29.8",
  date: "2026-12-29",
  items: [
    {
      id: "mailbox-address",
      section: "overview",
      text: {
        ro: "E-mail: în lista de cutii poștale, cutia dvs. apare acum cu adresa ei, nu cu „Cutia Mea Poștală”.",
        ru: "Почта: в списке ящиков ваш ящик теперь подписан своим адресом, а не «Мой Ящик».",
        en: "Mail: in the mailbox list, your mailbox now shows its address instead of “My Mailbox”.",
      },
      help: "mail",
    },
  ],
};
