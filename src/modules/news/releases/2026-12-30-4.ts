import type { Release } from "../engine/news";

/** CRM update 2026.12.30.4 on crm.lift.md: profile photos (ADR-120). */
export const v20261230_4: Release = {
  name: "2026.12.30.4",
  date: "2026-12-30",
  items: [
    {
      id: "profile-photo",
      section: "overview",
      text: {
        ro: "În „Profil” vă puteți pune fotografia. Ea apare în meniul din dreapta sus și în lista utilizatorilor. Administratorul Global poate pune fotografia oricărui angajat, pe pagina lui.",
        ru: "В «Профиле» можно поставить своё фото. Оно видно в меню вверху справа и в списке пользователей. Главный Администратор может задать фото любому сотруднику на его странице.",
        en: "You can set your photo in your Profile. It shows in the menu at the top right and in the list of staff. The Global Admin can set any staff member's photo on their page.",
      },
      help: "profile",
    },
  ],
};
