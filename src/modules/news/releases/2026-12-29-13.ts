import type { Release } from "../engine/news";

/** CRM update 2026.12.29.13 on crm.lift.md: active sessions on the user page. */
export const v20261229_13: Release = {
  name: "2026.12.29.13",
  date: "2026-12-29",
  items: [
    {
      id: "user-sessions",
      section: "administration",
      text: {
        ro: "Utilizatori: cardul „Sesiuni active” arată unde este autentificat un angajat (browser, sistem, IP, ora autentificării, ultima activitate, expirarea), iar „Încheie” deconectează un singur dispozitiv. „Deconectează peste tot” pe propria pagină vă lasă autentificat pe dispozitivul curent.",
        ru: "Пользователи: карточка «Активные сеансы» показывает, где сотрудник вошёл в систему (браузер, система, IP, время входа, последняя активность, когда истекает), а «Завершить» выводит из системы одно устройство. «Выйти на всех устройствах» на своей странице оставляет вас в системе на текущем устройстве.",
        en: "Users: the “Active sessions” card shows where a person is signed in (browser, system, IP, sign-in time, last activity, when it ends), and “End” signs out one device. “Sign out everywhere” on your own page keeps you signed in on this device.",
      },
      help: "users",
    },
  ],
};
