import type { HelpArticle } from "../engine/article";

/** Servicing > Stops To Confirm: reported stops and the elevators stopped now (ADR-100). */
export const stops: HelpArticle = {
  id: "stops",
  section: "servicing",
  routes: ["/servicing/idle-periods"],
  permissions: ["servicing.read"],
  related: ["elevator-board", "servicing-queries", "billing-periods", "phone"],
  screenshots: ["queues"],
  guides: [
    {
      id: "confirm-stop",
      howTo: 0,
      permissions: ["servicing.idle.confirm"],
      steps: [
        { textStep: 0, page: "/servicing/idle-periods" },
        { textStep: 1, page: "/servicing/idle-periods", target: "stops.queue" },
        { textStep: 2, page: "/servicing/idle-periods", target: "stops.state" },
        { textStep: 3, page: "/servicing/idle-periods", target: "stops.confirm" },
        { textStep: 3, page: "/servicing/idle-periods", target: "stops.confirm-yes" },
      ],
    },
    {
      id: "back-in-service",
      howTo: 2,
      permissions: ["servicing.idle.confirm", "servicing.idle.write"],
      steps: [
        { textStep: 0, page: "/servicing/idle-periods", target: "stops.back" },
        { textStep: 1, page: "/servicing/idle-periods", target: "servicing-queue-back.returnedOn" },
        { textStep: 2, page: "/servicing/idle-periods", target: "servicing-queue-back.submit" },
      ],
    },
    {
      id: "reject-stop",
      howTo: 1,
      permissions: ["servicing.idle.confirm"],
      steps: [
        { textStep: 0, page: "/servicing/idle-periods", target: "stops.reject" },
        { textStep: 1, page: "/servicing/idle-periods", target: "stops.reject-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Простои На Подтверждение",
      captions: [
        "Слева простои, о которых сообщили техники, справа лифты, которые стоят сейчас, с выбором «Сломан» или «Не работает».",
      ],
      purpose:
        "Здесь Руководитель Обслуживания проверяет остановки лифтов, о которых сообщили техники с телефона или через Telegram, и видит все лифты, которые стоят прямо сейчас. Абонентскую плату меняют только подтверждённые простои, поэтому до подтверждения в акт ничего не попадает.",
      access: [
        "Видят все, у кого есть доступ к разделу «Обслуживание»: Руководитель Обслуживания, Техник, Бухгалтерия, Руководство, Монтаж, Начальник монтажа и Главный Администратор.",
        "Подтверждать и отклонять простои, выбирать «Сломан» или «Не работает» и отмечать «Снова работает» могут только Руководитель Обслуживания и Главный Администратор. Остальные видят окно только для чтения.",
      ],
      screen: [
        {
          label: "Простои на подтверждение",
          text: "Заголовок окна. Под ним напоминание: абонплату меняют только подтверждённые простои.",
        },
        {
          label: "На Подтверждение",
          text: "Остановки, о которых сообщили техники, самые старые сверху. Число рядом с заголовком показывает, сколько их ждёт.",
        },
        {
          label: "Подтвердить / Отклонить",
          text: "«Подтвердить» принимает простой, и он начинает влиять на акт. «Отклонить» просит причину: сообщение техника остаётся в истории как отклонённое.",
        },
        {
          label: "Остановлены Сейчас",
          text: "Подтверждённые простои, которые уже начались и ещё не закончились. Сюда ведёт ссылка со страницы «Главная».",
        },
        {
          label: "Строка простоя",
          text: "Код лифта (ссылка на его карточку в Реестре), адрес и клиент, причина, даты «с – по» (или «Всё ещё стоит»), заметка техника и когда о простое сообщили.",
        },
        {
          label: "Сломан · не выставляется / Не работает · выставляется",
          text: "Решает, вычитаются ли дни простоя из абонплаты. «Сломан» вычитает дни, «Не работает» выставляет месяц полностью (например, при отключении электричества). По умолчанию выбор следует причине: «Поломка» и «Ожидание Запчастей» означают «Сломан». Это тип простоя, а не статус лифта. Выбор сохраняется сразу при нажатии. Он есть и у простоев в «Остановлены Сейчас»: тогда черновики актов открытых месяцев отмечаются для повторного формирования, а утверждённые акты получают отметку «Данные Изменились». Если простой начался в закрытом месяце, выбор изменить нельзя.",
        },
        {
          label: "Снова работает",
          text: "Отмечает, что лифт снова работает. В форме укажите дату «Снова работает с»: простой заканчивается накануне этой даты, и черновик акта за тот месяц отмечается для повторного формирования.",
        },
      ],
      howTo: [
        {
          title: "Как подтвердить простой, о котором сообщил техник",
          steps: [
            "Откройте «Обслуживание» → «Простои На Подтверждение».",
            "В колонке «На Подтверждение» проверьте лифт, причину, даты и заметку. Если нужно, откройте карточку лифта по его коду.",
            "Выберите «Сломан · не выставляется» или «Не работает · выставляется»: выбор сохраняется сразу.",
            "Нажмите «Подтвердить» и ещё раз «Подтвердить» в окне вопроса.",
          ],
          note: "Подтверждённый простой, который уже начался и не закончился, переходит в колонку «Остановлены Сейчас».",
        },
        {
          title: "Как отклонить ошибочное сообщение",
          steps: [
            "Найдите простой в колонке «На Подтверждение» и нажмите «Отклонить».",
            "Напишите причину и подтвердите. Простой не попадёт в акт.",
          ],
        },
        {
          title: "Как отметить, что лифт снова работает",
          steps: [
            "Найдите лифт в колонке «Остановлены Сейчас» и нажмите «Снова работает».",
            "Проверьте дату «Снова работает с» (по умолчанию сегодня) и при желании добавьте заметку.",
            "Сохраните: лифт уходит из колонки (при будущей дате остаётся в ней до этой даты), а черновик акта за тот месяц отмечается для повторного формирования.",
          ],
          note: "Дата должна быть позже начала простоя. Руководитель Обслуживания может указать и будущую дату, если ремонт запланирован. Если плановая дата возврата ещё не наступила, новая дата должна быть раньше неё и переносит возврат. Простой, дата возврата которого уже наступила, отметить нельзя, как и дату в закрытом месяце.",
        },
      ],
      statuses: [
        {
          label: "На Подтверждение",
          text: "Техник сообщил о простое, Руководитель Обслуживания его ещё не проверил. На акт он пока не влияет.",
        },
        {
          label: "Остановлены Сейчас",
          text: "Простой подтверждён, начался и ещё не закончился.",
        },
        {
          label: "Абонплата не меняется",
          text: "Видно тем, кто смотрит окно только для чтения: дни этого простоя выставляются клиенту полностью.",
        },
      ],
      mistakes: [
        {
          problem:
            "Нет кнопок «Подтвердить», «Отклонить» и «Снова работает», а вверху написано, что вы только видите простои.",
          fix: "Подтверждают простои только Руководитель Обслуживания и Главный Администратор. Попросите одного из них.",
        },
        {
          problem: "Сообщение «Этот месяц закрыт для выставления счетов».",
          fix: "Месяц простоя уже закрыт, и его нельзя менять. Изменения возможны только с первого открытого месяца; если нужно исправить закрытый месяц, обратитесь к бухгалтерии.",
        },
        {
          problem: "Лифт стоит, но его нет в «Остановлены Сейчас».",
          fix: "Там только подтверждённые простои. Проверьте колонку «На Подтверждение» или отметьте остановку на «Панели Лифтов».",
        },
      ],
    },
    ro: {
      title: "Opriri De Confirmat",
      captions: [
        "În stânga opririle raportate de tehnicieni, în dreapta ascensoarele oprite acum, cu alegerea „Defect” sau „Scos din funcțiune”.",
      ],
      purpose:
        "Aici Șef Deservire verifică opririle de ascensoare raportate de tehnicieni de pe telefon sau prin Telegram și vede toate ascensoarele care stau chiar acum. Taxa lunară o schimbă doar opririle confirmate, deci până la confirmare nimic nu ajunge în act.",
      access: [
        "O văd toți cei care au acces la secțiunea Deservire: Șef Deservire, Tehnician, Contabilitate, Conducere, Montaj, Șef Montaj și Administrator Global.",
        "Confirmarea și respingerea opririlor, alegerea „Defect” sau „Scos din funcțiune” și „Repus în funcțiune” sunt doar pentru Șef Deservire și Administrator Global. Ceilalți văd fereastra doar pentru citire.",
      ],
      screen: [
        {
          label: "Opriri de confirmat",
          text: "Titlul ferestrei. Sub el, amintirea: doar opririle confirmate schimbă taxa lunară.",
        },
        {
          label: "De Confirmat",
          text: "Opririle raportate de tehnicieni, cele mai vechi sus. Numărul de lângă titlu arată câte așteaptă.",
        },
        {
          label: "Confirmă / Respinge",
          text: "„Confirmă” acceptă oprirea, care începe să conteze în act. „Respinge” cere un motiv: raportul tehnicianului rămâne în istoric ca respins.",
        },
        {
          label: "Oprite Acum",
          text: "Opririle confirmate care au început și nu s-au încheiat. Aici duce linkul de pe pagina Acasă.",
        },
        {
          label: "Rândul opririi",
          text: "Codul ascensorului (link spre fișa lui din Registru), adresa și clientul, motivul, datele „de la – până la” (sau „Încă oprit”), nota tehnicianului și când a fost raportată.",
        },
        {
          label: "Defect · nu se facturează / Scos din funcțiune · se facturează",
          text: "Decide dacă zilele opririi se scad din taxă. „Defect” le scade, „Scos din funcțiune” facturează luna integral (de exemplu, la o lipsă de curent). Implicit alegerea urmează motivul: „Defecțiune” și „Așteptare Piese” înseamnă „Defect”. Acesta este tipul opririi, nu starea ascensorului. Alegerea se salvează imediat la apăsare. O au și opririle din „Oprite Acum”: atunci ciornele actelor din lunile deschise se marchează de generat din nou, iar actele aprobate primesc eticheta „Date Schimbate”. Dacă oprirea a început într-o lună închisă, alegerea nu se mai poate schimba.",
        },
        {
          label: "Repus în funcțiune",
          text: "Marchează că ascensorul merge din nou. În formular dați data „Repus în funcțiune la”: oprirea se încheie în ziua dinaintea ei, iar ciorna actului pe luna respectivă se marchează de generat din nou.",
        },
      ],
      howTo: [
        {
          title: "Cum confirmați o oprire raportată de tehnician",
          steps: [
            "Deschideți Deservire → Opriri De Confirmat.",
            "În coloana „De Confirmat” verificați ascensorul, motivul, datele și nota. La nevoie deschideți fișa ascensorului din codul lui.",
            "Alegeți „Defect · nu se facturează” sau „Scos din funcțiune · se facturează”: alegerea se salvează imediat.",
            "Apăsați „Confirmă”, apoi din nou „Confirmă” în fereastra de întrebare.",
          ],
          note: "O oprire confirmată care a început și nu s-a încheiat trece în coloana „Oprite Acum”.",
        },
        {
          title: "Cum respingeți un raport greșit",
          steps: [
            "Găsiți oprirea în coloana „De Confirmat” și apăsați „Respinge”.",
            "Scrieți motivul și confirmați. Oprirea nu ajunge în act.",
          ],
        },
        {
          title: "Cum marcați că ascensorul merge din nou",
          steps: [
            "Găsiți ascensorul în coloana „Oprite Acum” și apăsați „Repus în funcțiune”.",
            "Verificați data „Repus în funcțiune la” (implicit azi) și adăugați o notă dacă vreți.",
            "Salvați: ascensorul iese din coloană (la o dată viitoare rămâne în ea până atunci), iar ciorna actului pe luna respectivă se marchează de generat din nou.",
          ],
          note: "Data trebuie să fie după începutul opririi. Șef Deservire poate da și o dată viitoare, când reparația este planificată. Dacă data planificată de repunere nu a venit încă, data nouă trebuie să fie înaintea ei și mută repunerea. O oprire a cărei dată de repunere a venit deja nu se mai poate marca, și nici o dată dintr-o lună închisă.",
        },
      ],
      statuses: [
        {
          label: "De Confirmat",
          text: "Tehnicianul a raportat oprirea, iar Șef Deservire nu a verificat-o încă. Încă nu contează în act.",
        },
        {
          label: "Oprite Acum",
          text: "Oprirea este confirmată, a început și nu s-a încheiat.",
        },
        {
          label: "Taxa nu se schimbă",
          text: "Se vede pentru cine are fereastra doar pentru citire: zilele acestei opriri se facturează clientului integral.",
        },
      ],
      mistakes: [
        {
          problem:
            "Lipsesc butoanele „Confirmă”, „Respinge” și „Repus în funcțiune”, iar sus scrie că doar puteți vedea opririle.",
          fix: "Opririle le confirmă doar Șef Deservire și Administrator Global. Rugați-l pe unul dintre ei.",
        },
        {
          problem: "Mesajul „Luna este închisă pentru facturare”.",
          fix: "Luna opririi este deja închisă și nu se mai poate schimba. Schimbările pot începe doar din prima lună deschisă; pentru o corectare a lunii închise, adresați-vă contabilității.",
        },
        {
          problem: "Ascensorul stă, dar nu este în „Oprite Acum”.",
          fix: "Acolo sunt doar opririle confirmate. Verificați coloana „De Confirmat” sau marcați oprirea pe Panoul Ascensoarelor.",
        },
      ],
    },
    en: {
      title: "Stops To Confirm",
      captions: [
        "On the left the stops technicians reported, on the right the elevators stopped now, with the Broken or Out of Service choice.",
      ],
      purpose:
        "Here the Head Of Servicing checks the elevator stops technicians reported from the phone or through Telegram, and sees every elevator that is stopped right now. Only confirmed stops change the monthly fee, so nothing reaches the statement before it is confirmed.",
      access: [
        "Everyone with access to Servicing sees it: Head Of Servicing, Technician, Accounting, Management, Installation, Head Of Installation and Global Admin.",
        "Only the Head Of Servicing and the Global Admin may confirm and reject stops, choose Broken or Out of Service, and mark an elevator back in service. Everyone else sees the window read-only.",
      ],
      screen: [
        {
          label: "Stops to confirm",
          text: "The window's title. Under it, a reminder: only confirmed stops change the monthly fee.",
        },
        {
          label: "To Confirm",
          text: "Stops reported by technicians, oldest first. The number next to the heading shows how many are waiting.",
        },
        {
          label: "Confirm / Reject",
          text: "“Confirm” accepts the stop, and it starts to count on the statement. “Reject” asks for a reason: the technician's report stays in the history as rejected.",
        },
        {
          label: "Stopped Now",
          text: "Confirmed stops that have begun and not ended. The link on the Home page leads here.",
        },
        {
          label: "Stop row",
          text: "The elevator code (a link to its Register card), address and client, the reason, the dates “from – to” (or “Still stopped”), the technician's note and when the stop was reported.",
        },
        {
          label: "Broken · not billed / Out of Service · billed",
          text: "Decides whether the stopped days come off the fee. “Broken” takes them off; “Out of Service” bills the month in full (a power cut, for example). By default the choice follows the reason: “Breakdown” and “Awaiting Parts” mean Broken. This is the stop's type, not the elevator's status. The choice is saved as soon as you click it. Stops under “Stopped Now” have it too: there, the draft statements of open months are marked to generate again, and approved statements show “Inputs Changed”. If the stop began in a closed month, the choice can't change.",
        },
        {
          label: "Back in service",
          text: "Marks the elevator as working again. In the form give the “Back in service on” date: the stop ends the day before it, and that month's draft statement is marked to generate again.",
        },
      ],
      howTo: [
        {
          title: "How to confirm a stop a technician reported",
          steps: [
            "Open Servicing → Stops To Confirm.",
            "In the “To Confirm” column check the elevator, the reason, the dates and the note. Open the elevator's card from its code if you need to.",
            "Choose “Broken · not billed” or “Out of Service · billed”: the choice is saved at once.",
            "Click “Confirm”, then “Confirm” again in the question box.",
          ],
          note: "A confirmed stop that has begun and not ended moves to the “Stopped Now” column.",
        },
        {
          title: "How to reject a wrong report",
          steps: [
            "Find the stop in the “To Confirm” column and click “Reject”.",
            "Write the reason and confirm. The stop does not reach the statement.",
          ],
        },
        {
          title: "How to mark an elevator back in service",
          steps: [
            "Find the elevator in the “Stopped Now” column and click “Back in service”.",
            "Check the “Back in service on” date (today by default) and add a note if you want.",
            "Save: the elevator leaves the column (with a future date it stays there until that day), and that month's draft statement is marked to generate again.",
          ],
          note: "The date must be after the stop's start. The Head Of Servicing may also give a future date when the repair is planned. If a planned return has not come yet, the new date must be before it and moves the return earlier. A stop whose return day has already come can't be marked, nor can a date in a closed month.",
        },
      ],
      statuses: [
        {
          label: "To Confirm",
          text: "A technician reported the stop, and the Head Of Servicing has not checked it yet. It does not count on the statement yet.",
        },
        {
          label: "Stopped Now",
          text: "The stop is confirmed, has begun and has not ended.",
        },
        {
          label: "Fee unchanged",
          text: "Shown to read-only readers: this stop's days are billed to the client in full.",
        },
      ],
      mistakes: [
        {
          problem:
            "There are no “Confirm”, “Reject” and “Back in service” buttons, and a note at the top says you can only see the stops.",
          fix: "Only the Head Of Servicing and the Global Admin confirm stops. Ask one of them.",
        },
        {
          problem: "The message “That month is closed for billing”.",
          fix: "The stop's month is already closed and can't change. Changes can only start from the first open month; for a correction of the closed month, ask Accounting.",
        },
        {
          problem: "An elevator is stopped but is not in “Stopped Now”.",
          fix: "Only confirmed stops are there. Check the “To Confirm” column, or record the stop on the Elevator Board.",
        },
      ],
    },
  },
};
