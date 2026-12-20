import type { Release } from "../engine/news";

/** CRM update 2026.12.20.10 on crm.lift.md: Telegram bot, words of a report with no elevator. */
export const v20261220_10: Release = {
  name: "2026.12.20.10",
  date: "2026-12-20",
  items: [
    {
      id: "telegram-no-elevator-words",
      section: "servicing",
      text: {
        ro: "Botul Telegram: textul scris cât timp era deschisă întrebarea „ce ascensor?” (de exemplu „Trebuie de înlocuit ambele”) ajunge la birou când raportul e salvat fără ascensor. În chatul privat, „ascensorul nu a fost găsit”, întrebarea veche și răspunsurile dvs. tastate se șterg.",
        ru: "Telegram-бот: текст, написанный, пока был открыт вопрос «какой лифт?» (например, «Trebuie de inlocuit ambele»), попадает в офис, когда отчёт сохранён без лифта. В личном чате «лифт не найден», старый вопрос и ваши набранные ответы удаляются.",
        en: 'Telegram bot: text written while "which elevator?" was open (for example "Trebuie de inlocuit ambele") reaches the office when the report is saved with no elevator. In a private chat, "elevator not found", the old question and your typed replies are deleted.',
      },
      help: "servicing-queries",
    },
  ],
};
