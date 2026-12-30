import type { Release } from "../engine/news";

/** CRM update 2026.12.30.12 on crm.lift.md: calls to the secretary sound at the ear (ADR-123). */
export const v20261230_12: Release = {
  name: "2026.12.30.12",
  date: "2026-12-30",
  items: [
    {
      id: "secretary-earpiece",
      section: "overview",
      text: {
        ro: "Pe telefon, vocea secretarei se aude în casca de la ureche, ca la un apel obișnuit. Butonul „Difuzor” o trece pe difuzor și înapoi. Dacă apelul începe totuși pe difuzor, apăsați „La Ureche”.",
        ru: "На телефоне голос секретаря звучит в ушном динамике, как при обычном звонке. Кнопка «Громкая Связь» переключает на громкий динамик и обратно. Если звонок всё же начался громко, нажмите «К Уху».",
        en: "On a phone the secretary's voice comes from the earpiece, like an ordinary call. The Speaker button switches to the loudspeaker and back. If a call still starts aloud, press To My Ear.",
      },
    },
  ],
};
