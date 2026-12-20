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
      id: "files-one-window",
      section: "overview",
      text: {
        ro: "Fișiere într-o singură fereastră: „Fișierele Mele” și „Fișiere Comune” sunt acum două file sub un singur punct de meniu, „Fișiere”.",
        ru: "Файлы в одном окне: «Мои Файлы» и «Общие Файлы» теперь две вкладки под одним пунктом меню «Файлы».",
        en: "Files in one window: My Files and Shared Files are now two tabs under one menu item, Files.",
      },
      help: "files",
    },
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
      id: "help-every-window",
      section: "overview",
      text: {
        ro: "Acum fiecare fereastră a CRM are articolul ei de ajutor: și Administrarea (Utilizatori, Roluri, Jurnal, Copii de Rezervă, Setări, Telegram, SMS, Imprimante), setările de facturare și bancă, Salariile, Vânzările, Furnizorii, Licitațiile și pagina deschisă de pe autocolantul QR.",
        ru: "Теперь у каждого окна CRM есть своя справка: и у Администрирования (Пользователи, Роли, Журнал, Резервные Копии, Настройки, Telegram, SMS, Принтеры), у настроек биллинга и банка, Зарплаты, Продаж, Поставщиков, Тендеров и у страницы, которая открывается с QR-наклейки.",
        en: "Every CRM window now has its own help article: Administration too (Users, Roles, Audit, Backups, Settings, Telegram, SMS, Printers), billing and bank settings, Payroll, Sales, Suppliers, Tenders and the page a QR sticker opens.",
      },
      help: "users",
    },
    {
      id: "help-company-notes",
      section: "overview",
      text: {
        ro: "Regulile Companiei în Ajutor: Administratorul Global și Administratorul adaugă sub orice articol regulile proprii ale firmei, cu linkuri și o imagine. Le vede oricine vede articolul.",
        ru: "Правила Компании в справке: Главный Администратор и Администратор добавляют под любой статьёй собственные правила фирмы, со ссылками и картинкой. Их видят все, кто видит статью.",
        en: "Company Rules in Help: the Global Admin and the Administrator add the company's own rules under any article, with links and a picture. Everyone who sees the article sees them.",
      },
      help: "stops",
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
    {
      id: "board-day-colours",
      section: "servicing",
      text: {
        ro: "Panoul Ascensoarelor: banda zilelor are acum patru culori. Verde a funcționat, roșu oprit și scăzut din factură, galben oprit dar facturat, gri o zi care urmează. Motivul opririi apare când țineți cursorul pe zi.",
        ru: "Панель Лифтов: у полосы дней теперь четыре цвета. Зелёный работал, красный стоял и вычтен из счёта, жёлтый стоял, но в счёте, серый день ещё не наступил. Причина простоя видна при наведении на день.",
        en: "Elevator Board: the day strip now has four colours. Green worked, red stopped and excluded from billing, yellow stopped but billed, grey a day still to come. Hover over a day to see why the elevator stopped.",
      },
      help: "elevator-board",
    },
  ],
};
