import type { Release } from "../engine/news";

/** CRM update 2026.12.25.2 on crm.lift.md: a user's work email can be changed. */
export const v20261225_2: Release = {
  name: "2026.12.25.2",
  date: "2026-12-25",
  items: [
    {
      id: "users-change-email",
      section: "administration",
      text: {
        ro: "Utilizatori: administratorul poate schimba e-mailul de serviciu al unui angajat cu butonul „Editează”. Cu noul e-mail angajatul intră în CRM și tot acolo primește codurile; cel invitat primește un link nou pentru parolă.",
        ru: "Пользователи: администратор может изменить рабочую почту сотрудника кнопкой «Изменить». С новой почтой сотрудник входит в CRM, туда же приходят коды; приглашённому уходит новая ссылка для пароля.",
        en: "Users: an administrator can change a staff member's work email with the “Edit” button. They sign in with the new email and get their codes there; an invited user gets a new password link.",
      },
      help: "users",
    },
  ],
};
