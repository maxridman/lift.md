import type { HelpArticle } from "../engine/article";

/** Servicing > Maintenance Roster: each technician's week of visits (ADR-081). */
export const servicingRoster: HelpArticle = {
  id: "servicing-roster",
  section: "servicing",
  routes: ["/servicing/roster"],
  permissions: ["roster.read", "roster.maintenance.manage", "roster.maintenance.member"],
  related: ["installation-roster", "tasks", "elevator-board", "phone", "elevators"],
  screenshots: ["week", "plan"],
  guides: [
    {
      id: "plan-visit",
      howTo: 0,
      permissions: ["roster.maintenance.manage"],
      steps: [
        { textStep: 0, page: "/servicing/roster", target: "roster.assign" },
        { textStep: 1, page: "/servicing/roster", target: "roster-assign-visit.personId" },
        { textStep: 1, page: "/servicing/roster", target: "roster-assign-visit.elevatorId" },
        { textStep: 1, page: "/servicing/roster", target: "roster-assign-visit.day" },
        { textStep: 2, page: "/servicing/roster", target: "roster-assign-visit.submit" },
      ],
    },
    {
      id: "cancel-visit",
      howTo: 2,
      permissions: ["roster.maintenance.manage"],
      steps: [
        { textStep: 0, page: "/servicing/roster", target: "roster.cancel" },
        { textStep: 1, page: "/servicing/roster", target: "roster.cancel-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "График обслуживания",
      captions: [
        "Неделя графика: кнопка «Запланировать визит», переход между неделями, строка на каждого техника и выделенный сегодняшний день.",
        "Форма «Запланировать визит»: техник, лифт, день и заметка.",
      ],
      purpose:
        "Здесь видна неделя каждого техника обслуживания: какие лифты он должен посетить и какие уже посетил. Руководитель обслуживания планирует визиты, а техник получает по каждому визиту задачу с уведомлением.",
      access: [
        "Окно видят Руководитель Обслуживания, Руководство, Руководитель Проектов, Начальник монтажа, Администратор и Главный Администратор. Они видят строки всех техников.",
        "Техник видит только свою строку.",
        "Планировать и отменять визиты могут Руководитель Обслуживания и Главный Администратор. Остальные видят график только для просмотра.",
      ],
      screen: [
        {
          label: "Запланировать визит",
          text: "Открывает форму нового визита. Кнопку видят только те, кто планирует визиты.",
        },
        {
          label: "Предыдущая неделя / Следующая неделя",
          text: "Переход на неделю назад или вперёд. Между ссылками показаны даты недели, с понедельника по воскресенье.",
        },
        {
          label: "Техник",
          text: "Одна строка на каждого техника обслуживания: пользователей с ролью Техник или с правом члена бригады обслуживания.",
        },
        {
          label: "Сегодня",
          text: "Колонка сегодняшнего дня выделена цветом.",
        },
        {
          label: "Клетка дня",
          text: "Визиты техника в этот день: код лифта (ссылка на его карточку), адрес и статус. У запланированного визита есть кнопка ×, чтобы его отменить.",
        },
        {
          label: "Форма визита",
          text: "«Техник», «Лифт» (поиск по коду и адресу среди действующих лифтов), «День» и «Заметка».",
        },
      ],
      howTo: [
        {
          title: "Как запланировать визит",
          steps: [
            "Нажмите «Запланировать визит».",
            "Выберите техника и лифт, укажите день (сегодня или позже) и при желании заметку.",
            "Сохраните. Визит появится в клетке дня со статусом «Запланировано», а техник получит задачу на этот день с уведомлением.",
          ],
        },
        {
          title: "Как узнать, что техник был на лифте",
          steps: [
            "Техник записывает визит в историю лифта в CRM.",
            "Запланированный визит на этот лифт (от недели до визита до дня после него) становится «Посещено», а задача техника закрывается.",
            "Если визита в графике не было, в клетке дня просто появится запись «Посещено».",
          ],
          note: "Визит, который подтвердил офис из Telegram-сообщения, в график не попадает: учитываются только визиты, которые записал сам техник.",
        },
        {
          title: "Как отменить визит",
          steps: [
            "Найдите запланированный визит в клетке дня и нажмите × рядом с ним.",
            "Напишите причину и нажмите «Отменить запись».",
            "Визит станет «Отменено», и задача техника тоже отменится.",
          ],
        },
        {
          title: "Как посмотреть другую неделю",
          steps: [
            "Нажмите «Предыдущая неделя» или «Следующая неделя».",
            "Ссылку на открытую неделю можно отправить коллеге: она открывает ту же неделю.",
          ],
        },
      ],
      statuses: [
        { label: "Запланировано", text: "Визит назначен и ещё не записан техником." },
        { label: "Посещено", text: "Техник записал визит на этот лифт." },
        {
          label: "Пропущено",
          text: "День запланированного визита прошёл, а техник визит не записал.",
        },
        { label: "Отменено", text: "Визит отменён с причиной." },
      ],
      mistakes: [
        {
          problem: "Сообщение «У техника уже есть этот лифт в этот день».",
          fix: "Такой визит уже запланирован. Выберите другой день или сначала отмените старый визит.",
        },
        {
          problem: "Сообщение «Выберите сегодняшний или более поздний день».",
          fix: "Визит нельзя запланировать на прошедший день.",
        },
        {
          problem: "Нужного техника нет в графике.",
          fix: "В графике только активные пользователи с ролью Техник или правом члена бригады обслуживания. Попросите администратора проверить роль.",
        },
      ],
    },
    ro: {
      title: "Grafic mentenanță",
      captions: [
        "Săptămâna graficului: butonul „Planifică vizită”, trecerea între săptămâni, un rând pentru fiecare tehnician și ziua de azi evidențiată.",
        "Formularul „Planifică vizită”: tehnicianul, ascensorul, ziua și nota.",
      ],
      purpose:
        "Aici se vede săptămâna fiecărui tehnician de mentenanță: ce ascensoare trebuie să viziteze și pe care le-a vizitat deja. Șeful deservirii planifică vizitele, iar tehnicianul primește pentru fiecare vizită o sarcină cu notificare.",
      access: [
        "Fereastra o văd Șef Deservire, Conducere, Manager De Proiect, Șef Montaj, Administrator și Administrator Global. Ei văd rândurile tuturor tehnicienilor.",
        "Tehnicianul vede doar rândul său.",
        "Vizitele le planifică și le anulează Șef Deservire și Administrator Global. Ceilalți văd graficul doar pentru vizualizare.",
      ],
      screen: [
        {
          label: "Planifică vizită",
          text: "Deschide formularul unei vizite noi. Butonul îl văd doar cei care planifică vizite.",
        },
        {
          label: "Săptămâna precedentă / Săptămâna următoare",
          text: "Trece cu o săptămână înapoi sau înainte. Între linkuri se văd datele săptămânii, de luni până duminică.",
        },
        {
          label: "Tehnician",
          text: "Câte un rând pentru fiecare tehnician de mentenanță: utilizatorii cu rolul Tehnician sau cu dreptul de membru al echipei de mentenanță.",
        },
        {
          label: "Azi",
          text: "Coloana zilei de azi este colorată.",
        },
        {
          label: "Celula zilei",
          text: "Vizitele tehnicianului în acea zi: codul ascensorului (link spre fișa lui), adresa și starea. O vizită planificată are butonul × pentru anulare.",
        },
        {
          label: "Formularul vizitei",
          text: "„Tehnician”, „Ascensor” (căutare după cod și adresă printre ascensoarele active), „Ziua” și „Notă”.",
        },
      ],
      howTo: [
        {
          title: "Cum planificați o vizită",
          steps: [
            "Apăsați „Planifică vizită”.",
            "Alegeți tehnicianul și ascensorul, indicați ziua (azi sau mai târziu) și, dacă e nevoie, o notă.",
            "Salvați. Vizita apare în celula zilei cu starea „Planificat”, iar tehnicianul primește o sarcină pentru acea zi, cu notificare.",
          ],
        },
        {
          title: "Cum aflați că tehnicianul a fost la ascensor",
          steps: [
            "Tehnicianul înregistrează vizita în istoricul ascensorului în CRM.",
            "Vizita planificată la acest ascensor (de la o săptămână înainte de vizită până la o zi după ea) devine „Vizitat”, iar sarcina tehnicianului se închide.",
            "Dacă vizita nu era în grafic, în celula zilei apare pur și simplu o intrare „Vizitat”.",
          ],
          note: "O vizită confirmată de birou dintr-un mesaj Telegram nu intră în grafic: contează doar vizitele înregistrate de tehnician însuși.",
        },
        {
          title: "Cum anulați o vizită",
          steps: [
            "Găsiți vizita planificată în celula zilei și apăsați × lângă ea.",
            "Scrieți motivul și apăsați „Anulează intrarea”.",
            "Vizita devine „Anulat”, iar sarcina tehnicianului se anulează și ea.",
          ],
        },
        {
          title: "Cum vedeți altă săptămână",
          steps: [
            "Apăsați „Săptămâna precedentă” sau „Săptămâna următoare”.",
            "Linkul săptămânii deschise îl puteți trimite unui coleg: deschide aceeași săptămână.",
          ],
        },
      ],
      statuses: [
        {
          label: "Planificat",
          text: "Vizita e programată și tehnicianul încă nu a înregistrat-o.",
        },
        { label: "Vizitat", text: "Tehnicianul a înregistrat vizita la acest ascensor." },
        {
          label: "Ratat",
          text: "Ziua vizitei planificate a trecut, iar tehnicianul nu a înregistrat vizita.",
        },
        { label: "Anulat", text: "Vizita a fost anulată cu un motiv." },
      ],
      mistakes: [
        {
          problem: "Mesajul „Tehnicianul are deja acest ascensor în ziua respectivă”.",
          fix: "Vizita e deja planificată. Alegeți altă zi sau anulați mai întâi vizita veche.",
        },
        {
          problem: "Mesajul „Alegeți ziua de azi sau o zi ulterioară”.",
          fix: "O vizită nu se poate planifica într-o zi trecută.",
        },
        {
          problem: "Tehnicianul căutat nu e în grafic.",
          fix: "În grafic sunt doar utilizatorii activi cu rolul Tehnician sau cu dreptul de membru al echipei de mentenanță. Cereți administratorului să verifice rolul.",
        },
      ],
    },
    en: {
      title: "Maintenance Roster",
      captions: [
        "A roster week: the Plan Visit button, the week links, one row per technician and today's column tinted.",
        "The Plan Visit form: technician, elevator, day and note.",
      ],
      purpose:
        "Each maintenance technician's week: which elevators they are due to visit and which they have visited. The Head Of Servicing plans visits, and the technician gets a task with a notification for each one.",
      access: [
        "The Head Of Servicing, Management, Project Managers, the Head Of Installation, Administrators and the Global Admin see it, with every technician's row.",
        "A Technician sees only their own row.",
        "Planning and cancelling visits: the Head Of Servicing and the Global Admin. Everyone else sees the roster read-only.",
      ],
      screen: [
        {
          label: "Plan Visit",
          text: "Opens the form for a new visit. Only those who plan visits see it.",
        },
        {
          label: "Previous week / Next week",
          text: "Moves one week back or forward. Between the links are the week's dates, Monday to Sunday.",
        },
        {
          label: "Technician",
          text: "One row per maintenance technician: users with the Technician role or the maintenance team right.",
        },
        {
          label: "Today",
          text: "Today's column is tinted.",
        },
        {
          label: "Day cell",
          text: "The technician's visits that day: the elevator code (a link to its page), the address and the status. A planned visit has a × button to cancel it.",
        },
        {
          label: "Visit form",
          text: "“Technician”, “Elevator” (search by code and address among active elevators), “Day” and “Note”.",
        },
      ],
      howTo: [
        {
          title: "How to plan a visit",
          steps: [
            "Click “Plan Visit”.",
            "Pick the technician and the elevator, set the day (today or later) and, if useful, a note.",
            "Save. The visit shows in the day cell as Planned, and the technician gets a task for that day with a notification.",
          ],
        },
        {
          title: "How to see that a technician has been to the elevator",
          steps: [
            "The technician records the visit in the elevator's history in the CRM.",
            "The planned visit on that elevator (from a week before the visit to a day after it) becomes Visited, and the technician's task is done.",
            "If no visit was planned, a Visited entry simply appears in the day cell.",
          ],
          note: "A visit the office confirms from a Telegram message does not reach the roster: only visits the technician records themselves count.",
        },
        {
          title: "How to cancel a visit",
          steps: [
            "Find the planned visit in its day cell and click the × next to it.",
            "Write the reason and click “Cancel Entry”.",
            "The visit becomes Cancelled, and so does the technician's task.",
          ],
        },
        {
          title: "How to see another week",
          steps: [
            "Click “Previous week” or “Next week”.",
            "You can send the open week's link to a colleague: it opens the same week.",
          ],
        },
      ],
      statuses: [
        {
          label: "Planned",
          text: "The visit is planned and the technician has not recorded it yet.",
        },
        { label: "Visited", text: "The technician recorded a visit on this elevator." },
        {
          label: "Missed",
          text: "The planned visit's day has passed and the technician did not record the visit.",
        },
        { label: "Cancelled", text: "The visit was cancelled with a reason." },
      ],
      mistakes: [
        {
          problem: "The message “This technician already has this elevator on that day.”",
          fix: "That visit is already planned. Pick another day, or cancel the old visit first.",
        },
        {
          problem: "The message “Pick today or a later day.”",
          fix: "A visit can't be planned on a past day.",
        },
        {
          problem: "A technician is missing from the roster.",
          fix: "The roster shows only active users with the Technician role or the maintenance team right. Ask an administrator to check the role.",
        },
      ],
    },
  },
};
