import type { Release } from "../engine/news";

/** CRM update 2026.12.25.7 on crm.lift.md: the AI assistant, in its pilot. */
export const v20261225_7: Release = {
  name: "2026.12.25.7",
  date: "2026-12-25",
  items: [
    {
      id: "ai-assistant",
      section: "administration",
      text: {
        ro: "Asistentul AI: întrebați în scris sau cu voce cum se face ceva în CRM. Răspunde din „Ajutor”, poate citi răspunsul cu voce și arată pașii pe ecranul real. În perioada de probă îl folosește doar Administratorul Global.",
        ru: "ИИ-помощник: спросите текстом или голосом, как что-то сделать в CRM. Он отвечает по «Справке», может озвучить ответ и показывает шаги на настоящем экране. Во время пробного периода им пользуется только Главный Администратор.",
        en: "AI Assistant: ask in writing or aloud how to do something in the CRM. It answers from the Help, can read the answer aloud and shows the steps on the real screen. During the pilot only the Global Admin uses it.",
      },
      help: "assistant",
    },
  ],
};
