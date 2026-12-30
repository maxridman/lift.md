import type { Release } from "../engine/news";

/** CRM update 2026.12.30.15 on crm.lift.md: the secretary finds payers and streets (ADR-123). */
export const v20261230_15: Release = {
  name: "2026.12.30.15",
  date: "2026-12-30",
  items: [
    {
      id: "secretary-finds-payers",
      section: "overview",
      text: {
        ro: "Secretara caută acum și printre plătitorii din extrasul bancar, nu doar printre clienți, și spune dacă plata este legată de un client.",
        ru: "Секретарь теперь ищет и среди плательщиков в банковской выписке, а не только среди клиентов, и говорит, привязана ли оплата к клиенту.",
        en: "The secretary now also looks among the payers in the bank statement, not only among clients, and says whether the payment is linked to a client.",
      },
    },
    {
      id: "secretary-finds-streets",
      section: "overview",
      text: {
        ro: "Găsește adresa și când spuneți „bulevardul” sau „strada”. Dacă numărul lipsește, spune ce alte numere sunt pe acea stradă.",
        ru: "Она находит адрес, даже если сказать «бульвар» или «улица». Если такого номера нет, она называет другие номера на этой улице.",
        en: "She finds an address also when you say “boulevard” or “street”. If that number isn't there, she names the others on the same street.",
      },
    },
    {
      id: "secretary-about",
      section: "overview",
      text: {
        ro: "Sumele rotunjite sunt spuse în întregime în limba apelului.",
        ru: "Округлённые суммы она называет целиком на языке звонка, без английского «about».",
        en: "Rounded amounts are said fully in the language of the call.",
      },
    },
  ],
};
