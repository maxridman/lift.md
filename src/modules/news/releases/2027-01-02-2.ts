import type { Release } from "../engine/news";

/** CRM update 2027.01.02.2 on crm.lift.md: sign-in codes by SMS for everyone with a phone (ADR-069). */
export const v20270102_2: Release = {
  name: "2027.01.02.2",
  date: "2027-01-02",
  items: [
    {
      id: "sign-in-code-by-sms",
      section: "overview",
      text: {
        ro: "Dacă telefonul dvs. este în CRM, codul de conectare poate veni și prin SMS: apăsați „Nu a venit codul pe e-mail? Trimite prin SMS” pe pagina de conectare. Nu mai trebuie pornit în profil.",
        ru: "Если ваш телефон записан в CRM, код входа можно получить и по SMS: нажмите «Нет кода на почте? Отправить по SMS» на странице входа. Включать это в профиле больше не нужно.",
        en: "If your phone is in the CRM, the sign-in code can also come by SMS: press “No email code? Send it by SMS” on the sign-in page. You no longer need to turn it on in your profile.",
      },
    },
  ],
};
