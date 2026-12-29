import type { HelpArticle } from "../engine/article";

/** Overview > Tasks: general tasks from the CRM, Telegram @mentions and rosters (ADR-076, ADR-083), and the calendar of tasks and meetings (ADR-099). */
export const tasks: HelpArticle = {
  id: "tasks",
  section: "overview",
  routes: ["/tasks"],
  permissions: ["tasks.work"],
  related: ["projects", "purchase-requests", "servicing-queries", "elevators"],
  screenshots: ["list", "new", "calendar", "meeting"],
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
    {
      id: "plan-meeting",
      howTo: 3,
      permissions: ["tasks.work"],
      steps: [
        { textStep: 0, page: "/tasks", target: "tasks.calendar" },
        { textStep: 0, page: "/tasks", target: "tasks.newMeeting" },
        { textStep: 1, page: "/tasks", target: "meeting-create.title" },
        { textStep: 1, page: "/tasks", target: "meeting-create.participantIds" },
        { textStep: 2, page: "/tasks", target: "meeting-create.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Задачи",
      captions: [
        "Окно «Задачи»: вкладки, поиск, фильтры и список задач.",
        "Форма новой задачи: название, приоритет, кому, лифт или проект, срок и описание.",
        "Календарь задач и встреч: вид, люди и кнопка новой встречи.",
        "Форма новой встречи: время, участники, место, лифт, проект или клиент, повтор и напоминания.",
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
          text: "«Задача» (название), «Приоритет», «Кому», «Лифт или проект» (необязательно: задача появится и на его странице), «Срок», «Время срока» с напоминаниями до него (необязательно) и «Описание».",
        },
        {
          label: "Календарь",
          text: "Открывает календарь: задачи со сроком и ваши встречи по дням. «Список» возвращает к списку задач.",
        },
        {
          label: "Сегодня / Назад / Вперёд / Месяц / Неделя / День / Список",
          text: "Листают календарь и меняют вид. Встречи стоят в своих часах, задачи без времени вверху дня. На телефоне сразу открывается «Список». Выполненные задачи зачёркнуты.",
        },
        {
          label: "Поручено мне / Поручено мной / Показать занятость коллег",
          text: "Чьи задачи показывать. В поле коллег выберите до 10 человек: их встречи, где вас нет, видны серыми полосками «Занят» без названия.",
        },
        {
          label: "Новая Встреча",
          text: "Открывает форму новой встречи. Нажатие на пустое время в календаре открывает её с этим временем.",
        },
        {
          label: "Форма новой встречи",
          text: "«Название», «Весь день», начало и конец, «Участники», «Место», «Лифт, Проект или Клиент», «Повтор», «Напоминания» (до трёх, по умолчанию за 15 минут), гости не из CRM и описание. Если участник в это время занят, форма предупредит.",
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
        {
          title: "Как запланировать встречу",
          steps: [
            "Нажмите «Календарь», затем «Новая Встреча» или нажмите на пустое время в календаре.",
            "Напишите название, выберите время и участников. По желанию укажите место, лифт, проект или клиента и повтор.",
            "Сохраните: участники получат уведомление в CRM и в Telegram с кнопками «Приду», «Возможно», «Не приду».",
          ],
          note: "Напоминание приходит каждому участнику в CRM и Telegram в выбранное время до начала. Тот, кто ответил «Не приду», напоминаний не получает.",
        },
        {
          title: "Как ответить на приглашение",
          steps: [
            "Нажмите на встречу в календаре или на уведомление о ней.",
            "В «Вы придёте?» нажмите «Приду», «Возможно» или «Не приду». Организатор получит уведомление.",
            "В «Мои напоминания» можно выбрать свои напоминания для этой встречи.",
          ],
        },
        {
          title: "Как перенести задачу или встречу",
          steps: [
            "В виде «Месяц», «Неделя» или «День» перетащите задачу или встречу на другой день или время.",
            "Если перенести нельзя, она вернётся на место. Задачу переносит только тот, кто её дал; встречу только организатор, а повторяющуюся встречу меняют через её карточку: «Изменить эту и следующие» или «Отменить только эту».",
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
        {
          problem: "Встреча коллеги видна как «Занят» без названия.",
          fix: "Так и задумано: вы видите только время коллег, а не их встречи. Название видят участники встречи.",
        },
        {
          problem: "Задача не появляется в календаре.",
          fix: "В календаре только задачи со сроком. Откройте задачу, нажмите «Изменить» и укажите «Срок» (и, по желанию, время).",
        },
      ],
    },
    ro: {
      title: "Sarcini",
      captions: [
        "Fereastra „Sarcini”: filele, căutarea, filtrele și lista de sarcini.",
        "Formularul sarcinii noi: titlul, prioritatea, cui, ascensorul sau proiectul, termenul și descrierea.",
        "Calendarul sarcinilor și întâlnirilor: vederea, persoanele și butonul de întâlnire nouă.",
        "Formularul de întâlnire nouă: ora, participanții, locul, ascensorul, proiectul sau clientul, repetarea și mementourile.",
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
          text: "„Sarcină” (titlul), „Prioritate”, „Dată lui”, „Ascensor sau proiect” (opțional: sarcina apare și pe pagina lui), „Termen”, „Ora termenului” cu mementouri înainte (opțional) și „Descriere”.",
        },
        {
          label: "Calendar",
          text: "Deschide calendarul: sarcinile cu termen și întâlnirile dvs., pe zile. „Listă” revine la lista de sarcini.",
        },
        {
          label: "Astăzi / Înapoi / Înainte / Lună / Săptămână / Zi / Agendă",
          text: "Răsfoiesc calendarul și schimbă vederea. Întâlnirile stau la orele lor, sarcinile fără oră sus în zi. Pe telefon se deschide direct „Agendă”. Sarcinile îndeplinite sunt tăiate.",
        },
        {
          label: "Primite de mine / Date de mine / Arată timpul ocupat al colegilor",
          text: "Ce sarcini se arată. În câmpul colegilor alegeți până la 10 persoane: întâlnirile lor la care nu participați apar ca benzi gri „Ocupat”, fără titlu.",
        },
        {
          label: "Întâlnire Nouă",
          text: "Deschide formularul de întâlnire nouă. Un clic pe o oră liberă din calendar îl deschide cu acea oră.",
        },
        {
          label: "Formularul de întâlnire nouă",
          text: "„Titlu”, „Toată ziua”, începutul și sfârșitul, „Participanți”, „Locul”, „Ascensor, Proiect sau Client”, „Repetare”, „Mementouri” (până la trei, implicit cu 15 minute înainte), invitați din afara CRM și descrierea. Dacă un participant e ocupat atunci, formularul vă avertizează.",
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
        {
          title: "Cum planificați o întâlnire",
          steps: [
            "Apăsați „Calendar”, apoi „Întâlnire Nouă” sau faceți clic pe o oră liberă din calendar.",
            "Scrieți titlul, alegeți ora și participanții. Dacă e util, adăugați locul, ascensorul, proiectul sau clientul și repetarea.",
            "Salvați: participanții primesc o notificare în CRM și în Telegram, cu butoanele „Vin”, „Poate”, „Nu vin”.",
          ],
          note: "Mementoul vine fiecărui participant în CRM și Telegram la timpul ales înainte de început. Cine a răspuns „Nu vin” nu primește mementouri.",
        },
        {
          title: "Cum răspundeți la o invitație",
          steps: [
            "Faceți clic pe întâlnire în calendar sau pe notificarea ei.",
            "La „Veniți?” apăsați „Vin”, „Poate” sau „Nu vin”. Organizatorul primește o notificare.",
            "La „Mementourile mele” vă alegeți propriile mementouri pentru această întâlnire.",
          ],
        },
        {
          title: "Cum mutați o sarcină sau o întâlnire",
          steps: [
            "În vederea „Lună”, „Săptămână” sau „Zi” trageți sarcina sau întâlnirea în altă zi sau la altă oră.",
            "Dacă nu se poate muta, revine la loc. O sarcină o mută doar cel care a dat-o, o întâlnire doar organizatorul; o întâlnire care se repetă se schimbă din fișa ei: „Editează aceasta și următoarele” sau „Anulează doar aceasta”.",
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
        {
          problem: "Întâlnirea unui coleg apare ca „Ocupat”, fără titlu.",
          fix: "Așa e gândit: vedeți doar când colegii sunt ocupați, nu întâlnirile lor. Titlul îl văd participanții.",
        },
        {
          problem: "Sarcina nu apare în calendar.",
          fix: "În calendar sunt doar sarcinile cu termen. Deschideți sarcina, apăsați „Modifică” și completați „Termen” (și, dacă vreți, ora).",
        },
      ],
    },
    en: {
      title: "Tasks",
      captions: [
        "The Tasks window: tabs, search, filters and the task list.",
        "The New Task form: title, priority, who it is for, elevator or project, due date and description.",
        "The tasks and meetings calendar: the view, the people and the New Meeting button.",
        "The New Meeting form: time, participants, place, elevator, project or client, repeats and reminders.",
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
          text: "“Task” (the title), “Priority”, “Given To”, “Elevator or Project” (optional: the task then also shows on its page), “Due”, “Due time” with reminders before it (optional) and “Description”.",
        },
        {
          label: "Calendar",
          text: "Opens the calendar: tasks with a due date and your meetings, by day. “List” goes back to the task list.",
        },
        {
          label: "Today / Previous / Next / Month / Week / Day / Agenda",
          text: "Move through the calendar and change the view. Meetings sit at their hours, tasks without a time at the top of the day. On a phone “Agenda” opens first. Done tasks are struck through.",
        },
        {
          label: "Given to me / Given by me / Show colleagues' busy time",
          text: "Whose tasks to show. In the colleagues field pick up to 10 people: their meetings you are not in show as grey “Busy” bands, without a title.",
        },
        {
          label: "New Meeting",
          text: "Opens the New Meeting form. Clicking a free time in the calendar opens it at that time.",
        },
        {
          label: "New Meeting form",
          text: "“Title”, “All day”, start and end, “Participants”, “Place”, “Elevator, Project or Client”, “Repeat”, “Reminders” (up to three, 15 minutes before by default), guests from outside the CRM and a description. If a participant is busy then, the form warns you.",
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
        {
          title: "How to plan a meeting",
          steps: [
            "Click “Calendar”, then “New Meeting”, or click a free time in the calendar.",
            "Write the title, choose the time and the participants. If useful, add the place, the elevator, project or client, and a repeat.",
            "Save: participants get a notification in the CRM and in Telegram, with “Going”, “Maybe” and “Not going” buttons.",
          ],
          note: "Each participant gets the reminder in the CRM and Telegram at the chosen time before the start. Whoever answered “Not going” gets none.",
        },
        {
          title: "How to answer an invitation",
          steps: [
            "Click the meeting in the calendar, or its notification.",
            "Under “Will you come?” click “Going”, “Maybe” or “Not going”. The organiser is notified.",
            "Under “My reminders” you can choose your own reminders for this meeting.",
          ],
        },
        {
          title: "How to move a task or a meeting",
          steps: [
            "In the Month, Week or Day view, drag the task or meeting to another day or time.",
            "If it can't be moved, it goes back. Only the person who gave a task moves it, only the organiser moves a meeting, and a repeating meeting is changed from its card: “Edit this and later” or “Cancel this one”.",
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
        {
          problem: "A colleague's meeting shows as “Busy” without a title.",
          fix: "That is on purpose: you see when colleagues are busy, not their meetings. Participants see the title.",
        },
        {
          problem: "A task is missing from the calendar.",
          fix: "Only tasks with a due date are on the calendar. Open the task, click “Edit” and fill in “Due” (and a time, if you like).",
        },
      ],
    },
  },
};
