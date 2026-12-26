import type { Release } from "../engine/news";

/** CRM update 2026.12.26.3 on crm.lift.md: exchange rates in the top bar, the calculator. */
export const v20261226_3: Release = {
  name: "2026.12.26.3",
  date: "2026-12-26",
  items: [
    {
      id: "exchange-rates",
      section: "overview",
      text: {
        ro: "Cursul valutar e mereu în bara de sus: FinComBank pentru persoane juridice sau, până îl introduce contabilitatea, cel al Băncii Naționale. Un clic deschide toate cursurile și calculatorul de cumpărare și vânzare a valutei.",
        ru: "Курс валют всегда виден в верхней панели: FinComBank для юрлиц или, пока бухгалтерия его не вписала, курс Национального банка. По нажатию открываются все курсы и калькулятор покупки и продажи валюты.",
        en: "The exchange rate is always in the top bar: FinComBank's for companies or, until accounting has entered it, the National Bank's. A click opens all rates and the calculator for buying and selling currency.",
      },
      help: "currency",
    },
    {
      id: "quote-official-rate",
      section: "projects",
      text: {
        ro: "Oferte și Prețuri: cursul se poate lăsa gol, atunci se ia cel oficial al Băncii Naționale.",
        ru: "Предложения и Цены: курс можно не вписывать, тогда берётся официальный курс Национального банка.",
        en: "Quotes and Prices: the rate can be left empty; the National Bank's official one is then used.",
      },
      help: "purchase-requests",
    },
  ],
};
