import type { Release } from "../engine/news";

/** CRM update 2026.12.30.14 on crm.lift.md: the speaker button works on iPhone (ADR-123). */
export const v20261230_14: Release = {
  name: "2026.12.30.14",
  date: "2026-12-30",
  items: [
    {
      id: "secretary-iphone-sound",
      section: "overview",
      text: {
        ro: "Pe iPhone, butonul „Difuzor” / „La Ureche” din apelul cu secretara ar trebui acum să mute cu adevărat sunetul.",
        ru: "На iPhone кнопка «Громкая Связь» / «К Уху» в звонке секретарю теперь должна действительно переключать звук.",
        en: "On iPhone, the Speaker / To My Ear button in a call to the secretary should now really move the sound.",
      },
    },
  ],
};
