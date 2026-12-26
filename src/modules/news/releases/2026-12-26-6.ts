import type { Release } from "../engine/news";

/** CRM update 2026.12.26.6 on crm.lift.md: FinComBank's rate is read by itself. */
export const v20261226_6: Release = {
  name: "2026.12.26.6",
  date: "2026-12-26",
  items: [
    {
      id: "bank-rate-by-itself",
      section: "overview",
      text: {
        ro: "Cursuri Valutare: CRM ia singur cursul FinComBank, sucursala nr. 3, în fiecare oră de lucru. Dacă trebuie alt curs, îl puteți introduce manual ca până acum.",
        ru: "Курсы Валют: CRM сама берёт курс FinComBank, филиал № 3, каждый рабочий час. Если нужен другой курс, его можно вписать вручную, как раньше.",
        en: "Exchange Rates: the CRM reads the rate of FinComBank, branch no. 3, by itself every working hour. If you need another rate, you can enter it by hand as before.",
      },
      help: "currency",
    },
  ],
};
