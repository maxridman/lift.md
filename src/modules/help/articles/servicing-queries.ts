import type { HelpArticle } from "../engine/article";

/** Servicing > Maintenance Queries: Telegram reports for the office to confirm or reject (ADR-100). */
export const servicingQueries: HelpArticle = {
  id: "servicing-queries",
  section: "servicing",
  routes: ["/servicing/queries"],
  permissions: ["telegram.review.maintenance"],
  related: ["stops", "parts", "tasks", "elevator-board"],
  screenshots: ["overview", "card"],
  guides: [
    {
      id: "resolve-query",
      howTo: 0,
      permissions: ["telegram.review.maintenance"],
      steps: [
        { textStep: 2, page: "/servicing/queries", target: "queries.resolve" },
        { textStep: 2, page: "/servicing/queries", target: "queries.resolve-yes" },
      ],
    },
    {
      id: "reject-query",
      howTo: 1,
      permissions: ["telegram.review.maintenance"],
      steps: [
        { textStep: 0, page: "/servicing/queries", target: "queries.reject" },
        { textStep: 1, page: "/servicing/queries", target: "queries.reject-yes" },
      ],
    },
    {
      id: "ask-technician",
      howTo: 2,
      permissions: ["telegram.review.maintenance"],
      steps: [
        { textStep: 0, page: "/servicing/queries", target: "queries.ask" },
        { textStep: 0, page: "/servicing/queries", target: "ask-query.toUserId" },
        { textStep: 0, page: "/servicing/queries", target: "ask-query.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Запросы обслуживания",
      captions: [
        "Верх окна: график проблем, поиск, вкладки «Проблемы» и «Фото и видео» и выбор дня.",
        "Карточка запроса: сообщения техника, предложения бота в виде статусов и кнопки внизу.",
      ],
      purpose:
        "Сюда приходит всё, что техники пишут Telegram-боту о лифтах: текст, голосовые, фото. Бот превращает каждое сообщение в предложения (лифт остановлен, нужна запчасть, снова работает, заметка), а офис подтверждает их, чтобы записать в историю лифта, или отклоняет с причиной. Отправитель получает ответ в любом случае.",
      access: [
        "Окно видят руководитель обслуживания, администратор, руководство и главный администратор.",
        "Подтверждение записывает предложение через правила обслуживания: остановку или запчасть может записать только тот, у кого есть на это право (руководитель обслуживания, главный администратор). Иначе CRM откажет.",
        "Когда остановку подтверждает руководитель обслуживания, она сразу считается подтверждённой и для акта. Остановка, подтверждённая кем-то другим, всё равно ждёт руководителя обслуживания в «Простои На Подтверждение».",
        "«Создать задачу» видят те, кто работает с задачами.",
      ],
      screen: [
        {
          label: "Запросы обслуживания",
          text: "Заголовок окна. Страница обновляется сама, когда приходят новые сообщения.",
        },
        {
          label: "Проблемы во времени",
          text: "График отчётов с объектов и остановок лифтов из Telegram по дням, неделям, месяцам, кварталам или годам, чтобы видеть, когда проблемы накапливаются.",
        },
        {
          label: "Поиск по отчётам",
          text: "Ищет по коду лифта, адресу, клиенту, имени техника или словам из сообщений, во всех отчётах, в том числе уже решённых. «Сбросить поиск» возвращает список.",
        },
        {
          label: "Проблемы / Фото и видео",
          text: "«Проблемы» показывает карточки на проверку, «Фото и видео» показывает все фото и видео, присланные боту, по дням и лифтам.",
        },
        {
          label: "День",
          text: "«Все дни» или один день («Сегодня», «Вчера» или дата). Выбранный день действует и на поиск, и на фото.",
        },
        {
          label: "Карточка запроса",
          text: "Одна карточка на лифт и день: код лифта (ссылка на его карточку), адрес и клиент, все сообщения визита по порядку, расшифровка голосовых, фото и видео, отправитель, чат и время. Если техник остановил лифт из Telegram, здесь же видна метка «Остановлен, ждёт Начальника Сервиса» со ссылкой «Открыть Остановки на Подтверждение».",
        },
        {
          label: "Статусы",
          text: "Предложения бота: «Лифт остановлен», «Снова работает», «Нужна запчасть», «Визит», «Фото или файл», «Заметка». Нажмите на статус, чтобы исправить и подтвердить только его; × отклоняет его с причиной.",
        },
        {
          label: "Спросить / Создать задачу / Закрыть и в архив",
          text: "«Спросить» отправляет вопрос человеку в личный чат с ботом, его ответ появится на карточке. «Создать задачу» создаёт задачу по лифту. «Закрыть и в архив» убирает карточку без применения, отправителю не сообщается.",
        },
        {
          label: "Решено",
          text: "Подтверждает сразу все статусы карточки так, как их понял бот, и сообщает отправителю. Если хоть один нельзя применить, не применяется ничего.",
        },
      ],
      howTo: [
        {
          title: "Как разобрать сообщение техника",
          steps: [
            "Откройте «Обслуживание» → «Запросы обслуживания».",
            "Прочитайте карточку: сообщения, голосовые, фото.",
            "Если бот всё понял верно, нажмите «Решено» и подтвердите.",
            "Если что-то не так, нажмите на нужный статус, исправьте день, причину, запчасть или заметку и нажмите «Подтвердить». Пустые поля сохраняют то, что понял бот.",
          ],
          note: "Подтверждённая «Нужна запчасть» появляется в «Запчасти На Одобрение». «Снова работает» завершает открытый простой лифта. Визиты, фото и заметки записываются в историю лифта. Запчасть без лифта (например, для склада) после подтверждения становится заявкой в «Заявках На Закупку».",
        },
        {
          title: "Как отклонить предложение",
          steps: ["Нажмите × на статусе.", "Напишите причину и подтвердите."],
          note: "Бот ответит с причиной в том чате, куда пришло сообщение, поэтому её увидит вся группа.",
        },
        {
          title: "Как уточнить у техника или поручить работу",
          steps: [
            "Нажмите «Спросить», выберите человека (пусто: тот, кто прислал сообщение), напишите вопрос и нажмите «Отправить».",
            "Или нажмите «Создать задачу», проверьте название, исполнителя, срок и приоритет и сохраните. Человек получит задачу в CRM и в Telegram.",
          ],
        },
        {
          title: "Как найти старый отчёт или фото",
          steps: [
            "Введите в «Поиск по отчётам» код лифта, улицу или имя техника и нажмите «Найти».",
            "Для фото откройте вкладку «Фото и видео» и при необходимости выберите день.",
          ],
        },
      ],
      statuses: [
        {
          label: "Лифт остановлен",
          text: "Техник сообщает, что лифт стоит. Подтверждение записывает простой.",
        },
        {
          label: "Снова работает",
          text: "Лифт снова работает. Подтверждение завершает открытый простой.",
        },
        {
          label: "Нужна запчасть",
          text: "Подтверждение создаёт запрос в «Запчасти На Одобрение».",
        },
        {
          label: "Визит / Фото или файл / Заметка",
          text: "Подтверждение записывает запись и фото в историю лифта.",
        },
        { label: "Кнопка", text: "Техник выбрал этот статус кнопкой в Telegram, а не текстом." },
        {
          label: "Не лифт",
          text: "Сообщение не называет лифт. Подтверждение ничего не записывает, отправитель только узнаёт, что его увидели.",
        },
      ],
      mistakes: [
        {
          problem: "«Решено» не срабатывает, хотя большинство статусов верны.",
          fix: "Один из статусов нельзя применить (например, «Снова работает» без открытого простоя или запчасть без названия). Исправьте или отклоните его по отдельности, потом нажмите «Решено».",
        },
        {
          problem: "Сообщение «Лифт уже простаивает».",
          fix: "У лифта уже есть подтверждённый простой. Изменить его можно в «Простои На Подтверждение», а не из сообщения.",
        },
        {
          problem: "Карточка без кода лифта, с пометкой «Не лифт».",
          fix: "Техник не назвал лифт. Спросите его через «Спросить» или закройте карточку через «Закрыть и в архив».",
        },
      ],
    },
    ro: {
      title: "Cereri Mentenanță",
      captions: [
        "Partea de sus: graficul problemelor, căutarea, filele „Probleme” și „Foto și video” și alegerea zilei.",
        "Cardul unei cereri: mesajele tehnicianului, sugestiile botului ca stări și butoanele de jos.",
      ],
      purpose:
        "Aici ajunge tot ce scriu tehnicienii botului Telegram despre ascensoare: text, mesaje vocale, fotografii. Botul transformă fiecare mesaj în sugestii (ascensor oprit, piesă necesară, repus în funcțiune, notă), iar biroul le confirmă pentru a le înregistra în istoricul ascensorului sau le respinge cu un motiv. Expeditorul este anunțat în ambele cazuri.",
      access: [
        "Fereastra o văd șeful deservirii, administratorul, conducerea și Administratorul Global.",
        "Confirmarea înregistrează sugestia după regulile deservirii: o oprire sau o piesă o poate înregistra doar cine are acest drept (șeful deservirii, Administratorul Global). Altfel CRM-ul refuză.",
        "Când oprirea o confirmă șeful deservirii, ea este confirmată imediat și pentru act. O oprire confirmată de altcineva așteaptă în continuare șeful deservirii în Opriri De Confirmat.",
        "„Creează sarcină” o văd cei care lucrează cu sarcini.",
      ],
      screen: [
        {
          label: "Cereri Mentenanță",
          text: "Titlul ferestrei. Pagina se actualizează singură când sosesc mesaje noi.",
        },
        {
          label: "Probleme în timp",
          text: "Graficul rapoartelor din teren și al opririlor de ascensor din Telegram pe zi, săptămână, lună, trimestru sau an, ca să vedeți când se adună problemele.",
        },
        {
          label: "Caută rapoarte",
          text: "Caută după codul ascensorului, adresă, client, numele tehnicianului sau cuvinte din mesaje, în toate rapoartele, inclusiv cele rezolvate. „Șterge căutarea” revine la listă.",
        },
        {
          label: "Probleme / Foto și video",
          text: "„Probleme” arată cardurile de verificat, „Foto și video” arată toate fotografiile și videoclipurile trimise botului, pe zile și ascensoare.",
        },
        {
          label: "Zi",
          text: "„Toate zilele” sau o singură zi („Azi”, „Ieri” sau o dată). Ziua aleasă se aplică și căutării, și fotografiilor.",
        },
        {
          label: "Cardul cererii",
          text: "Un card pe ascensor și zi: codul ascensorului (link spre fișa lui), adresa și clientul, toate mesajele vizitei în ordine, transcrierea mesajelor vocale, fotografii și video, expeditorul, chatul și ora. Dacă tehnicianul a oprit ascensorul din Telegram, aici apare și eticheta „Oprit, așteaptă Șeful Deservirii” cu linkul „Deschide Opriri de Confirmat”.",
        },
        {
          label: "Stări",
          text: "Sugestiile botului: „Ascensor oprit”, „Repus în funcțiune”, „Piesă necesară”, „Vizită”, „Foto sau fișier”, „Notă”. Apăsați o stare pentru a o corecta și confirma doar pe ea; × o respinge cu un motiv.",
        },
        {
          label: "Întreabă / Creează sarcină / Închide și arhivează",
          text: "„Întreabă” trimite o întrebare în chatul privat al persoanei cu botul; răspunsul apare pe card. „Creează sarcină” face o sarcină legată de ascensor. „Închide și arhivează” scoate cardul fără să aplice nimic; expeditorul nu este anunțat.",
        },
        {
          label: "Rezolvat",
          text: "Confirmă dintr-odată toate stările cardului așa cum le-a înțeles botul și anunță expeditorul. Dacă una nu se poate aplica, nu se aplică nimic.",
        },
      ],
      howTo: [
        {
          title: "Cum rezolvați mesajul unui tehnician",
          steps: [
            "Deschideți Deservire → Cereri Mentenanță.",
            "Citiți cardul: mesajele, mesajele vocale, fotografiile.",
            "Dacă botul a înțeles corect, apăsați „Rezolvat” și confirmați.",
            "Dacă ceva nu e bine, apăsați starea respectivă, corectați ziua, motivul, piesa sau nota și apăsați „Confirmă”. Câmpurile goale păstrează ce a înțeles botul.",
          ],
          note: "„Piesă necesară” confirmată apare în Piese De Aprobat. „Repus în funcțiune” încheie oprirea deschisă a ascensorului. Vizitele, fotografiile și notele intră în istoricul ascensorului. O piesă fără ascensor (de exemplu pentru depozit) devine, după confirmare, o cerere în Cereri De Achiziție.",
        },
        {
          title: "Cum respingeți o sugestie",
          steps: ["Apăsați × pe stare.", "Scrieți motivul și confirmați."],
          note: "Botul răspunde cu motivul în chatul unde a venit mesajul, deci îl vede tot grupul.",
        },
        {
          title: "Cum întrebați tehnicianul sau dați o sarcină",
          steps: [
            "Apăsați „Întreabă”, alegeți persoana (gol: cel care a trimis raportul), scrieți întrebarea și apăsați „Trimite”.",
            "Sau apăsați „Creează sarcină”, verificați titlul, executantul, termenul și prioritatea și salvați. Persoana primește sarcina în CRM și în Telegram.",
          ],
        },
        {
          title: "Cum găsiți un raport sau o fotografie mai veche",
          steps: [
            "Scrieți în „Caută rapoarte” codul ascensorului, strada sau numele tehnicianului și apăsați „Caută”.",
            "Pentru fotografii deschideți fila „Foto și video” și, la nevoie, alegeți ziua.",
          ],
        },
      ],
      statuses: [
        {
          label: "Ascensor oprit",
          text: "Tehnicianul anunță că ascensorul stă. Confirmarea înregistrează oprirea.",
        },
        {
          label: "Repus în funcțiune",
          text: "Ascensorul merge din nou. Confirmarea încheie oprirea deschisă.",
        },
        { label: "Piesă necesară", text: "Confirmarea creează o cerere în Piese De Aprobat." },
        {
          label: "Vizită / Foto sau fișier / Notă",
          text: "Confirmarea scrie înregistrarea și fotografiile în istoricul ascensorului.",
        },
        { label: "Buton", text: "Tehnicianul a ales starea cu un buton în Telegram, nu în text." },
        {
          label: "Nu e un ascensor",
          text: "Mesajul nu numește niciun ascensor. Confirmarea nu înregistrează nimic; expeditorul doar află că a fost văzut.",
        },
      ],
      mistakes: [
        {
          problem: "„Rezolvat” nu merge, deși majoritatea stărilor sunt corecte.",
          fix: "Una dintre stări nu se poate aplica (de exemplu „Repus în funcțiune” fără o oprire deschisă sau o piesă fără nume). Corectați-o sau respingeți-o separat, apoi apăsați „Rezolvat”.",
        },
        {
          problem: "Mesajul „Liftul staționează deja”.",
          fix: "Ascensorul are deja o oprire confirmată. Aceasta se schimbă în Opriri De Confirmat, nu din mesaj.",
        },
        {
          problem: "Card fără cod de ascensor, marcat „Nu e un ascensor”.",
          fix: "Tehnicianul nu a numit ascensorul. Întrebați-l cu „Întreabă” sau închideți cardul cu „Închide și arhivează”.",
        },
      ],
    },
    en: {
      title: "Maintenance Queries",
      captions: [
        "The top of the window: the problems chart, search, the “Problems” and “Photos and videos” tabs and the day choice.",
        "A query card: the technician's messages, the bot's suggestions as statuses and the buttons at the bottom.",
      ],
      purpose:
        "Everything technicians write to the Telegram bot about elevators arrives here: text, voice notes, photos. The bot turns each message into suggestions (elevator stopped, part needed, back in service, note), and the office confirms them to record them in the elevator's history, or rejects them with a reason. The sender is told either way.",
      access: [
        "The Head of Servicing, Administrator, Management and the Global Admin see the window.",
        "Confirming records the suggestion through the servicing rules: only someone with that right (the Head of Servicing, the Global Admin) can record a stop or a part. Otherwise the CRM refuses.",
        "When the Head of Servicing confirms a stop, it is confirmed for the statement at once. A stop confirmed by anyone else still waits for the Head of Servicing in Stops To Confirm.",
        "“Make Task” shows to those who work with tasks.",
      ],
      screen: [
        {
          label: "Maintenance Queries",
          text: "The window's title. The page refreshes by itself when new messages arrive.",
        },
        {
          label: "Problems over time",
          text: "A chart of field reports and elevator stops from Telegram per day, week, month, quarter or year, so you see when problems pile up.",
        },
        {
          label: "Search reports",
          text: "Searches by elevator code, address, client, technician's name or words from the messages, across every report, resolved ones too. “Clear search” goes back to the list.",
        },
        {
          label: "Problems / Photos and videos",
          text: "“Problems” shows the cards to review; “Photos and videos” shows every photo and video sent to the bot, by day and elevator.",
        },
        {
          label: "Day",
          text: "“All days” or one day (“Today”, “Yesterday” or a date). The chosen day also applies to search and photos.",
        },
        {
          label: "Query card",
          text: "One card per elevator and day: the elevator code (a link to its card), address and client, every message of the visit in order, voice-note transcripts, photos and videos, the sender, chat and time. When a technician stopped the elevator from Telegram, the card also shows “Stopped, awaiting Head of Servicing” with the link “Open Stops To Confirm”.",
        },
        {
          label: "Statuses",
          text: "The bot's suggestions: “Lift stopped”, “Back in service”, “Part needed”, “Visit”, “Photo or file”, “Note”. Click a status to correct and confirm that one alone; its × rejects it with a reason.",
        },
        {
          label: "Ask / Make Task / Close and Archive",
          text: "“Ask” sends a question to the person's private chat with the bot; the reply shows on the card. “Make Task” makes a task linked to the elevator. “Close and Archive” removes the card without applying anything; the sender is not told.",
        },
        {
          label: "Resolved",
          text: "Confirms every status on the card at once, as the bot understood them, and tells the sender. If one can't be applied, nothing is applied.",
        },
      ],
      howTo: [
        {
          title: "How to handle a technician's message",
          steps: [
            "Open Servicing → Maintenance Queries.",
            "Read the card: messages, voice notes, photos.",
            "If the bot understood it right, click “Resolved” and confirm.",
            "If something is wrong, click that status, correct the day, reason, part or note, and click “Confirm”. Empty fields keep what the bot understood.",
          ],
          note: "A confirmed “Part needed” appears in Parts To Approve. “Back in service” ends the elevator's open stop. Visits, photos and notes go into the elevator's history. A spare part with no elevator (for the stock, say) becomes a request in Purchase Requests once confirmed.",
        },
        {
          title: "How to reject a suggestion",
          steps: ["Click the × on the status.", "Write the reason and confirm."],
          note: "The bot replies with your reason in the chat the message came from, so the whole group sees it.",
        },
        {
          title: "How to ask the technician or hand out the work",
          steps: [
            "Click “Ask”, choose the person (empty: whoever sent the report), write the question and click “Send”.",
            "Or click “Make Task”, check the title, assignee, due date and priority, and save. The person gets the task in the CRM and in Telegram.",
          ],
        },
        {
          title: "How to find an older report or photo",
          steps: [
            "Type an elevator code, a street or a technician's name in “Search reports” and click “Search”.",
            "For photos, open the “Photos and videos” tab and pick a day if needed.",
          ],
        },
      ],
      statuses: [
        {
          label: "Lift stopped",
          text: "The technician says the elevator is stopped. Confirming records the stop.",
        },
        {
          label: "Back in service",
          text: "The elevator works again. Confirming ends the open stop.",
        },
        { label: "Part needed", text: "Confirming creates a request in Parts To Approve." },
        {
          label: "Visit / Photo or file / Note",
          text: "Confirming writes the entry and its photos into the elevator's history.",
        },
        {
          label: "Button",
          text: "The technician chose this status with a button in Telegram, not in text.",
        },
        {
          label: "Not a lift",
          text: "The message names no elevator. Confirming records nothing; the sender is only told it was seen.",
        },
      ],
      mistakes: [
        {
          problem: "“Resolved” fails although most statuses are right.",
          fix: "One status can't be applied (for example “Back in service” with no open stop, or a part with no name). Correct or reject it on its own, then click “Resolved”.",
        },
        {
          problem: "The message “This elevator is already idle”.",
          fix: "The elevator already has a confirmed stop. Change it in Stops To Confirm, not from the message.",
        },
        {
          problem: "A card without an elevator code, marked “Not a lift”.",
          fix: "The technician didn't name the elevator. Ask with “Ask”, or remove the card with “Close and Archive”.",
        },
      ],
    },
  },
};
