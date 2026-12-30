import type { Release } from "../engine/news";

/** CRM update 2026.12.30.13 on crm.lift.md: the secretary talks like a person (ADR-123). */
export const v20261230_13: Release = {
  name: "2026.12.30.13",
  date: "2026-12-30",
  items: [
    {
      id: "secretary-manner",
      section: "overview",
      text: {
        ro: "Secretara vorbește mai firesc: vă spune pe nume doar la salut, rotunjește sumele („cam 18 mii de lei”), nu mai începe fiecare răspuns la fel și mai glumește din când în când. Suma exactă o spune dacă o întrebați. Glumele se opresc în formatul dumneavoastră din Profilul Meu.",
        ru: "Секретарь говорит живее: по имени обращается только в приветствии, суммы округляет («около 18 тысяч леев»), не начинает каждый ответ одинаково и иногда шутит. Точную сумму назовёт, если спросить. Шутки можно выключить в своём формате в Моём Профиле.",
        en: "The secretary talks more naturally: she uses your name only in the greeting, rounds amounts (“about 18 thousand lei”), no longer opens every answer the same way and jokes now and then. Ask for the exact amount and she says it. You can turn the jokes off in your format in My Profile.",
      },
    },
    {
      id: "secretary-iphone-button",
      section: "overview",
      text: {
        ro: "Butonul „Difuzor” / „La Ureche” din apelul cu secretara ar trebui să apară acum și pe iPhone-urile unde lipsea.",
        ru: "Кнопка «Громкая Связь» / «К Уху» в звонке секретарю теперь должна появляться и на тех iPhone, где её не было.",
        en: "The Speaker / To My Ear button in a call to the secretary should now also appear on iPhones where it was missing.",
      },
    },
  ],
};
