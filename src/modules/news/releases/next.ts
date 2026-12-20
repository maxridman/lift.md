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
    {
      id: "help-main-windows",
      section: "overview",
      text: {
        ro: "Ajutor complet, cu capturi de ecran numerotate, pentru ferestrele folosite cel mai des: Opriri, Piese, Interogări, Facturare, Creanțe, Plăți, Banca, Sarcini, Clienți, Ascensoare, Contracte, Proiecte, Cereri de achiziție și telefonul.",
        ru: "Полная справка со скриншотами с номерами для самых нужных окон: Простои, Запчасти, Заявки, Биллинг, Дебиторка, Платежи, Банк, Задачи, Клиенты, Лифты, Договоры, Проекты, Заявки на закупку и телефон.",
        en: "Full help with numbered screenshots for the most used windows: Stops, Parts, Queries, Billing, Receivables, Payments, Bank, Tasks, Clients, Elevators, Contracts, Projects, Purchase Requests and the phone.",
      },
      help: "billing-periods",
    },
    {
      id: "help-more-windows",
      section: "overview",
      text: {
        ro: "Ajutor cu capturi de ecran numerotate și pentru: Prezentare Generală, Notificări, Profil, Fișiere, Poștă, Hartă, Căutare Companii, Import, Modificări în Registru, Graficul de Întreținere, Graficul de Montaj, Interogări de Montaj, Cereri de Materiale și Sarcinile Mele din proiecte.",
        ru: "Справка со скриншотами с номерами теперь есть и для окон: Обзор, Уведомления, Профиль, Файлы, Почта, Карта, Поиск Компаний, Импорт, Изменения в Реестре, График Обслуживания, График Монтажа, Заявки Монтажа, Заявки на Материалы и Мои Задачи в проектах.",
        en: "Help with numbered screenshots now also covers: Overview, Notifications, Profile, Files, Mail, Map, Company Search, Import, Register Changes, Maintenance Roster, Installation Schedule, Installation Queries, Material Requests and My Tasks in projects.",
      },
      help: "overview",
    },
    {
      id: "phone-help",
      section: "field",
      text: {
        ro: "Pe telefon, meniul cu pictograma dvs. are acum Ajutor și Propune O Îmbunătățire.",
        ru: "В телефоне в меню под вашим значком теперь есть «Справка» и «Предложить Улучшение».",
        en: "On the phone, the menu under your picture now has Help and Suggest an Improvement.",
      },
      help: "phone",
    },
  ],
};
