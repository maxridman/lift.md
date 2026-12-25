import type { HelpArticle } from "../engine/article";

/** Installation > Installation Queries: installers' Telegram reports about projects (M5 phase 8, ADR-100). */
export const installationQueries: HelpArticle = {
  id: "installation-queries",
  section: "projects",
  routes: ["/projects/queries"],
  permissions: ["telegram.review.installation"],
  related: ["projects", "installation-materials", "servicing-queries", "tasks"],
  screenshots: ["overview", "card"],
  guides: [
    {
      id: "resolve-installation-query",
      howTo: 0,
      permissions: ["telegram.review.installation"],
      steps: [
        { textStep: 2, page: "/projects/queries", target: "queries.resolve" },
        { textStep: 2, page: "/projects/queries", target: "queries.resolve-yes" },
      ],
    },
    {
      id: "reject-installation-query",
      howTo: 1,
      permissions: ["telegram.review.installation"],
      steps: [
        { textStep: 0, page: "/projects/queries", target: "queries.reject" },
        { textStep: 1, page: "/projects/queries", target: "queries.reject-yes" },
      ],
    },
    {
      id: "ask-installer",
      howTo: 3,
      permissions: ["telegram.review.installation"],
      steps: [
        { textStep: 0, page: "/projects/queries", target: "queries.ask" },
        { textStep: 0, page: "/projects/queries", target: "ask-query.toUserId" },
        { textStep: 0, page: "/projects/queries", target: "ask-query.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Запросы монтажа",
      captions: [
        "Верх окна: график проблем, поиск, вкладки «Проблемы» и «Фото и видео» и выбор дня.",
        "Карточка запроса: сообщения монтажника, предложения бота в виде статусов и кнопки внизу.",
      ],
      purpose:
        "Сюда приходит всё, что монтажники пишут Telegram-боту в группе монтажа о проектах: текст, голосовые, фото. Бот превращает сообщение в предложения (нужна запчасть, ход работ, фото, заметка), а офис подтверждает их, чтобы записать в проект, или отклоняет с причиной. Отправитель получает ответ в любом случае.",
      access: [
        "Окно видят Начальник монтажа, Руководитель Проектов, Монтаж, Руководство, Администратор и Главный Администратор.",
        "Все, кто видит окно, могут подтверждать, отклонять, спрашивать и закрывать запросы.",
        "«Создать задачу» видят те, кто работает с задачами.",
      ],
      screen: [
        {
          label: "Запросы монтажа",
          text: "Заголовок окна. Страница обновляется сама, когда приходят новые сообщения.",
        },
        {
          label: "Проблемы во времени",
          text: "График отчётов с объектов из Telegram по дням, неделям, месяцам, кварталам или годам, чтобы видеть, когда проблемы накапливаются.",
        },
        {
          label: "Поиск по отчётам",
          text: "Ищет по номеру или названию проекта, имени монтажника или словам из сообщений, во всех отчётах, в том числе уже решённых. «Сбросить поиск» возвращает список.",
        },
        {
          label: "Проблемы / Фото и видео",
          text: "«Проблемы» показывает карточки на проверку, «Фото и видео» показывает все фото и видео, присланные боту, по дням.",
        },
        {
          label: "День",
          text: "«Все дни» или один день («Сегодня», «Вчера» или дата). Выбранный день действует и на поиск, и на фото.",
        },
        {
          label: "Карточка запроса",
          text: "Одна карточка на сообщение или визит: номер и название проекта (ссылка на проект), все сообщения по порядку, расшифровка голосовых, фото и видео, отправитель, чат и время. Ниже видны вопросы, заданные через «Спросить», и задачи по этому запросу.",
        },
        {
          label: "Статусы",
          text: "Предложения бота: «Нужна запчасть», «Ход работ», «Фото или файл», «Заметка». Метка «Блокирует запуск» или «Не блокирует» показывает ответ монтажника на вопрос бота. Нажмите на статус, чтобы исправить и подтвердить только его; × отклоняет его с причиной.",
        },
        {
          label: "Спросить / Создать задачу / Закрыть и в архив",
          text: "«Спросить» отправляет вопрос человеку в личный чат с ботом, его ответ появится на карточке. «Создать задачу» создаёт задачу по проекту. «Закрыть и в архив» убирает карточку без применения и снимает её блокировки запуска; отправителю не сообщается.",
        },
        {
          label: "Решено",
          text: "Подтверждает сразу все статусы карточки так, как их понял бот, и сообщает отправителю. Если хоть один нельзя применить, не применяется ничего.",
        },
      ],
      howTo: [
        {
          title: "Как разобрать сообщение монтажника",
          steps: [
            "Откройте «Монтаж» → «Запросы монтажа».",
            "Прочитайте карточку: сообщения, голосовые, фото.",
            "Если бот всё понял верно, нажмите «Решено» и подтвердите.",
            "Если что-то не так, нажмите на нужный статус, исправьте запчасть, количество или заметку и нажмите «Подтвердить». Пустые поля сохраняют то, что понял бот.",
          ],
          note: "Подтверждённая «Нужна запчасть» становится заявкой на закупку для этапа, на котором сейчас проект, и появляется в «Заявки На Материалы». «Ход работ», фото и заметки записываются в историю проекта.",
        },
        {
          title: "Как отклонить предложение",
          steps: ["Нажмите × на статусе.", "Напишите причину и подтвердите."],
          note: "Бот ответит с причиной в том чате, куда пришло сообщение, поэтому её увидит вся группа.",
        },
        {
          title: "Как работать с проблемами, которые мешают запуску",
          steps: [
            "Когда монтажник пишет о нужной запчасти или проблеме, бот спрашивает его, мешает ли это запуску лифта.",
            "Если он ответил «Да», статус получает метку «Блокирует запуск», а проблема появляется на странице проекта в карточке «Блокировки запуска».",
            "Когда проблема устранена, нажмите «Решено» в этой карточке на странице проекта.",
          ],
        },
        {
          title: "Как уточнить у монтажника или поручить работу",
          steps: [
            "Нажмите «Спросить», выберите человека (пусто: тот, кто прислал сообщение), напишите вопрос и нажмите «Отправить».",
            "Или нажмите «Создать задачу», проверьте название, исполнителя, срок и приоритет и сохраните. Человек получит задачу в CRM и в Telegram.",
          ],
        },
      ],
      statuses: [
        {
          label: "Нужна запчасть",
          text: "Монтажнику чего-то не хватает. Подтверждение создаёт заявку в «Заявки На Материалы».",
        },
        {
          label: "Ход работ / Фото или файл / Заметка",
          text: "Подтверждение записывает текст и фото в историю проекта.",
        },
        {
          label: "Блокирует запуск",
          text: "Монтажник ответил боту, что это мешает запуску лифта.",
        },
        { label: "Не блокирует", text: "Монтажник ответил, что запуску это не мешает." },
        { label: "Кнопка", text: "Монтажник выбрал этот статус кнопкой в Telegram, а не текстом." },
      ],
      mistakes: [
        {
          problem: "«Решено» не срабатывает, хотя большинство статусов верны.",
          fix: "Один из статусов нельзя применить к проекту (например, запчасть без названия). Исправьте или отклоните его по отдельности, потом нажмите «Решено».",
        },
        {
          problem: "Вместо проекта на карточке написано «Не лифт».",
          fix: "Монтажник не указал проект. Спросите его через «Спросить» или закройте карточку через «Закрыть и в архив».",
        },
      ],
    },
    ro: {
      title: "Cereri Instalare",
      captions: [
        "Partea de sus: graficul problemelor, căutarea, filele „Probleme” și „Foto și video” și alegerea zilei.",
        "Cardul unei cereri: mesajele montatorului, sugestiile botului ca stări și butoanele de jos.",
      ],
      purpose:
        "Aici ajunge tot ce scriu montatorii botului Telegram, în grupul de montaj, despre proiecte: text, mesaje vocale, fotografii. Botul transformă mesajul în sugestii (piesă necesară, progres, foto, notă), iar biroul le confirmă pentru a le înregistra la proiect sau le respinge cu un motiv. Expeditorul este anunțat în ambele cazuri.",
      access: [
        "Fereastra o văd Șef Montaj, Manager De Proiect, Montaj, Conducere, Administrator și Administrator Global.",
        "Toți cei care văd fereastra pot confirma, respinge, întreba și închide cereri.",
        "„Creează sarcină” o văd cei care lucrează cu sarcini.",
      ],
      screen: [
        {
          label: "Cereri Instalare",
          text: "Titlul ferestrei. Pagina se actualizează singură când sosesc mesaje noi.",
        },
        {
          label: "Probleme în timp",
          text: "Graficul rapoartelor din teren venite prin Telegram pe zi, săptămână, lună, trimestru sau an, ca să vedeți când se adună problemele.",
        },
        {
          label: "Caută rapoarte",
          text: "Caută după numărul sau titlul proiectului, numele montatorului sau cuvinte din mesaje, în toate rapoartele, inclusiv cele rezolvate. „Șterge căutarea” revine la listă.",
        },
        {
          label: "Probleme / Foto și video",
          text: "„Probleme” arată cardurile de verificat, „Foto și video” arată toate fotografiile și videoclipurile trimise botului, pe zile.",
        },
        {
          label: "Zi",
          text: "„Toate zilele” sau o singură zi („Azi”, „Ieri” sau o dată). Ziua aleasă se aplică și căutării, și fotografiilor.",
        },
        {
          label: "Cardul cererii",
          text: "Un card pe mesaj sau vizită: numărul și titlul proiectului (link spre proiect), toate mesajele în ordine, transcrierea mesajelor vocale, fotografii și video, expeditorul, chatul și ora. Dedesubt se văd întrebările puse cu „Întreabă” și sarcinile din această cerere.",
        },
        {
          label: "Stări",
          text: "Sugestiile botului: „Piesă necesară”, „Progres”, „Foto sau fișier”, „Notă”. Eticheta „Blochează lansarea” sau „Nu blochează” arată răspunsul montatorului la întrebarea botului. Apăsați o stare pentru a o corecta și confirma doar pe ea; × o respinge cu un motiv.",
        },
        {
          label: "Întreabă / Creează sarcină / Închide și arhivează",
          text: "„Întreabă” trimite o întrebare în chatul privat al persoanei cu botul; răspunsul apare pe card. „Creează sarcină” face o sarcină legată de proiect. „Închide și arhivează” scoate cardul fără să aplice nimic și îi șterge blocajele lansării; expeditorul nu este anunțat.",
        },
        {
          label: "Rezolvat",
          text: "Confirmă dintr-odată toate stările cardului așa cum le-a înțeles botul și anunță expeditorul. Dacă una nu se poate aplica, nu se aplică nimic.",
        },
      ],
      howTo: [
        {
          title: "Cum rezolvați mesajul unui montator",
          steps: [
            "Deschideți Montaj → Cereri Instalare.",
            "Citiți cardul: mesajele, mesajele vocale, fotografiile.",
            "Dacă botul a înțeles corect, apăsați „Rezolvat” și confirmați.",
            "Dacă ceva nu e bine, apăsați starea respectivă, corectați piesa, cantitatea sau nota și apăsați „Confirmă”. Câmpurile goale păstrează ce a înțeles botul.",
          ],
          note: "„Piesă necesară” confirmată devine o cerere de achiziție pentru etapa curentă a proiectului și apare în Cereri De Materiale. „Progres”, fotografiile și notele intră în istoricul proiectului.",
        },
        {
          title: "Cum respingeți o sugestie",
          steps: ["Apăsați × pe stare.", "Scrieți motivul și confirmați."],
          note: "Botul răspunde cu motivul în chatul unde a venit mesajul, deci îl vede tot grupul.",
        },
        {
          title: "Cum lucrați cu problemele care opresc lansarea",
          steps: [
            "Când montatorul scrie despre o piesă necesară sau o problemă, botul îl întreabă dacă asta oprește lansarea ascensorului.",
            "Dacă a răspuns „Da”, starea primește eticheta „Blochează lansarea”, iar problema apare pe pagina proiectului, în cardul „Blocaje la lansare”.",
            "Când problema e rezolvată, apăsați „Rezolvat” în acel card de pe pagina proiectului.",
          ],
        },
        {
          title: "Cum întrebați montatorul sau dați o sarcină",
          steps: [
            "Apăsați „Întreabă”, alegeți persoana (gol: cel care a trimis mesajul), scrieți întrebarea și apăsați „Trimite”.",
            "Sau apăsați „Creează sarcină”, verificați titlul, persoana, termenul și prioritatea și salvați. Persoana primește sarcina în CRM și în Telegram.",
          ],
        },
      ],
      statuses: [
        {
          label: "Piesă necesară",
          text: "Montatorului îi lipsește ceva. Confirmarea creează o cerere în Cereri De Materiale.",
        },
        {
          label: "Progres / Foto sau fișier / Notă",
          text: "Confirmarea înregistrează textul și fotografiile în istoricul proiectului.",
        },
        {
          label: "Blochează lansarea",
          text: "Montatorul i-a răspuns botului că asta oprește lansarea ascensorului.",
        },
        { label: "Nu blochează", text: "Montatorul a răspuns că asta nu oprește lansarea." },
        { label: "Buton", text: "Montatorul a ales starea cu un buton în Telegram, nu prin text." },
      ],
      mistakes: [
        {
          problem: "„Rezolvat” nu funcționează, deși majoritatea stărilor sunt corecte.",
          fix: "Una dintre stări nu se poate aplica la proiect (de exemplu, o piesă fără denumire). Corectați-o sau respingeți-o separat, apoi apăsați „Rezolvat”.",
        },
        {
          problem: "În locul proiectului, cardul arată „Nu e un ascensor”.",
          fix: "Montatorul nu a numit proiectul. Întrebați-l cu „Întreabă” sau închideți cardul cu „Închide și arhivează”.",
        },
      ],
    },
    en: {
      title: "Installation Queries",
      captions: [
        "The top of the window: the problems chart, the search, the Problems and Photos and videos tabs and the day choice.",
        "A query card: the installer's messages, the bot's suggestions as statuses and the buttons at the bottom.",
      ],
      purpose:
        "Everything installers write to the Telegram bot in the installation group about projects lands here: text, voice notes, photos. The bot turns each message into suggestions (part needed, progress, photo, note), and the office confirms them to record them on the project, or rejects them with a reason. The sender is told either way.",
      access: [
        "The Head Of Installation, Project Managers, Installation, Management, Administrators and the Global Admin see it.",
        "Everyone who sees the window may confirm, reject, ask and close queries.",
        "Make Task shows for those who work with tasks.",
      ],
      screen: [
        {
          label: "Installation Queries",
          text: "The window's title. The page refreshes by itself when new messages arrive.",
        },
        {
          label: "Problems over time",
          text: "A chart of field reports sent through Telegram by day, week, month, quarter or year, to see when problems pile up.",
        },
        {
          label: "Search reports",
          text: "Searches the project number or title, the installer's name or words from the messages, in every report, solved ones too. “Clear search” goes back to the list.",
        },
        {
          label: "Problems / Photos and videos",
          text: "Problems shows the cards to review; Photos and videos shows every photo and video sent to the bot, by day.",
        },
        {
          label: "Day",
          text: "“All days” or one day (Today, Yesterday or a date). The chosen day also applies to the search and the photos.",
        },
        {
          label: "Query card",
          text: "One card per message or visit: the project number and title (a link to the project), every message in order, voice note transcripts, photos and videos, the sender, the chat and the time. Below are the questions asked with Ask and the tasks from this query.",
        },
        {
          label: "Statuses",
          text: "The bot's suggestions: Part needed, Progress, Photo or file, Note. The Blocks launch or Doesn't block label shows the installer's answer to the bot's question. Click a status to correct and confirm just that one; × rejects it with a reason.",
        },
        {
          label: "Ask / Make Task / Close and Archive",
          text: "Ask sends a question to the person's private chat with the bot; their reply shows on the card. Make Task creates a task about the project. Close and Archive takes the card away without applying anything and clears its launch blockers; the sender is not told.",
        },
        {
          label: "Resolved",
          text: "Confirms all the card's statuses at once, as the bot understood them, and tells the sender. If any one can't be applied, nothing is applied.",
        },
      ],
      howTo: [
        {
          title: "How to handle an installer's message",
          steps: [
            "Open Installation > Installation Queries.",
            "Read the card: messages, voice notes, photos.",
            "If the bot got it right, click “Resolved” and confirm.",
            "If something is wrong, click that status, correct the part, quantity or note and click “Confirm”. Empty fields keep what the bot understood.",
          ],
          note: "A confirmed Part needed becomes a purchase request for the project's current stage and shows in Material Requests. Progress, photos and notes go into the project's history.",
        },
        {
          title: "How to reject a suggestion",
          steps: ["Click the × on the status.", "Write the reason and confirm."],
          note: "The bot replies with the reason in the chat the message came from, so the whole group sees it.",
        },
        {
          title: "How to handle problems that stop the launch",
          steps: [
            "When an installer writes about a missing part or a problem, the bot asks them whether it stops the elevator's launch.",
            "If they answer yes, the status gets the Blocks launch label and the problem shows on the project's page in the Launch Blockers card.",
            "Once the problem is fixed, click “Solved” in that card on the project's page.",
          ],
        },
        {
          title: "How to ask the installer or hand out work",
          steps: [
            "Click “Ask”, pick the person (empty: whoever sent the message), write the question and click “Send”.",
            "Or click “Make Task”, check the title, assignee, due date and priority and save. The person gets the task in the CRM and in Telegram.",
          ],
        },
      ],
      statuses: [
        {
          label: "Part needed",
          text: "The installer is missing something. Confirming creates a request in Material Requests.",
        },
        {
          label: "Progress / Photo or file / Note",
          text: "Confirming records the text and photos in the project's history.",
        },
        {
          label: "Blocks launch",
          text: "The installer told the bot it stops the elevator's launch.",
        },
        { label: "Doesn't block", text: "The installer said it does not stop the launch." },
        {
          label: "Button",
          text: "The installer picked this status with a Telegram button, not in text.",
        },
      ],
      mistakes: [
        {
          problem: "“Resolved” fails although most statuses are right.",
          fix: "One status can't be applied to the project (a part with no name, for example). Correct or reject it on its own, then click “Resolved”.",
        },
        {
          problem: "The card shows “Not a lift” instead of a project.",
          fix: "The installer did not name a project. Ask them with “Ask”, or close the card with “Close and Archive”.",
        },
      ],
    },
  },
};
