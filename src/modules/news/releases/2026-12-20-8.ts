import type { Release } from "../engine/news";

/** CRM update 2026.12.20.8 on crm.lift.md: Telegram bot fixes from Max's private-chat test. */
export const v20261220_8: Release = {
  name: "2026.12.20.8",
  date: "2026-12-20",
  items: [
    {
      id: "telegram-private-chat-fixes",
      section: "servicing",
      text: {
        ro: "Botul Telegram: când vin mai multe mesaje deodată (de exemplu redirecționate), rămâne o singură întrebare; un răspuns nu mai amestecă româna cu rusa, iar mesajele redirecționate primesc răspuns în limba dvs.; „doar piesă” sau „fără lift” salvează raportul fără ascensor, iar o piesă fără ascensor confirmată în Cereri Mentenanță devine cerere de achiziție. În chatul privat, mesajele unei vizite închise se șterg ca în grup.",
        ru: "Telegram-бот: когда приходит сразу несколько сообщений (например, пересланных), остаётся один вопрос; ответ больше не смешивает румынский с русским, а на пересланные сообщения бот отвечает на вашем языке; «просто запчасть» или «без лифта» сохраняет отчёт без лифта, а запчасть без лифта, подтверждённая в «Запросах обслуживания», становится заявкой на закупку. В личном чате сообщения закрытого визита удаляются, как в группе.",
        en: 'Telegram bot: when several messages arrive at once (forwarded ones, say), one question is left; a reply no longer mixes Romanian and Russian, and forwarded messages are answered in your language; "just a part" or "no elevator" saves the report without an elevator, and a spare part with no elevator confirmed in Maintenance Queries becomes a purchase request. In a private chat, a closed visit\'s messages are deleted as in the group.',
      },
      help: "servicing-queries",
    },
  ],
};
