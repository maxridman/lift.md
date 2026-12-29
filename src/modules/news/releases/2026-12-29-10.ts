import type { Release } from "../engine/news";

/** CRM update 2026.12.29.10 on crm.lift.md: account emails have a button and a clickable link. */
export const v20261229_10: Release = {
  name: "2026.12.29.10",
  date: "2026-12-29",
  items: [
    {
      id: "account-email-button",
      section: "administration",
      text: {
        ro: "E-mailurile de invitație și de resetare a parolei au acum un buton și un link pe care se poate apăsa.",
        ru: "В письмах с приглашением и для сброса пароля теперь есть кнопка и ссылка, на которую можно нажать.",
        en: "Invitation and password reset emails now have a button and a link you can click.",
      },
      help: "users",
    },
  ],
};
