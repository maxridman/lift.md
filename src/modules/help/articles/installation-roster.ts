import type { HelpArticle } from "../engine/article";

/** Installation > Installation Roster: each installer's week, by project (ADR-081). */
export const installationRoster: HelpArticle = {
  id: "installation-roster",
  section: "projects",
  routes: ["/projects/roster"],
  permissions: ["roster.read", "roster.installation.manage", "roster.installation.member"],
  related: ["projects", "servicing-roster", "tasks", "project-tasks"],
  screenshots: ["week", "assign"],
  guides: [
    {
      id: "assign-installers",
      howTo: 0,
      permissions: ["roster.installation.manage"],
      steps: [
        { textStep: 0, page: "/projects/roster", target: "roster.assign" },
        { textStep: 1, page: "/projects/roster", target: "roster-assign-crew.projectId" },
        { textStep: 1, page: "/projects/roster", target: "roster-assign-crew.crew" },
        { textStep: 2, page: "/projects/roster", target: "roster-assign-crew.startOn" },
        { textStep: 2, page: "/projects/roster", target: "roster-assign-crew.endOn" },
        { textStep: 3, page: "/projects/roster", target: "roster-assign-crew.submit" },
      ],
    },
    {
      id: "cancel-installers",
      howTo: 2,
      permissions: ["roster.installation.manage"],
      steps: [
        { textStep: 0, page: "/projects/roster", target: "roster.cancel" },
        { textStep: 1, page: "/projects/roster", target: "roster.cancel-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "График монтажа",
      captions: [
        "Неделя графика: кнопка «Назначить монтажников», переход между неделями, строка на каждого монтажника и выделенный сегодняшний день.",
        "Форма «Назначить монтажников»: проект, монтажники, даты «С» и «По» и заметка.",
      ],
      purpose:
        "Здесь видна неделя каждого монтажника: на каком проекте он работает и в какие дни. Начальник монтажа ставит монтажников на проекты, и каждый получает задачу по проекту с уведомлением. Проект переходит с этапа Закупка на этап Монтаж только после того, как на него назначен монтажник.",
      access: [
        "Окно видят Начальник монтажа, Руководитель Проектов, Руководство, Руководитель Обслуживания, Администратор и Главный Администратор. Они видят строки всех монтажников.",
        "Монтажник (роль Монтаж) видит только свою строку.",
        "Назначать и отменять могут Начальник монтажа и Главный Администратор. Остальные видят график только для просмотра.",
      ],
      screen: [
        {
          label: "Назначить монтажников",
          text: "Открывает форму назначения. Кнопку видят только те, кто назначает монтажников.",
        },
        {
          label: "Предыдущая неделя / Следующая неделя",
          text: "Переход на неделю назад или вперёд. Между ссылками показаны даты недели, с понедельника по воскресенье.",
        },
        {
          label: "Монтажник",
          text: "Одна строка на каждого монтажника: пользователей с ролью Монтаж или с правом члена бригады монтажа.",
        },
        {
          label: "Сегодня",
          text: "Колонка сегодняшнего дня выделена цветом.",
        },
        {
          label: "Клетка дня",
          text: "Проекты монтажника в этот день: номер проекта (ссылка на его страницу), название и статус. Назначение на несколько дней видно в каждом из них. У запланированной записи есть кнопка ×, чтобы её отменить.",
        },
        {
          label: "Форма назначения",
          text: "«Проект» (только активные проекты), «Монтажники» (Монтажник 1, «Добавить монтажника» для следующего), «С», «По» и «Заметка».",
        },
      ],
      howTo: [
        {
          title: "Как поставить монтажников на проект",
          steps: [
            "Нажмите «Назначить монтажников».",
            "Выберите проект и первого монтажника. Для бригады нажмите «Добавить монтажника».",
            "Укажите даты «С» (сегодня или позже) и «По», не больше 92 дней, и при желании заметку.",
            "Сохраните. Каждый монтажник получит задачу по проекту с уведомлением, а записи появятся в его строке на все эти дни.",
          ],
        },
        {
          title: "Как перевести проект на этап Монтаж",
          steps: [
            "Назначьте на проект хотя бы одного монтажника в этом окне.",
            "Откройте проект и переведите его с этапа Закупка на этап Монтаж.",
          ],
          note: "Без монтажника в графике CRM не даст перейти на этап Монтаж.",
        },
        {
          title: "Как отменить назначение",
          steps: [
            "Найдите запись в клетке дня и нажмите × рядом с ней.",
            "Напишите причину и нажмите «Отменить запись».",
            "Запись станет «Отменено», и задача монтажника тоже отменится.",
          ],
        },
      ],
      statuses: [
        { label: "Запланировано", text: "Монтажник назначен на проект в эти дни." },
        { label: "Отменено", text: "Назначение отменено с причиной." },
      ],
      mistakes: [
        {
          problem: "Сообщение «Один из монтажников уже на этом проекте с этого дня».",
          fix: "Этот монтажник уже назначен на проект с той же даты. Выберите другую дату начала или отмените старую запись.",
        },
        {
          problem: "Сообщение «Одно назначение — не более 92 дней».",
          fix: "Разбейте длинную работу на несколько назначений.",
        },
        {
          problem: "Нужного проекта нет в списке.",
          fix: "Назначать можно только на активный проект. Проект на паузе нужно сначала возобновить.",
        },
      ],
    },
    ro: {
      title: "Grafic montaj",
      captions: [
        "Săptămâna graficului: butonul „Repartizează montatori”, trecerea între săptămâni, un rând pentru fiecare montator și ziua de azi evidențiată.",
        "Formularul „Repartizează montatori”: proiectul, montatorii, datele „De la” și „Până la” și nota.",
      ],
      purpose:
        "Aici se vede săptămâna fiecărui montator: la ce proiect lucrează și în ce zile. Șeful montajului îi repartizează pe proiecte, iar fiecare primește o sarcină pentru proiect, cu notificare. Un proiect trece din etapa Aprovizionare în etapa Montaj doar după ce are un montator repartizat.",
      access: [
        "Fereastra o văd Șef Montaj, Manager De Proiect, Conducere, Șef Deservire, Administrator și Administrator Global. Ei văd rândurile tuturor montatorilor.",
        "Montatorul (rolul Montaj) vede doar rândul său.",
        "Repartizează și anulează Șef Montaj și Administrator Global. Ceilalți văd graficul doar pentru vizualizare.",
      ],
      screen: [
        {
          label: "Repartizează montatori",
          text: "Deschide formularul de repartizare. Butonul îl văd doar cei care repartizează montatori.",
        },
        {
          label: "Săptămâna precedentă / Săptămâna următoare",
          text: "Trece cu o săptămână înapoi sau înainte. Între linkuri se văd datele săptămânii, de luni până duminică.",
        },
        {
          label: "Montator",
          text: "Câte un rând pentru fiecare montator: utilizatorii cu rolul Montaj sau cu dreptul de membru al echipei de montaj.",
        },
        {
          label: "Azi",
          text: "Coloana zilei de azi este colorată.",
        },
        {
          label: "Celula zilei",
          text: "Proiectele montatorului în acea zi: numărul proiectului (link spre pagina lui), titlul și starea. O repartizare pe mai multe zile se vede în fiecare dintre ele. O intrare planificată are butonul × pentru anulare.",
        },
        {
          label: "Formularul de repartizare",
          text: "„Proiect” (doar proiectele active), „Montatori” (Montator 1, „Adaugă montator” pentru următorul), „De la”, „Până la” și „Notă”.",
        },
      ],
      howTo: [
        {
          title: "Cum puneți montatori pe un proiect",
          steps: [
            "Apăsați „Repartizează montatori”.",
            "Alegeți proiectul și primul montator. Pentru o echipă apăsați „Adaugă montator”.",
            "Indicați „De la” (azi sau mai târziu) și „Până la”, cel mult 92 de zile, și, dacă e nevoie, o notă.",
            "Salvați. Fiecare montator primește o sarcină pentru proiect, cu notificare, iar intrările apar în rândul lui în toate acele zile.",
          ],
        },
        {
          title: "Cum treceți proiectul în etapa Montaj",
          steps: [
            "Repartizați în această fereastră cel puțin un montator pe proiect.",
            "Deschideți proiectul și treceți-l din etapa Aprovizionare în etapa Montaj.",
          ],
          note: "Fără un montator în grafic, CRM-ul nu permite trecerea în etapa Montaj.",
        },
        {
          title: "Cum anulați o repartizare",
          steps: [
            "Găsiți intrarea în celula zilei și apăsați × lângă ea.",
            "Scrieți motivul și apăsați „Anulează intrarea”.",
            "Intrarea devine „Anulat”, iar sarcina montatorului se anulează și ea.",
          ],
        },
      ],
      statuses: [
        { label: "Planificat", text: "Montatorul e repartizat pe proiect în acele zile." },
        { label: "Anulat", text: "Repartizarea a fost anulată cu un motiv." },
      ],
      mistakes: [
        {
          problem:
            "Mesajul „Unul dintre montatori este deja pe acest proiect din ziua respectivă”.",
          fix: "Montatorul e deja repartizat pe proiect de la aceeași dată. Alegeți altă dată de început sau anulați intrarea veche.",
        },
        {
          problem: "Mesajul „O repartizare poate acoperi cel mult 92 de zile”.",
          fix: "Împărțiți o lucrare lungă în mai multe repartizări.",
        },
        {
          problem: "Proiectul căutat nu e în listă.",
          fix: "Se poate repartiza doar pe un proiect activ. Un proiect suspendat trebuie mai întâi reluat.",
        },
      ],
    },
    en: {
      title: "Installation Roster",
      captions: [
        "A roster week: the Assign Installers button, the week links, one row per installer and today's column tinted.",
        "The Assign Installers form: project, installers, From and To dates and note.",
      ],
      purpose:
        "Each installer's week: which project they work on and on which days. The menu calls it Installation Schedule. The Head Of Installation puts installers on projects, and each one gets a task for the project with a notification. A project moves from the Procurement stage to Installation only once an installer is assigned.",
      access: [
        "The Head Of Installation, Project Managers, Management, the Head Of Servicing, Administrators and the Global Admin see it, with every installer's row.",
        "An installer (the Installation role) sees only their own row.",
        "Assigning and cancelling: the Head Of Installation and the Global Admin. Everyone else sees the roster read-only.",
      ],
      screen: [
        {
          label: "Assign Installers",
          text: "Opens the assignment form. Only those who assign installers see it.",
        },
        {
          label: "Previous week / Next week",
          text: "Moves one week back or forward. Between the links are the week's dates, Monday to Sunday.",
        },
        {
          label: "Installer",
          text: "One row per installer: users with the Installation role or the installation team right.",
        },
        {
          label: "Today",
          text: "Today's column is tinted.",
        },
        {
          label: "Day cell",
          text: "The installer's projects that day: the project number (a link to its page), its title and the status. An assignment over several days shows on each of them. A planned entry has a × button to cancel it.",
        },
        {
          label: "Assignment form",
          text: "“Project” (active projects only), “Installers” (Installer 1, and “Add installer” for the next), “From”, “To” and “Note”.",
        },
      ],
      howTo: [
        {
          title: "How to put installers on a project",
          steps: [
            "Click “Assign Installers”.",
            "Pick the project and the first installer. For a crew, click “Add installer”.",
            "Set “From” (today or later) and “To”, at most 92 days, and, if useful, a note.",
            "Save. Each installer gets a task for the project with a notification, and the entries show in their row on all those days.",
          ],
        },
        {
          title: "How to move a project to the Installation stage",
          steps: [
            "Assign at least one installer to the project here.",
            "Open the project and move it from Procurement to Installation.",
          ],
          note: "Without an installer on the roster, the CRM refuses the move to Installation.",
        },
        {
          title: "How to cancel an assignment",
          steps: [
            "Find the entry in a day cell and click the × next to it.",
            "Write the reason and click “Cancel Entry”.",
            "The entry becomes Cancelled, and so does the installer's task.",
          ],
        },
      ],
      statuses: [
        { label: "Planned", text: "The installer is assigned to the project on those days." },
        { label: "Cancelled", text: "The assignment was cancelled with a reason." },
      ],
      mistakes: [
        {
          problem:
            "The message “One of these installers is already on this project from that day.”",
          fix: "That installer is already on the project from the same date. Pick another start date or cancel the old entry.",
        },
        {
          problem: "The message “One assignment can cover at most 92 days.”",
          fix: "Split long work into several assignments.",
        },
        {
          problem: "The project is missing from the list.",
          fix: "Only an active project can get installers. A project on hold must be resumed first.",
        },
      ],
    },
  },
};
