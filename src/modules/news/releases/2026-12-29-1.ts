import type { Release } from "../engine/news";

/** CRM update 2026.12.29.1 on crm.lift.md: Moldovan phone numbers without +373, sign-in SMS in Latin letters. */
export const v20261229_1: Release = {
  name: "2026.12.29.1",
  date: "2026-12-29",
  items: [
    {
      id: "phone-without-prefix",
      section: "administration",
      text: {
        ro: "Utilizatori și autentificare: un număr din Moldova se poate scrie fără +373, de ex. 069 123 456 sau 69123456. CRM îl salvează ca +373 69 123 456. Numerele străine se scriu în continuare cu prefixul țării, de ex. +40.",
        ru: "Пользователи и вход: молдавский номер можно писать без +373, например 069 123 456 или 69123456. CRM сохранит его как +373 69 123 456. Иностранные номера по-прежнему пишутся с кодом страны, например +40.",
        en: "Users and sign-in: a Moldovan number can be typed without +373, e.g. 069 123 456 or 69123456. The CRM saves it as +373 69 123 456. Foreign numbers still take their country code, e.g. +40.",
      },
      help: "users",
    },
    {
      id: "sms-latin",
      section: "administration",
      text: {
        ro: "SMS cu cod: textul este acum doar cu litere latine, și în rusă (de ex. „Kod vhoda lift.md: 123456”). Așa încape într-un singur SMS și ajunge corect pe orice telefon.",
        ru: "SMS с кодом: текст теперь только латиницей, и на русском тоже (например, «Kod vhoda lift.md: 123456»). Так он помещается в одно SMS и правильно отображается на любом телефоне.",
        en: "Code SMS: the text now uses Latin letters only, Russian included (e.g. “Kod vhoda lift.md: 123456”). That keeps it to one SMS and shows it correctly on any phone.",
      },
      help: "sms",
    },
  ],
};
