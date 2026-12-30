import type { Release } from "../engine/news";

/** CRM update 2026.12.30.11 on crm.lift.md: a new default voice (ADR-105), a format for all staff (ADR-123). */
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
    {
      id: "secretary-format-for-all",
      section: "administration",
      text: {
        ro: "În „Secretara vocală” puteți stabili adresarea, formatul și instrucțiuni proprii pentru orice angajat activ, înainte să primească dreptul de a suna. Cine poate suna își schimbă singur formatul în „Profil”. Fiecare limbă poate avea vocea ei, iar secretara vorbește cu modelul nou ElevenLabs v4.",
        ru: "В разделе «Голосовой секретарь» обращение, формат и свои инструкции можно задать любому активному сотруднику ещё до того, как он получит право звонить. Кому можно звонить, тот меняет свой формат сам в «Профиле». Для каждого языка можно выбрать свой голос, а говорит секретарь на новой модели ElevenLabs v4.",
        en: "Under Voice Secretary you can set how to address any active member of staff, their format and their own instructions, before they get the right to call. Whoever may call changes their own format in Profile. Each language can have its own voice, and the secretary now speaks with the new ElevenLabs v4 model.",
      },
    },
  ],
};
