import type { Release } from "../engine/news";

/** CRM update 2026.12.26.4 on crm.lift.md: part prices found on the web. */
export const v20261226_4: Release = {
  name: "2026.12.26.4",
  date: "2026-12-26",
  items: [
    {
      id: "find-prices",
      section: "projects",
      text: {
        ro: "Cereri De Achiziție: „Caută Prețuri” caută o piesă pe internet după cod și arată oferte cu preț și link, codul exact separat de înlocuitori. Oferta potrivită trece în comparație cu un clic. Deocamdată doar pentru Administratorul Global.",
        ru: "Заявки На Закупку: «Найти Цены» ищет деталь в интернете по номеру и показывает предложения с ценой и ссылкой, точный номер отдельно от замен. Подходящее переносится в сравнение одним нажатием. Пока только для Главного Администратора.",
        en: "Purchase Requests: Find Prices looks for a part on the web by its number and shows offers with a price and a link, the exact number apart from replacements. One click carries the right one into the comparison. For now only for the Global Admin.",
      },
      help: "purchase-requests",
    },
  ],
};
