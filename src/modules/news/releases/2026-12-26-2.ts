import type { Release } from "../engine/news";

/** CRM update 2026.12.26.2 on crm.lift.md: safety parts need a declaration, earlier prices of a part. */
export const v20261226_2: Release = {
  name: "2026.12.26.2",
  date: "2026-12-26",
  items: [
    {
      id: "purchase-safety-parts",
      section: "projects",
      text: {
        ro: "Cereri De Achiziție: o piesă de siguranță (încuietoare de ușă, limitator de viteză, paracăzătoare, tampon) se poate comanda doar cu declarația UE de conformitate. Cardul nou „Piese De Siguranță” întreabă ce piesă este și păstrează declarația.",
        ru: "Заявки На Закупку: деталь безопасности (замок двери, ограничитель скорости, ловители, буфер) можно заказать только с декларацией соответствия ЕС. Новая карточка «Детали Безопасности» спрашивает, что это за деталь, и хранит декларацию.",
        en: "Purchase Requests: a safety part (door lock, overspeed governor, safety gear, buffer) can be ordered only with its EU declaration of conformity. The new Safety Parts card asks what the part is and keeps the declaration.",
      },
      help: "purchase-requests",
    },
    {
      id: "purchase-previous-prices",
      section: "projects",
      text: {
        ro: "Oferte și Prețuri: „Cumpărat Anterior” arată cât a costat aceeași piesă la ultimele comenzi, după codul ei.",
        ru: "Предложения и Цены: «Покупали Раньше» показывает, сколько стоила та же деталь в последних заказах, по её коду.",
        en: "Quotes and Prices: Bought Before shows what the same part cost in the last orders, by its code.",
      },
      help: "purchase-requests",
    },
  ],
};
