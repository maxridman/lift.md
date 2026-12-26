import type { HelpArticle } from "../engine/article";

/** Overview > Tasks: general tasks from the CRM, Telegram @mentions and rosters (ADR-076, ADR-083). */
export const tasks: HelpArticle = {
  id: "tasks",
  section: "overview",
  routes: ["/tasks"],
  permissions: ["tasks.work"],
  related: ["projects", "purchase-requests", "servicing-queries", "elevators"],
  screenshots: ["list", "new"],
  guides: [
    {
      id: "create-task",
      howTo: 0,
      permissions: ["tasks.work"],
      steps: [
        { textStep: 0, page: "/tasks", target: "tasks.new" },
        { textStep: 1, page: "/tasks", target: "task-create.title" },
        { textStep: 1, page: "/tasks", target: "task-create.assigneeId" },
        { textStep: 2, page: "/tasks", target: "task-create.dueOn" },
        { textStep: 3, page: "/tasks", target: "task-create.submit" },
      ],
    },
    {
      id: "close-task",
      howTo: 1,
      permissions: ["tasks.work"],
      steps: [
        { textStep: 0, page: "/tasks", target: "table.tasks" },
        { textStep: 1, page: "/tasks", target: "tasks.done" },
      ],
    },
    {
      id: "task-note-reminder",
      howTo: 2,
      permissions: ["tasks.work"],
      steps: [
        { textStep: 0, page: "/tasks", target: "table.tasks" },
        { textStep: 0, page: "/tasks", target: "tasks.note" },
        { textStep: 0, page: "/tasks", target: "tasks.note-add" },
        { textStep: 1, page: "/tasks", target: "tasks.remind" },
        { textStep: 1, page: "/tasks", target: "task-remind.every" },
        { textStep: 1, page: "/tasks", target: "task-remind.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Задачи",
      captions: [
        "Окно «Задачи»: вкладки, поиск, фильтры и список задач.",
        "Форма новой задачи: название, приоритет, кому, лифт или проект, срок и описание.",
      ],
      purpose:
        "Здесь задачи, которые вам дали коллеги, и задачи, которые дали вы. Задача ставится в CRM, упоминанием через @ в группе Telegram или из графика, а в одном списке видны и ваши открытые задачи по проектам.",
      access: [
        "Окно видят все сотрудники: каждый ставит задачи и закрывает свои.",
        "«Выполнено» и «Открыть снова» может нажать тот, кому дана задача, или тот, кто её дал. Отменить задачу и изменить её может только тот, кто её дал.",
        "Главный Администратор видит вкладку «Все» и может менять любую задачу.",
      ],
      screen: [
        {
          label: "Новая задача",
          text: "Открывает форму новой задачи. Человек получит уведомление в CRM и в Telegram, если он подключён.",
        },
        {
          label: "Мне / Поставил я / Все",
          text: "Задачи, данные вам (с вашими открытыми задачами по проектам), задачи, данные вами, и все задачи (только у Главного Администратора).",
        },
        {
          label: "Поиск задач",
          text: "Ищет по названию, людям, лифту или проекту и последней заметке.",
        },
        {
          label: "Статус / Откуда / Приоритет / Срок",
          text: "Фильтры списка. «Откуда»: CRM, Telegram, График, Закупка, Запрос или Проект. «Срок»: просроченные, со сроком или без срока. Если есть задачи по проектам, появляется фильтр «Проект».",
        },
        {
          label: "Список задач",
          text: "Сначала открытые, затем срочные, важные и обычные, затем ближайший срок. Просроченный срок выделен красным, под названием видна последняя заметка. Нажмите на название, чтобы открыть карточку задачи: задача по проекту открывается на доске проекта, задача закупки на её заявке.",
        },
        {
          label: "Форма новой задачи",
          text: "«Задача» (название), «Приоритет», «Кому», «Лифт или проект» (необязательно: задача появится и на его странице), «Срок» и «Описание».",
        },
      ],
      howTo: [
        {
          title: "Как поставить задачу коллеге",
          steps: [
            "Нажмите «Новая задача».",
            "Напишите задачу, выберите приоритет и человека в поле «Кому».",
            "По желанию укажите лифт или проект, срок и описание.",
            "Сохраните: задача появится у человека во вкладке «Мне».",
          ],
          note: "В группе Telegram то же самое делает упоминание: напишите сообщение и отметьте коллегу через @. Задача появится в CRM с источником «Telegram», если у обоих Telegram связан с CRM.",
        },
        {
          title: "Как закрыть задачу",
          steps: [
            "Во вкладке «Мне» нажмите на название задачи.",
            "В карточке нажмите «Выполнено». Тот, кто дал задачу, получит уведомление.",
          ],
          note: "Если задача закрыта по ошибке, откройте её и нажмите «Открыть снова».",
        },
        {
          title: "Как оставить заметку и поставить напоминание",
          steps: [
            "Откройте задачу. Внизу, в «Новая заметка», напишите текст и нажмите «Добавить Заметку».",
            "Нажмите «Напомнить», выберите кому (себе или, если задачу дали вы, исполнителю) и как часто: в часах или днях, до 30 дней.",
            "Напоминания приходят в CRM с 08:00 до 20:00 и прекращаются, когда задача закрыта. Остановить их можно кнопкой «Остановить».",
          ],
        },
      ],
      statuses: [
        { label: "Открыта", text: "Задачу ещё нужно сделать." },
        {
          label: "В работе",
          text: "Исполнитель взял задачу в работу кнопкой в Telegram; она ещё открыта.",
        },
        {
          label: "Выполнена",
          text: "Исполнитель или тот, кто дал задачу, отметил её выполненной.",
        },
        { label: "Отменена", text: "Тот, кто дал задачу, отменил её. Вернуть её может только он." },
      ],
      mistakes: [
        {
          problem: "Нужного человека нет в поле «Кому».",
          fix: "Задачу можно дать только активному сотруднику с доступом к задачам. Обратитесь к администратору.",
        },
        {
          problem: "Нет кнопок «Изменить» и «Отменить задачу».",
          fix: "Их видит только тот, кто дал задачу. Если задачу нужно изменить, напишите ему или оставьте заметку.",
        },
      ],
    },
    ro: {
      title: "Sarcini",
      captions: [
        "Fereastra „Sarcini”: filele, căutarea, filtrele și lista de sarcini.",
        "Formularul sarcinii noi: titlul, prioritatea, cui, ascensorul sau proiectul, termenul și descrierea.",
      ],
      purpose:
        "Aici sunt sarcinile primite de la colegi și cele pe care le-ați dat dvs. O sarcină se dă din CRM, prin menționare cu @ într-un grup Telegram sau dintr-un grafic, iar în aceeași listă apar și sarcinile dvs. deschise din proiecte.",
      access: [
        "Fereastra o văd toți angajații: fiecare dă sarcini și le închide pe ale sale.",
        "„Marchează îndeplinită” și „Redeschide” le poate apăsa cel căruia i s-a dat sarcina sau cel care a dat-o. Anularea și modificarea le poate face doar cel care a dat sarcina.",
        "Administratorul Global vede fila „Toate” și poate schimba orice sarcină.",
      ],
      screen: [
        {
          label: "Sarcină nouă",
          text: "Deschide formularul unei sarcini noi. Persoana primește o notificare în CRM și în Telegram, dacă este conectat.",
        },
        {
          label: "Date mie / Date de mine / Toate",
          text: "Sarcinile date dvs. (cu sarcinile deschise din proiecte), sarcinile date de dvs. și toate sarcinile (doar pentru Administratorul Global).",
        },
        {
          label: "Caută sarcini",
          text: "Caută după titlu, persoane, ascensor sau proiect și ultima notă.",
        },
        {
          label: "Stare / Din / Prioritate / Termen",
          text: "Filtrele listei. „Din”: CRM, Telegram, Grafic, Achiziție, Interogare sau Proiect. „Termen”: întârziate, cu termen sau fără termen. Dacă există sarcini din proiecte, apare și filtrul „Proiect”.",
        },
        {
          label: "Lista de sarcini",
          text: "Întâi cele deschise, apoi urgente, importante și standard, apoi termenul cel mai apropiat. Termenul depășit este roșu, iar sub titlu se vede ultima notă. Apăsați pe titlu pentru fișa sarcinii: o sarcină de proiect se deschide pe tabla proiectului, una de achiziție pe cererea ei.",
        },
        {
          label: "Formularul sarcinii noi",
          text: "„Sarcină” (titlul), „Prioritate”, „Dată lui”, „Ascensor sau proiect” (opțional: sarcina apare și pe pagina lui), „Termen” și „Descriere”.",
        },
      ],
      howTo: [
        {
          title: "Cum dați o sarcină unui coleg",
          steps: [
            "Apăsați „Sarcină nouă”.",
            "Scrieți sarcina, alegeți prioritatea și persoana la „Dată lui”.",
            "Dacă vreți, indicați ascensorul sau proiectul, termenul și descrierea.",
            "Salvați: sarcina apare la persoană în fila „Date mie”.",
          ],
          note: "Într-un grup Telegram, același lucru îl face o menționare: scrieți mesajul și marcați colegul cu @. Sarcina apare în CRM cu sursa „Telegram”, dacă ambii au Telegram legat de CRM.",
        },
        {
          title: "Cum închideți o sarcină",
          steps: [
            "În fila „Date mie”, apăsați pe titlul sarcinii.",
            "În fișă apăsați „Marchează îndeplinită”. Cel care a dat sarcina primește o notificare.",
          ],
          note: "Dacă ați închis-o din greșeală, deschideți-o și apăsați „Redeschide”.",
        },
        {
          title: "Cum lăsați o notă și setați un memento",
          steps: [
            "Deschideți sarcina. Jos, la „Notă nouă”, scrieți textul și apăsați „Adaugă Notă”.",
            "Apăsați „Amintește”, alegeți cui (dvs. sau, dacă ați dat sarcina, executantului) și cât de des: în ore sau zile, până la 30 de zile.",
            "Mementourile vin în CRM între 08:00 și 20:00 și se opresc când sarcina se închide. Le puteți opri cu „Oprește”.",
          ],
        },
      ],
      statuses: [
        { label: "Deschisă", text: "Sarcina mai trebuie făcută." },
        {
          label: "În lucru",
          text: "Executantul a luat sarcina în lucru din Telegram; ea rămâne deschisă.",
        },
        {
          label: "Finalizată",
          text: "Executantul sau cel care a dat sarcina a marcat-o îndeplinită.",
        },
        {
          label: "Anulată",
          text: "Cel care a dat sarcina a anulat-o. Doar el o poate redeschide.",
        },
      ],
      mistakes: [
        {
          problem: "Persoana căutată nu apare la „Dată lui”.",
          fix: "O sarcină se poate da doar unui angajat activ cu acces la sarcini. Adresați-vă administratorului.",
        },
        {
          problem: "Lipsesc butoanele „Modifică” și „Anulează sarcina”.",
          fix: "Le vede doar cel care a dat sarcina. Dacă trebuie schimbată, scrieți-i sau lăsați o notă.",
        },
      ],
    },
    en: {
      title: "Tasks",
      captions: [
        "The Tasks window: tabs, search, filters and the task list.",
        "The New Task form: title, priority, who it is for, elevator or project, due date and description.",
      ],
      purpose:
        "Here are the tasks colleagues gave you and the tasks you gave them. A task is given in the CRM, by an @mention in a Telegram group or from a roster, and your open project tasks are in the same list.",
      access: [
        "Every staff member sees the window: everyone gives tasks and closes their own.",
        "“Mark Done” and “Reopen” are for the person the task is given to or the person who gave it. Only the person who gave a task may cancel or edit it.",
        "The Global Admin sees the “Everyone” tab and may change any task.",
      ],
      screen: [
        {
          label: "New Task",
          text: "Opens the form for a new task. The person gets a notification in the CRM, and in Telegram if it is linked.",
        },
        {
          label: "Given to Me / Given by Me / Everyone",
          text: "Tasks given to you (with your open project tasks), tasks you gave, and every task (Global Admin only).",
        },
        {
          label: "Search tasks",
          text: "Searches the title, the people, the elevator or project and the latest note.",
        },
        {
          label: "Status / From / Priority / Due",
          text: "The list filters. “From”: CRM, Telegram, Roster, Purchase, Query or Project. “Due”: overdue, with a due date or without one. When there are project tasks, a “Project” filter appears too.",
        },
        {
          label: "Task list",
          text: "Open tasks first, then Urgent, Important and Standard, then the nearest due date. An overdue date is red, and the latest note shows under the title. Click a title to open the task's card: a project task opens on its project's board, a purchase task on its purchase request.",
        },
        {
          label: "New Task form",
          text: "“Task” (the title), “Priority”, “Given To”, “Elevator or Project” (optional: the task then also shows on its page), “Due” and “Description”.",
        },
      ],
      howTo: [
        {
          title: "How to give a colleague a task",
          steps: [
            "Click “New Task”.",
            "Write the task, choose the priority and pick the person under “Given To”.",
            "If useful, add the elevator or project, a due date and a description.",
            "Save: the task appears in the person's “Given to Me” tab.",
          ],
          note: "In a Telegram group an @mention does the same: write the message and tag the colleague with @. The task appears in the CRM with the source “Telegram”, if both of you have Telegram linked to the CRM.",
        },
        {
          title: "How to close a task",
          steps: [
            "In the “Given to Me” tab, click the task's title.",
            "In the card, click “Mark Done”. The person who gave the task is notified.",
          ],
          note: "Closed by mistake? Open the task and click “Reopen”.",
        },
        {
          title: "How to add a note and set a reminder",
          steps: [
            "Open the task. At the bottom, under “New note”, write the text and click “Add Note”.",
            "Click “Remind”, choose who (yourself, or the assignee if you gave the task) and how often, in hours or days, up to 30 days.",
            "Reminders arrive in the CRM between 08:00 and 20:00 and end when the task is closed. “Stop” ends one sooner.",
          ],
        },
      ],
      statuses: [
        { label: "Open", text: "The task still has to be done." },
        {
          label: "In Progress",
          text: "The assignee took the task on from Telegram; it is still open.",
        },
        { label: "Done", text: "The assignee or the person who gave the task marked it done." },
        {
          label: "Cancelled",
          text: "The person who gave the task cancelled it. Only they can reopen it.",
        },
      ],
      mistakes: [
        {
          problem: "The person is missing under “Given To”.",
          fix: "A task can go only to an active staff member with access to tasks. Ask an administrator.",
        },
        {
          problem: "There are no “Edit” and “Cancel Task” buttons.",
          fix: "Only the person who gave the task sees them. If it needs changing, write to them or add a note.",
        },
      ],
    },
  },
};
