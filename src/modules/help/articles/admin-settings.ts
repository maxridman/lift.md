import type { HelpArticle } from "../engine/article";

/** Administration > Settings: one page that links every settings page the user may open (ADR-067 amended). */
export const adminSettings: HelpArticle = {
  id: "admin-settings",
  section: "administration",
  routes: ["/admin/settings"],
  permissions: [
    "billing.read",
    "admin.integrations.manage",
    "billing.receivable_type.manage",
    "bank.read",
    "payroll.read",
    "tenders.settings",
    "notifications.template.manage",
    "notifications.client.send",
    "printing.printers.manage",
    "backups.download",
  ],
  related: [
    "billing-settings",
    "efactura",
    "bank-settings",
    "payroll-settings",
    "tender-settings",
    "notification-templates",
    "printers",
    "sms",
    "backups",
  ],
  screenshots: ["hub"],
  text: {
    ru: {
      title: "Настройки",
      captions: ["Настройки: группы ссылок на страницы настроек."],
      purpose:
        "Одна страница со ссылками на все настройки CRM, которые вам доступны: данные компании, НДС, банк, зарплаты, тендеры, сообщения и система. В меню для них один пункт «Настройки».",
      access: [
        "Каждый видит только те ссылки, на которые у него есть право, а пустые группы скрыты. Если доступной нет ни одной, пункта «Настройки» в меню нет.",
        "Например, Бухгалтерия видит Биллинг, Банк и шаблоны уведомлений, Администратор — e-Factura, принтеры, SMS и поиск тендеров, а «Бэкапы» по умолчанию видит только Главный Администратор.",
        "Группа «Зарплата» («Бонус за Монтаж») есть только у тех, кому отдельно выдали права на зарплату.",
        "Каждая страница настроек сама ещё раз проверяет, что вам можно в ней менять.",
      ],
      screen: [
        {
          label: "Биллинг",
          text: "«Данные Компании» (реквизиты lift.md в счетах), «e-Factura», «Типы Задолженностей» и «Правила НДС».",
        },
        {
          label: "Банк",
          text: "«Банковские Счета» компании и «Банковские Категории» — категории строк выписки и правила, которые их предлагают.",
        },
        {
          label: "Тендеры",
          text: "«Поиск Тендеров»: что ищет ежедневное чтение MTender и какие площадки для участия предлагает форма.",
        },
        {
          label: "Сообщения и Печать",
          text: "«Шаблоны уведомлений» для писем клиентам, «Принтеры» для QR-наклеек и «SMS».",
        },
        {
          label: "Система",
          text: "«Бэкапы»: ночные копии базы данных.",
        },
      ],
      howTo: [
        {
          title: "Как открыть нужную настройку",
          steps: [
            "В меню слева в разделе «Администрирование» нажмите «Настройки».",
            "Найдите группу нужного отдела.",
            "Нажмите на строку со стрелкой справа, чтобы открыть страницу.",
          ],
          note: "Если нужной ссылки нет, у вашей роли нет права на эту настройку. Попросите администратора.",
        },
      ],
    },
    ro: {
      title: "Setări",
      captions: ["Setări: grupurile de linkuri spre paginile de setări."],
      purpose:
        "O singură pagină cu linkuri spre toate setările CRM la care aveți acces: datele companiei, TVA, banca, salariile, licitațiile, mesajele și sistemul. În meniu ele au un singur punct, Setări.",
      access: [
        "Fiecare vede doar linkurile la care are drept, iar grupurile goale sunt ascunse. Dacă nu aveți acces la niciunul, punctul Setări nu apare în meniu.",
        "De exemplu, Contabilitatea vede Facturare, Bancă și șabloanele de notificare, Administratorul vede e-Factura, imprimantele, SMS și căutarea licitațiilor, iar Copii De Rezervă le vede implicit doar Administratorul Global.",
        "Grupul Salarii („Bonus pe Montare”) apare doar celor cărora li s-au acordat separat drepturile pentru salarii.",
        "Fiecare pagină de setări verifică din nou ce aveți voie să schimbați în ea.",
      ],
      screen: [
        {
          label: "Facturare",
          text: "„Datele Companiei” (rechizitele lift.md de pe facturi), „e-Factura”, „Tipuri de Creanțe” și „Reguli TVA”.",
        },
        {
          label: "Bancă",
          text: "„Conturi Bancare” ale companiei și „Categorii Bancare”: categoriile rândurilor din extras și regulile care le propun.",
        },
        {
          label: "Licitații",
          text: "„Căutare Licitații”: ce caută citirea zilnică din MTender și ce platforme de participare oferă formularul.",
        },
        {
          label: "Mesaje și Imprimare",
          text: "„Șabloane de notificare” pentru mesajele către clienți, „Imprimante” pentru stickerele QR și „SMS”.",
        },
        {
          label: "Sistem",
          text: "„Copii De Rezervă”: copiile de noapte ale bazei de date.",
        },
      ],
      howTo: [
        {
          title: "Cum deschideți setarea de care aveți nevoie",
          steps: [
            "În meniul din stânga, la Administrare, apăsați Setări.",
            "Găsiți grupul departamentului.",
            "Apăsați rândul cu săgeata din dreapta pentru a deschide pagina.",
          ],
          note: "Dacă linkul lipsește, rolul dvs. nu are drept la această setare. Rugați un administrator.",
        },
      ],
    },
    en: {
      title: "Settings",
      captions: ["Settings: the groups of links to the settings pages."],
      purpose:
        "One page with links to every CRM setting you may open: company details, VAT, bank, payroll, tenders, messages and the system. The menu has one “Settings” item for all of them.",
      access: [
        "Everyone sees only the links they have a permission for, and empty groups are hidden. If none is open to you, the menu has no “Settings” item.",
        "For example, Accounting sees Billing, Bank and the notification templates, the Administrator sees e-Factura, printers, SMS and the tender search, and by default only the Global Admin sees Backups.",
        "The Payroll group (“Installation Bonus”) is there only for people who were granted payroll permissions separately.",
        "Each settings page checks again what you may change on it.",
      ],
      screen: [
        {
          label: "Billing",
          text: "“Company Details” (lift.md's details on invoices), “e-Factura”, “Receivable Types” and “VAT Rules”.",
        },
        {
          label: "Bank",
          text: "The company's “Bank Accounts” and “Bank Categories”: the categories of statement lines and the rules that suggest them.",
        },
        {
          label: "Tenders",
          text: "“Tender Search”: what the daily read of MTender looks for, and which bid platforms the participation form offers.",
        },
        {
          label: "Messages and Printing",
          text: "“Notification Templates” for messages to clients, “Printers” for QR stickers, and “SMS”.",
        },
        {
          label: "System",
          text: "“Backups”: the nightly copies of the database.",
        },
      ],
      howTo: [
        {
          title: "How to open the setting you need",
          steps: [
            "In the left menu, under Administration, press “Settings”.",
            "Find the group of the department.",
            "Press the row with the arrow on the right to open the page.",
          ],
          note: "If the link isn't there, your role has no permission for that setting. Ask an administrator.",
        },
      ],
    },
  },
};
