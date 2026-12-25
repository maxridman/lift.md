import type { Release } from "../engine/news";

/** CRM update 2026.12.20.9 on crm.lift.md: Telegram bot, reports with no elevator. */
export const v20261220_9: Release = {
  name: "2026.12.20.9",
  date: "2026-12-20",
  items: [
    {
      id: "telegram-no-elevator-follow-up",
      section: "servicing",
      text: {
        ro: "Botul Telegram: după „doar piesă” sau „fără lift”, următoarea poză, video sau text primește din nou întrebarea „ce ascensor?”, în loc să fie salvat fără ascensor. Pentru un raport fără ascensor, botul răspunde ce a trimis la birou: piesa cu cantitatea sau descrierea.",
        ru: "Telegram-бот: после «просто запчасть» или «без лифта» следующее фото, видео или текст снова получает вопрос «какой лифт?», а не сохраняется без лифта. На отчёт без лифта бот отвечает, что отправлено в офис: запчасть с количеством или описание.",
        en: 'Telegram bot: after "just a part" or "no elevator", the next photo, video or text is asked "which elevator?" again instead of being saved with no elevator. For a report with no elevator, the bot replies with what it sent to the office: the part with its quantity, or the description.',
      },
      help: "servicing-queries",
    },
  ],
};
