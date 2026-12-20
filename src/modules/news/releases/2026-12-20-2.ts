import type { Release } from "../engine/news";

/** CRM update 2026.12.20.2 on crm.lift.md: Help for the main windows and on the phone (PR #166). */
export const v20261220_2: Release = {
  name: "2026.12.20.2",
  date: "2026-12-20",
  items: [
    {
      id: "help-main-windows",
      section: "overview",
      text: {
        ro: "Ajutor complet, cu capturi de ecran numerotate, pentru ferestrele folosite cel mai des: Opriri, Piese, Interogări, Facturare, Creanțe, Plăți, Banca, Sarcini, Clienți, Ascensoare, Contracte, Proiecte, Cereri de achiziție și telefonul.",
        ru: "Полная справка со скриншотами с номерами для самых нужных окон: Простои, Запчасти, Заявки, Биллинг, Дебиторка, Платежи, Банк, Задачи, Клиенты, Лифты, Договоры, Проекты, Заявки на закупку и телефон.",
        en: "Full help with numbered screenshots for the most used windows: Stops, Parts, Queries, Billing, Receivables, Payments, Bank, Tasks, Clients, Elevators, Contracts, Projects, Purchase Requests and the phone.",
      },
      help: "billing-periods",
    },
    {
      id: "phone-help",
      section: "field",
      text: {
        ro: "Pe telefon, meniul cu pictograma dvs. are acum Ajutor și Propune O Îmbunătățire.",
        ru: "В телефоне в меню под вашим значком теперь есть «Справка» и «Предложить Улучшение».",
        en: "On the phone, the menu under your picture now has Help and Suggest an Improvement.",
      },
      help: "phone",
    },
  ],
};
