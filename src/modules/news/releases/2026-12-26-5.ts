import type { Release } from "../engine/news";

/** CRM update 2026.12.26.5 on crm.lift.md: requests to suppliers, their answers and savings. */
export const v20261226_5: Release = {
  name: "2026.12.26.5",
  date: "2026-12-26",
  items: [
    {
      id: "supplier-requests",
      section: "projects",
      text: {
        ro: "Cereri De Achiziție: „Scrie O Cerere” pregătește mesajul pentru furnizori în engleză, chineză sau rusă, iar „Lipește Un Răspuns” face din răspunsul lor o ofertă de verificat. Al doilea e deocamdată doar pentru Administratorul Global.",
        ru: "Заявки На Закупку: «Написать Запрос» готовит письмо поставщикам на английском, китайском или русском, а «Вставить Ответ» делает из их ответа предложение, которое остаётся проверить. Второе пока только для Главного Администратора.",
        en: "Purchase Requests: Write a Request prepares the message to suppliers in English, Chinese or Russian, and Paste an Answer turns their answer into a quote to check. The second is for now only for the Global Admin.",
      },
      help: "purchase-requests",
    },
    {
      id: "savings",
      section: "projects",
      text: {
        ro: "Pagină nouă, Economii: cât au costat ofertele alese față de cumpărarea anterioară sau de prețul din Moldova, pe ani.",
        ru: "Новая страница «Экономия»: сколько стоили выбранные предложения против прошлой покупки или молдавской цены, по годам.",
        en: "A new page, Savings: what the chosen quotes cost against the previous purchase or a Moldovan price, by year.",
      },
      help: "savings",
    },
  ],
};
