import type { Release } from "../engine/news";

/** CRM update 2026.12.30.9 on crm.lift.md: calls to the voice secretary (ADR-123). */
export const v20261230_9: Release = {
  name: "2026.12.30.9",
  date: "2026-12-30",
  items: [
    {
      id: "voice-secretary",
      section: "administration",
      text: {
        ro: "În CRM apare o secretară vocală: apăsați receptorul din bara de sus și întrebați cu cuvintele dvs. despre clienți, plăți, ascensoare, proiecte sau sarcini. Vorbește română, rusă și engleză. În perioada de probă o sună doar Administratorul Global, care îi stabilește caracterul, vocea și felul în care vorbește cu fiecare.",
        ru: "В CRM появился голосовой секретарь: нажмите трубку в верхней строке и спросите своими словами о клиентах, оплатах, лифтах, проектах или задачах. Говорит на румынском, русском и английском. Во время пробного периода звонит только Главный Администратор; он же задаёт её характер, голос и формат общения с каждым.",
        en: "The CRM has a voice secretary: press the handset in the top bar and ask in your own words about clients, payments, elevators, projects or tasks. She speaks Romanian, Russian and English. During the pilot only the Global Admin calls her, and sets her character, her voice and how she speaks with each person.",
      },
      help: "secretary",
    },
  ],
};
