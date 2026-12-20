import type { Release } from "../engine/news";

/**
 * The version in testing on crm.lift.md. Every PR that changes what users
 * see adds its lines here in ro, ru and en (ADR-100). The release PR into
 * production renames the file to the release date and starts a new one.
 */
export const next: Release = {
  name: "next",
  date: "2026-12-20",
  items: [
    {
      id: "news",
      section: "overview",
      text: {
        ro: "Noutăți: fiecare versiune nouă a CRM și noutățile companiei, pe Prezentare Generală, pe pagina de start și pe telefon. Conducerea publică direct, ceilalți propun o noutate spre aprobare.",
        ru: "Новости: каждая новая версия CRM и новости компании, в Обзоре, на главной странице и на телефоне. Руководство публикует сразу, остальные предлагают новость на утверждение.",
        en: "News: every new CRM version and company news, on the Overview, the Home page and the phone. Management publishes directly; everyone else proposes news for approval.",
      },
      help: "news",
    },
    {
      id: "help-tab",
      section: "overview",
      text: {
        ro: "Fila Ajutor în fiecare fereastră: pentru ce este fereastra, cine o vede, ce este pe ecran, pas cu pas, cu capturi de ecran numerotate. Toate articolele sunt și în Ajutor din meniu, cu căutare.",
        ru: "Вкладка «Справка» в каждом окне: для чего окно, кто его видит, что на экране и как работать по шагам, со скриншотами с номерами. Все статьи есть и в разделе «Справка» меню, с поиском.",
        en: "A Help tab in every window: what the window is for, who sees it, what is on the screen and how to work in it step by step, with numbered screenshots. Every article is also under Help in the menu, with search.",
      },
      help: "elevator-board",
    },
    {
      id: "suggestions",
      section: "overview",
      text: {
        ro: "Propuneri: oricine poate propune o funcție nouă sau o schimbare a unei ferestre, din fila Ajutor a ferestrei. Colegii susțin cererile cu +1, iar Administratorul Global le planifică în actualizări.",
        ru: "Предложения: любой может предложить новую функцию или изменение окна прямо из его вкладки «Справка». Коллеги поддерживают запросы кнопкой +1, а главный администратор планирует их в обновления.",
        en: "Suggestions: anyone can suggest a new feature or a change to a window, right from its Help tab. Colleagues support requests with +1, and the Global Admin plans them into updates.",
      },
      help: "suggestions",
    },
  ],
};
