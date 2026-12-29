import type { Release } from "../engine/news";

/** CRM update 2026.12.29.7 on crm.lift.md: Zoho mailboxes in Mail (ADR-112). */
export const v20261229_7: Release = {
  name: "2026.12.29.7",
  date: "2026-12-29",
  items: [
    {
      id: "zoho-mail",
      section: "overview",
      text: {
        ro: "E-mail: acum se pot conecta și cutiile poștale Zoho, cu o parolă de aplicație, alături de Gmail. Citirea, răspunsurile, arhiva și coșul funcționează la fel.",
        ru: "Почта: теперь можно подключить и ящики Zoho, по паролю приложения, рядом с Gmail. Чтение, ответы, архив и корзина работают так же.",
        en: "Mail: Zoho mailboxes can now be connected too, with an app password, alongside Gmail. Reading, replying, the archive and the trash work the same.",
      },
      help: "mail",
    },
    {
      id: "zoho-shared-inboxes",
      section: "administration",
      text: {
        ro: "Cutii Poștale Comune: cutiile comune ale companiei din Zoho se conectează în același mod, iar membrii le citesc în E-mail.",
        ru: "Общие Ящики: общие ящики компании в Zoho подключаются так же, а участники читают их в «Почте».",
        en: "Shared Inboxes: the company's shared Zoho mailboxes are connected the same way, and their members read them in Mail.",
      },
      help: "shared-inboxes",
    },
    {
      id: "partly-refused-mail",
      section: "overview",
      text: {
        ro: "E-mail: dacă serverul refuză doar o parte din adresele Zoho, sub mesaj scrie care anume, iar expeditorul primește o notificare.",
        ru: "Почта: если при отправке из Zoho сервер не принял часть адресов, под письмом написано какие, а отправитель получает уведомление.",
        en: "Mail: when the server refuses some of the recipients of a Zoho message, the message says which ones, and its writer gets a notification.",
      },
      help: "mail",
    },
  ],
};
