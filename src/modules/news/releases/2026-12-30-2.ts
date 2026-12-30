import type { Release } from "../engine/news";

/** CRM update 2026.12.30.2 on crm.lift.md: Telegram on the Users pages, folded permissions and history. */
export const v20261230_2: Release = {
  name: "2026.12.30.2",
  date: "2026-12-30",
  items: [
    {
      id: "users-telegram-link",
      section: "administration",
      text: {
        ro: "Lista utilizatorilor și pagina fiecăruia arată dacă are Telegram legat, ce cont și de când.",
        ru: "В списке пользователей и на странице каждого видно, привязан ли Telegram, какой аккаунт и с какого числа.",
        en: "The user list and each user's page show whether Telegram is linked, which account and since when.",
      },
      help: "users",
    },
    {
      id: "users-folded-permissions",
      section: "administration",
      text: {
        ro: "Pe pagina utilizatorului, drepturile și istoricul sunt pliate. Drepturile se deschid pe secțiuni, iar lângă fiecare scrie câte are.",
        ru: "На странице пользователя права и история свёрнуты. Права открываются по разделам, рядом с каждым написано, сколько прав есть.",
        en: "On a user's page the permissions and the history are folded. Permissions open section by section, each saying how many the user has.",
      },
      help: "users",
    },
  ],
};
