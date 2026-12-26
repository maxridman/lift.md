import type { HelpArticle } from "../engine/article";

/** Servicing > Elevator Board (ADR-077). */
export const elevatorBoard: HelpArticle = {
  id: "elevator-board",
  section: "servicing",
  routes: ["/servicing/board"],
  permissions: ["servicing.read"],
  screenshots: ["board", "card"],
  guides: [
    {
      id: "set-out-of-service",
      howTo: 0,
      permissions: ["servicing.idle.write"],
      steps: [
        { textStep: 0, page: "/servicing/board", target: "board.elevator" },
        { textStep: 1, page: "/servicing/board", target: "board.out" },
        { textStep: 2, page: "/servicing/board", target: "board-out.reason" },
        { textStep: 3, page: "/servicing/board", target: "board-out.submit" },
      ],
    },
    {
      id: "put-back-in-service",
      howTo: 1,
      permissions: ["servicing.idle.write"],
      steps: [
        { textStep: 0, page: "/servicing/board", target: "board.elevator" },
        { textStep: 1, page: "/servicing/board", target: "board.back" },
        { textStep: 1, page: "/servicing/board", target: "board-back.returnedOn" },
        { textStep: 1, page: "/servicing/board", target: "board-back.submit" },
      ],
    },
    {
      id: "confirm-reported-stop",
      howTo: 2,
      permissions: ["servicing.idle.confirm"],
      steps: [
        { textStep: 0, page: "/servicing/board", target: "board.to-confirm" },
        { textStep: 1, page: "/servicing/board", target: "board.elevator" },
        { textStep: 2, page: "/servicing/board", target: "board.confirm" },
      ],
    },
    {
      id: "stop-billing-choice",
      howTo: 3,
      permissions: ["servicing.idle.confirm"],
      steps: [
        { textStep: 0, page: "/servicing/board", target: "board.elevator" },
        { textStep: 1, page: "/servicing/board", target: "stops.state" },
      ],
    },
    {
      id: "add-past-stop",
      howTo: 4,
      permissions: ["servicing.idle.write"],
      steps: [
        { textStep: 0, page: "/servicing/board", target: "board.elevator" },
        { textStep: 1, page: "/servicing/board", target: "board.add" },
        { textStep: 1, page: "/servicing/board", target: "board-add.from" },
        { textStep: 1, page: "/servicing/board", target: "board-add.until" },
        { textStep: 1, page: "/servicing/board", target: "board-add.reason" },
        { textStep: 2, page: "/servicing/board", target: "board-add.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Панель Лифтов",
      captions: [
        "Список лифтов с фильтром «Сломан»: у каждого лифта видны состояние, причина и полоса дней.",
        "Карточка лифта: простои месяца, выбор «Сломан» или «Не работает» и кнопки внизу.",
      ],
      purpose:
        "Здесь видны все лифты по договорам обслуживания: какие работают, какие стоят и сколько дней простоя в выбранном месяце. По этой панели начальник службы обслуживания решает, какие дни простоя вычесть из абонентской платы.",
      access: [
        "Видят все, у кого есть доступ к разделу «Обслуживание» (служба обслуживания, руководство, бухгалтерия, администраторы).",
        "Останавливать лифт, возвращать его в работу и добавлять периоды простоя может служба обслуживания.",
        "Подтверждать или отклонять простои и решать, вычитать ли дни из счёта, может начальник службы обслуживания.",
        "Если кнопок нет, вы видите панель только для просмотра.",
      ],
      screen: [
        {
          label: "Список / Панель",
          text: "Два вида одной и той же информации. Список удобен для работы, панель с плитками даёт общую картину. По умолчанию открывается список.",
        },
        {
          label: "Фильтр состояния",
          text: "Все Лифты, Работают, Сломан, Не работает, На Подтверждение. Нажмите, чтобы оставить только лифты в этом состоянии.",
        },
        { label: "Поиск", text: "Ищет по клиенту, адресу или коду лифта." },
        {
          label: "Группировка",
          text: "«Клиент и адрес» собирает лифты каждого клиента вместе, «Только адрес» группирует по зданиям.",
        },
        { label: "Населённый пункт", text: "Оставляет лифты одного города или села." },
        {
          label: "Месяц",
          text: "Месяц, за который показаны дни простоя. Можно выбрать текущий и 11 предыдущих.",
        },
        {
          label: "Полоса дней",
          text: "Каждая клетка — день месяца. Зелёный: лифт работал. Красный: лифт стоял, день вычтен из счёта. Жёлтый: лифт стоял, но день в счёте (например, нет электричества или простой ещё не подтверждён). Серый: день ещё не наступил. Наведите на день, чтобы увидеть причину.",
        },
        {
          label: "Строка или плитка лифта",
          text: "Показывает код, состояние, причину и с какого дня лифт стоит. Нажмите, чтобы открыть карточку лифта справа.",
        },
        {
          label: "Карточка лифта",
          text: "Все простои месяца с датами, кнопки Подтвердить и Отклонить, выбор «Сломан» или «Не работает» для каждого простоя, а внизу кнопки Добавить Период, Лифт Работает и Остановить Лифт.",
        },
      ],
      howTo: [
        {
          title: "Как остановить лифт",
          steps: [
            "Найдите лифт поиском или фильтром и нажмите на него.",
            "В карточке нажмите «Остановить Лифт».",
            "Выберите причину. Причина сама предлагает, вычитать ли дни из счёта: поломка вычитается, а отключение электричества, например, нет.",
            "Сохраните. Лифт станет красным (Сломан) или оранжевым (Не работает).",
          ],
        },
        {
          title: "Как вернуть лифт в работу",
          steps: [
            "Откройте карточку остановленного лифта.",
            "Нажмите «Лифт Работает» и укажите дату, с которой он снова работает.",
            "Лифт станет зелёным, а простой закроется этой датой.",
          ],
        },
        {
          title: "Как подтвердить простой, о котором сообщил техник",
          steps: [
            "Нажмите фильтр «На Подтверждение»: останутся лифты, которые техники остановили через Telegram или телефон.",
            "Откройте лифт и проверьте даты и причину.",
            "Нажмите «Подтвердить», если всё верно, или «Отклонить» и напишите почему.",
          ],
          note: "Только подтверждённые простои влияют на акт выполненных работ.",
        },
        {
          title: "Как решить, вычитать ли дни простоя из счёта",
          steps: [
            "Откройте лифт и найдите нужный простой в списке.",
            "Выберите «Сломан», чтобы дни вычлись из абонентской платы, или «Не работает», чтобы дни остались в счёте.",
            "Полоса дней сразу покажет результат: красные дни вычтены, жёлтые остаются в счёте. Неподтверждённый простой остаётся жёлтым, пока его не подтвердят.",
          ],
          note: "Сумма вычета считается пропорционально: месячная плата / дней в месяце × дни простоя.",
        },
        {
          title: "Как добавить прошедший простой",
          steps: [
            "Выберите нужный месяц и откройте лифт.",
            "Нажмите «Добавить Период», укажите начало, дату возврата в работу и причину.",
            "Сохраните: период появится в списке простоев и на полосе дней.",
          ],
        },
      ],
      statuses: [
        { label: "Работают (зелёный)", text: "Лифт работает, простоев сейчас нет." },
        {
          label: "Сломан (красный)",
          text: "Лифт стоит, дни простоя вычитаются из абонентской платы.",
        },
        {
          label: "Не работает (оранжевый)",
          text: "Лифт стоит по причине, за которую клиент всё равно платит (например, нет электричества). Дни остаются в счёте.",
        },
        {
          label: "На Подтверждение",
          text: "Техник сообщил об остановке, а начальник службы обслуживания ещё не подтвердил её.",
        },
      ],
      mistakes: [
        {
          problem: "Нет кнопок «Остановить Лифт» и «Лифт Работает».",
          fix: "У вас доступ только для просмотра. Попросите администратора дать право записывать простои.",
        },
        {
          problem: "Лифта нет на панели.",
          fix: "На панели только лифты с действующим договором обслуживания. Проверьте договор клиента в Реестре.",
        },
        {
          problem: "Надпись «Показаны первые N лифтов».",
          fix: "Лифтов слишком много для одной страницы. Уточните поиск, населённый пункт или фильтр состояния.",
        },
      ],
    },
    ro: {
      title: "Panoul Ascensoarelor",
      captions: [
        "Lista ascensoarelor cu filtrul „Defect”: fiecare ascensor își arată starea, motivul și banda zilelor.",
        "Fișa ascensorului: opririle lunii, alegerea „Defect” sau „Scos din funcțiune” și butoanele de jos.",
      ],
      purpose:
        "Aici se văd toate ascensoarele cu contract de deservire: care funcționează, care stau și câte zile de oprire are fiecare în luna aleasă. Pe acest panou șeful serviciului de deservire decide ce zile de oprire se scad din abonament.",
      access: [
        "Îl văd toți cei care au acces la secțiunea Deservire (serviciul de deservire, conducerea, contabilitatea, administratorii).",
        "Serviciul de deservire poate scoate un ascensor din funcțiune, îl poate repune în funcțiune și poate adăuga perioade de oprire.",
        "Șeful serviciului de deservire confirmă sau respinge opririle și decide dacă zilele se scad din factură.",
        "Dacă nu vedeți butoane, aveți acces doar pentru vizualizare.",
      ],
      screen: [
        {
          label: "Listă / Panou",
          text: "Două vederi ale acelorași date. Lista e comodă pentru lucru, panoul cu plăci dă imaginea de ansamblu. Implicit se deschide lista.",
        },
        {
          label: "Filtrul de stare",
          text: "Toate Ascensoarele, În Funcțiune, Defect, Scos din funcțiune, De Confirmat. Apăsați pentru a lăsa doar ascensoarele în starea respectivă.",
        },
        { label: "Căutare", text: "Caută după client, adresă sau codul ascensorului." },
        {
          label: "Grupare",
          text: "„Client și adresă” adună ascensoarele fiecărui client, „Doar adresă” le grupează pe clădiri.",
        },
        { label: "Localitate", text: "Lasă doar ascensoarele dintr-un oraș sau sat." },
        {
          label: "Luna",
          text: "Luna pentru care se arată zilele de oprire. Puteți alege luna curentă și 11 luni anterioare.",
        },
        {
          label: "Banda zilelor",
          text: "Fiecare pătrat e o zi a lunii. Verde: ascensorul a funcționat. Roșu: ascensorul a stat, ziua e scăzută din factură. Galben: ascensorul a stat, dar ziua rămâne în factură (de exemplu, lipsă curent sau oprire încă neconfirmată). Gri: ziua încă nu a venit. Țineți cursorul pe o zi ca să vedeți motivul.",
        },
        {
          label: "Rândul sau placa ascensorului",
          text: "Arată codul, starea, motivul și din ce zi stă ascensorul. Apăsați pentru a deschide fișa ascensorului în dreapta.",
        },
        {
          label: "Fișa ascensorului",
          text: "Toate opririle lunii cu datele lor, butoanele Confirmă și Respinge, alegerea „Defect” sau „Scos din funcțiune” pentru fiecare oprire, iar jos butoanele Adaugă Perioadă, Repus în Funcțiune și Scoate din Funcțiune.",
        },
      ],
      howTo: [
        {
          title: "Cum scoateți un ascensor din funcțiune",
          steps: [
            "Găsiți ascensorul prin căutare sau filtru și apăsați pe el.",
            "În fișă apăsați „Scoate din Funcțiune”.",
            "Alegeți motivul. Motivul propune singur dacă zilele se scad din factură: defectul se scade, iar lipsa curentului, de exemplu, nu.",
            "Salvați. Ascensorul devine roșu (Defect) sau portocaliu (Scos din funcțiune).",
          ],
        },
        {
          title: "Cum repuneți ascensorul în funcțiune",
          steps: [
            "Deschideți fișa ascensorului oprit.",
            "Apăsați „Repus în Funcțiune” și indicați data de la care funcționează din nou.",
            "Ascensorul devine verde, iar oprirea se închide la această dată.",
          ],
        },
        {
          title: "Cum confirmați o oprire raportată de tehnician",
          steps: [
            "Apăsați filtrul „De Confirmat”: rămân ascensoarele oprite de tehnicieni prin Telegram sau telefon.",
            "Deschideți ascensorul și verificați datele și motivul.",
            "Apăsați „Confirmă” dacă totul e corect sau „Respinge” și scrieți de ce.",
          ],
          note: "Doar opririle confirmate influențează actul de lucrări.",
        },
        {
          title: "Cum decideți dacă zilele de oprire se scad din factură",
          steps: [
            "Deschideți ascensorul și găsiți oprirea în listă.",
            "Alegeți „Defect” ca zilele să se scadă din abonament sau „Scos din funcțiune” ca zilele să rămână în factură.",
            "Banda zilelor arată imediat rezultatul: zilele roșii sunt scăzute, cele galbene rămân în factură. O oprire neconfirmată rămâne galbenă până la confirmare.",
          ],
          note: "Suma scăzută se calculează proporțional: abonamentul lunar / zilele lunii × zilele de oprire.",
        },
        {
          title: "Cum adăugați o oprire trecută",
          steps: [
            "Alegeți luna și deschideți ascensorul.",
            "Apăsați „Adaugă Perioadă”, indicați începutul, data repunerii în funcțiune și motivul.",
            "Salvați: perioada apare în lista opririlor și pe banda zilelor.",
          ],
        },
      ],
      statuses: [
        { label: "În Funcțiune (verde)", text: "Ascensorul funcționează, nu are opriri acum." },
        { label: "Defect (roșu)", text: "Ascensorul stă, zilele de oprire se scad din abonament." },
        {
          label: "Scos din funcțiune (portocaliu)",
          text: "Ascensorul stă dintr-un motiv pentru care clientul plătește totuși (de exemplu, lipsa curentului). Zilele rămân în factură.",
        },
        {
          label: "De Confirmat",
          text: "Tehnicianul a raportat oprirea, iar șeful serviciului de deservire nu a confirmat-o încă.",
        },
      ],
      mistakes: [
        {
          problem: "Lipsesc butoanele „Scoate din Funcțiune” și „Repus în Funcțiune”.",
          fix: "Aveți acces doar pentru vizualizare. Cereți administratorului dreptul de a înregistra opriri.",
        },
        {
          problem: "Ascensorul nu e pe panou.",
          fix: "Pe panou sunt doar ascensoarele cu contract de deservire valabil. Verificați contractul clientului în Registru.",
        },
        {
          problem: "Mesajul „Se arată primele N ascensoare”.",
          fix: "Sunt prea multe ascensoare pentru o pagină. Restrângeți căutarea, localitatea sau filtrul de stare.",
        },
      ],
    },
    en: {
      title: "Elevator Board",
      captions: [
        "The elevator list filtered to Broken: each elevator shows its state, reason and day strip.",
        "The elevator card: the month's stops, the Broken or Out of Service choice and the buttons at the bottom.",
      ],
      purpose:
        "Every elevator under a maintenance contract in one place: which are running, which are stopped, and how many days each was stopped in the chosen month. The Head of Servicing uses it to decide which stopped days come off the monthly fee.",
      access: [
        "Everyone with access to Servicing sees it (servicing staff, management, accounting, administrators).",
        "Servicing staff set an elevator out of service, put it back in service and add stop periods.",
        "The Head of Servicing confirms or rejects stops and decides whether their days leave the bill.",
        "If you see no buttons, your access is view-only.",
      ],
      screen: [
        {
          label: "List / Board",
          text: "Two views of the same data. The list is handy for work, and the board of tiles gives the overall picture. The list opens by default.",
        },
        {
          label: "Elevator state filter",
          text: "All Elevators, In Service, Broken, Out of Service, To Confirm. Click one to keep only the elevators in that state.",
        },
        { label: "Search", text: "Finds a client, an address or an elevator code." },
        {
          label: "Group by",
          text: "“Client and address” keeps each client's elevators together; “Address only” groups them by building.",
        },
        { label: "City", text: "Keeps the elevators of one town or village." },
        {
          label: "Month",
          text: "The month whose stopped days are shown: this month or one of the 11 before it.",
        },
        {
          label: "Day strip",
          text: "Each square is a day of the month. Green: the elevator worked. Red: it was stopped and the day is excluded from billing. Yellow: it was stopped but the day stays billed (for example no power, or a stop not yet confirmed). Grey: a day still to come. Hover over a day to see the reason.",
        },
        {
          label: "Elevator row or tile",
          text: "Shows the code, the state, the reason and since when the elevator has been stopped. Click it to open the elevator's panel on the right.",
        },
        {
          label: "Elevator panel",
          text: "Every stop of the month with its dates, the Confirm and Reject buttons, the Broken or Out of Service choice for each stop, and at the bottom Add Period, Back in Service and Set Out of Service.",
        },
      ],
      howTo: [
        {
          title: "How to set an elevator out of service",
          steps: [
            "Find the elevator with the search or a filter and click it.",
            "In the panel, click “Set Out of Service”.",
            "Pick the reason. The reason suggests whether the days leave the bill: a breakdown does, but a power cut, for example, does not.",
            "Save. The elevator turns red (Broken) or orange (Out of Service).",
          ],
        },
        {
          title: "How to put an elevator back in service",
          steps: [
            "Open the stopped elevator's panel.",
            "Click “Back in Service” and give the date it runs again.",
            "The elevator turns green and the stop ends on that date.",
          ],
        },
        {
          title: "How to confirm a stop a technician reported",
          steps: [
            "Click the “To Confirm” filter: only the elevators that technicians stopped from Telegram or the phone remain.",
            "Open the elevator and check the dates and the reason.",
            "Click “Confirm” if it is right, or “Reject” and say why.",
          ],
          note: "Only confirmed stops change the statement of works.",
        },
        {
          title: "How to decide whether stopped days leave the bill",
          steps: [
            "Open the elevator and find the stop in the list.",
            "Choose “Broken” to take the days off the monthly fee, or “Out of Service” to keep them billed.",
            "The day strip shows the result at once: red days are excluded, yellow days stay billed. An unconfirmed stop stays yellow until it is confirmed.",
          ],
          note: "The deduction is pro rata: monthly fee / days in the month × stopped days.",
        },
        {
          title: "How to add a past stop",
          steps: [
            "Pick the month and open the elevator.",
            "Click “Add Period” and give the start, the back-in-service date and the reason.",
            "Save: the period appears in the stops list and on the day strip.",
          ],
        },
      ],
      statuses: [
        { label: "In Service (green)", text: "The elevator runs and has no stop now." },
        {
          label: "Broken (red)",
          text: "The elevator is stopped, and its days come off the monthly fee.",
        },
        {
          label: "Out of Service (orange)",
          text: "The elevator is stopped for a reason the client still pays for (a power cut, for example). Its days stay billed.",
        },
        {
          label: "To Confirm",
          text: "A technician reported the stop, and the Head of Servicing has not confirmed it yet.",
        },
      ],
      mistakes: [
        {
          problem: "There are no “Set Out of Service” and “Back in Service” buttons.",
          fix: "Your access is view-only. Ask an administrator for the right to record stops.",
        },
        {
          problem: "An elevator is missing from the board.",
          fix: "The board shows only elevators under a running maintenance contract. Check the client's contract in the Register.",
        },
        {
          problem: "The note “Showing the first N elevators”.",
          fix: "There are too many elevators for one page. Narrow the search, the city or the state filter.",
        },
      ],
    },
  },
};
