import type { Release } from "../engine/news";

/** CRM update 2026.12.30.11 on crm.lift.md: a new default voice for spoken answers (ADR-105, ADR-123). */
export const v20261230_11: Release = {
  name: "2026.12.30.11",
  date: "2026-12-30",
  items: [
    {
      id: "new-default-voice",
      section: "administration",
      text: {
        ro: "Răspunsurile citite cu voce tare au acum o voce nouă, de femeie. O folosește și secretara, dacă în Administrare nu este aleasă altă voce.",
        ru: "У ответов, которые CRM читает вслух, теперь новый женский голос. Им же говорит секретарь, если в разделе «Администрирование» не выбран другой.",
        en: "Answers read aloud now have a new voice, a woman's. The secretary uses it too, unless another voice is set in Administration.",
      },
    },
  ],
};
