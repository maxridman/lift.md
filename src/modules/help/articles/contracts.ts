import type { HelpArticle } from "../engine/article";

/** Register > a client's contract: covered elevators and monthly fees (ADR-100). */
export const contracts: HelpArticle = {
  id: "contracts",
  section: "register",
  routes: ["/register/contracts/[id]"],
  permissions: ["register.read"],
  related: ["contract-files", "clients", "elevators", "billing-periods", "elevator-board"],
  screenshots: ["contract", "history"],
  guides: [
    {
      id: "attach-contract-file",
      howTo: 0,
      permissions: ["register.contract.files"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.tab.contracts" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.contract" },
        { textStep: 1, page: "/register/contracts/[id]", target: "contracts.files-add" },
        { textStep: 1, page: "/register/contracts/[id]", target: "contracts.files-save" },
      ],
    },
    {
      id: "contract-add-elevator",
      howTo: 1,
      permissions: ["register.contract.write", "register.fee.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.tab.contracts" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.contract" },
        { textStep: 1, page: "/register/contracts/[id]", target: "contracts.attach" },
        { textStep: 1, page: "/register/contracts/[id]", target: "attach-elevator.elevatorId" },
        { textStep: 1, page: "/register/contracts/[id]", target: "attach-elevator.coverageFrom" },
        { textStep: 1, page: "/register/contracts/[id]", target: "attach-elevator.submit" },
        { textStep: 2, page: "/register/contracts/[id]", target: "contracts.fee" },
        { textStep: 2, page: "/register/contracts/[id]", target: "set-fee.fromMonth" },
        { textStep: 2, page: "/register/contracts/[id]", target: "set-fee.monthlyFeeBani" },
        { textStep: 2, page: "/register/contracts/[id]", target: "set-fee.submit" },
      ],
    },
    {
      id: "change-fee",
      howTo: 2,
      permissions: ["register.fee.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.tab.contracts" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.contract" },
        { textStep: 1, page: "/register/contracts/[id]", target: "contracts.fee" },
        { textStep: 2, page: "/register/contracts/[id]", target: "set-fee.fromMonth" },
        { textStep: 2, page: "/register/contracts/[id]", target: "set-fee.monthlyFeeBani" },
        { textStep: 2, page: "/register/contracts/[id]", target: "set-fee.submit" },
      ],
    },
    {
      id: "end-coverage",
      howTo: 3,
      permissions: ["register.contract.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.tab.contracts" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.contract" },
        { textStep: 1, page: "/register/contracts/[id]", target: "contracts.end" },
        { textStep: 1, page: "/register/contracts/[id]", target: "end-coverage.lastDay" },
        { textStep: 1, page: "/register/contracts/[id]", target: "end-coverage.submit" },
      ],
    },
    {
      id: "quarterly-statement",
      howTo: 4,
      permissions: ["register.contract.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.tab.contracts" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.contract" },
        { textStep: 1, page: "/register/contracts/[id]", target: "contracts.cycle" },
        { textStep: 2, page: "/register/contracts/[id]", target: "statement-cycle.cycle" },
        { textStep: 2, page: "/register/contracts/[id]", target: "statement-cycle.fromMonth" },
        { textStep: 2, page: "/register/contracts/[id]", target: "statement-cycle.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Договор",
      captions: [
        "Договор обслуживания: шапка, данные договора и лифты по договору с периодами оплаты.",
        "Внизу страницы договора: история изменений.",
      ],
      purpose:
        "Страница договора показывает, какие лифты клиента он покрывает, с какого по какой день и какая ежемесячная оплата действует в каждом периоде. Из этих данных строятся акты, ежемесячные или квартальные, поэтому изменения здесь сразу влияют на счета.",
      access: [
        "Страницу видят все сотрудники. Открыть её можно со страницы клиента (вкладка «Договоры») или со страницы лифта.",
        "Менять договор, добавлять и убирать лифты, завершать обслуживание и расторгать договор могут Бухгалтерия, Юрист и Главный Администратор.",
        "Устанавливать ежемесячную оплату могут Бухгалтерия и Главный Администратор. Суммы видят Бухгалтерия, Руководство и те, кто их устанавливает; остальные видят пометку, что суммы скрыты.",
      ],
      screen: [
        {
          label: "Шапка договора",
          text: "Номер, статус, вид договора и срок действия. Кнопка «Изменить» меняет номер, дату подписания, срок оплаты и правило оплаты при простое.",
        },
        {
          label: "Расторгнуть",
          text: "Завершает договор в указанный последний день: обслуживание всех лифтов и их оплаты заканчиваются. Отменить нельзя.",
        },
        {
          label: "Данные договора",
          text: "Клиент, дата подписания, срок оплаты в днях и «Оплата во время простоя»: как простой лифта уменьшает ежемесячную оплату. «Акт выполненных работ» показывает, каждый месяц или раз в квартал делается акт; «Изменить» меняет это.",
        },
        {
          label: "Добавить лифт",
          text: "Добавляет в договор лифт этого клиента с датами обслуживания. Только договор обслуживания покрывает лифты.",
        },
        {
          label: "Лифт по договору",
          text: "Код лифта (ссылкой) и даты «Обслуживается». Кнопка «Завершить обслуживание» задаёт последний день, «Удалить» отменяет ошибочную запись.",
        },
        {
          label: "Установить оплату",
          text: "Задаёт ежемесячную оплату в леях с выбранного месяца до следующего изменения или конца обслуживания.",
        },
        {
          label: "Период / Ежемесячная оплата",
          text: "Периоды оплаты лифта и сумма в каждом. «Оплата не установлена» значит, что лифт пока не выставляется в акте.",
        },
        { label: "История", text: "Кто и когда менял договор и лифты по нему." },
      ],
      howTo: [
        {
          title: "Как прикрепить файл договора",
          steps: [
            "Откройте договор: в «Клиентах» выберите клиента и на вкладке «Договоры» нажмите номер договора.",
            "В карточке «Документы» нажмите «Добавить файлы» и выберите подписанный экземпляр (PDF) или другую версию.",
            "Звёздочка в строке файла делает его подписанным экземпляром. Оранжевое «Нет файла договора» пропадает, как только у договора есть файл.",
          ],
          note: "Подробнее — в статье «Файлы договоров».",
        },
        {
          title: "Как добавить лифт в договор и задать оплату",
          steps: [
            "Откройте договор: в «Клиентах» выберите клиента и на вкладке «Договоры» нажмите номер договора.",
            "Нажмите «Добавить лифт», выберите лифт клиента и укажите, с какого дня он обслуживается. Конец можно оставить пустым.",
            "В строке лифта нажмите «Установить оплату», выберите месяц «С месяца» и сумму.",
            "Проверьте таблицу периодов под лифтом.",
          ],
          note: "Если лифта нет в выборе, сначала добавьте его в дом на странице клиента.",
        },
        {
          title: "Как изменить оплату с нового месяца",
          steps: [
            "Откройте договор: в «Клиентах» выберите клиента и на вкладке «Договоры» нажмите номер договора.",
            "В строке лифта нажмите «Установить оплату».",
            "Выберите месяц, с которого действует новая сумма, и сохраните. Прежний период закончится перед этим месяцем.",
          ],
          note: "Закрытый для счетов месяц менять нельзя: изменение начинается со следующего открытого месяца.",
        },
        {
          title: "Как прекратить обслуживание лифта или расторгнуть договор",
          steps: [
            "Откройте договор: в «Клиентах» выберите клиента и на вкладке «Договоры» нажмите номер договора.",
            "Чтобы перестать обслуживать один лифт, нажмите в его строке «Завершить обслуживание» и укажите последний день.",
            "Чтобы закончить весь договор, нажмите «Расторгнуть», укажите последний день и причину.",
          ],
          note: "«Удалить» только для ошибочно добавленного лифта: такая запись не учитывается нигде, ни в обслуживании, ни в оплате.",
        },
        {
          title: "Как выставлять акт раз в квартал",
          steps: [
            "Откройте договор: в «Клиентах» выберите клиента и на вкладке «Договоры» нажмите номер договора.",
            "В карточке данных договора, в строке «Акт выполненных работ», нажмите «Изменить».",
            "Выберите «Раз в Квартал» и квартал, с которого это действует, и сохраните.",
            "Первые два месяца квартала акта по договору не будет. Один акт и один счёт за три месяца появятся с последним месяцем: март, июнь, сентябрь или декабрь.",
          ],
          note: "Ежемесячная оплата не меняется. Черновики за месяцы этого квартала удаляются сами. Вернуть ежемесячные акты можно так же, с начала следующего квартала.",
        },
      ],
      statuses: [
        {
          label: "Действует",
          text: "Договор работает: его лифты обслуживаются и выставляются в актах.",
        },
        {
          label: "Расторгнут",
          text: "Договор закончен. Его нельзя менять, лифты по нему больше не выставляются.",
        },
        { label: "Черновик", text: "Договор ещё не действует и в акты не попадает." },
      ],
      mistakes: [
        {
          problem: "Нет кнопок «Установить оплату», «Добавить лифт» или поля номера.",
          fix: "По договору уже есть акты. Номер, цены и лифты меняются в «Правка Актов» с согласованием Руководителя Обслуживания: нажмите «Править в актах».",
        },
        {
          problem: "«Этот месяц закрыт для выставления счетов».",
          fix: "Месяц уже закрыт бухгалтерией. Выберите начало изменения в следующем открытом месяце.",
        },
        {
          problem: "«Завершить обслуживание» не срабатывает: после этого дня есть оплаты.",
          fix: "Сначала уберите или перенесите период оплаты, который начинается после последнего дня, затем повторите.",
        },
        {
          problem: "Лифт не добавляется: он уже обслуживается по другому договору.",
          fix: "Завершите обслуживание лифта в старом договоре или выберите даты, которые не пересекаются.",
        },
        {
          problem: "Периодичность актов не сохраняется: «уже есть утверждённый акт».",
          fix: "В этом квартале уже утверждён акт по договору. Выберите следующий квартал.",
        },
      ],
    },
    ro: {
      title: "Contract",
      captions: [
        "Contractul de deservire: antetul, datele contractului și ascensoarele acoperite cu perioadele de plată.",
        "Jos pe pagina contractului: istoricul schimbărilor.",
      ],
      purpose:
        "Pagina contractului arată ce ascensoare ale clientului acoperă, din ce zi până în ce zi și ce plată lunară se aplică în fiecare perioadă. Din aceste date se fac actele, lunare sau trimestriale, așa că orice schimbare aici ajunge direct în facturi.",
      access: [
        "Pagina o văd toți angajații. Se deschide de pe pagina clientului (fila „Contracte”) sau de pe pagina ascensorului.",
        "Contractul îl modifică, adaugă și scot ascensoare, încheie acoperirea și reziliază Contabilitate, Juridic și Administratorul Global.",
        "Plata lunară o stabilesc Contabilitate și Administratorul Global. Sumele le văd Contabilitate, Conducere și cei care le stabilesc; ceilalți văd o notă că sumele sunt ascunse.",
      ],
      screen: [
        {
          label: "Antetul contractului",
          text: "Numărul, statusul, tipul contractului și perioada de valabilitate. „Editează” schimbă numărul, data semnării, termenul de plată și regula plății la oprire.",
        },
        {
          label: "Reziliază",
          text: "Încheie contractul în ultima zi aleasă: se termină acoperirea tuturor ascensoarelor și plățile lor. Nu se poate anula.",
        },
        {
          label: "Datele contractului",
          text: "Clientul, data semnării, termenul de plată în zile și „Plata cât ascensorul stă”: cum reduce oprirea ascensorului plata lunară. „Act de lucrări” arată dacă actul se face în fiecare lună sau o dată pe trimestru; „Schimbă” modifică acest lucru.",
        },
        {
          label: "Adaugă ascensor",
          text: "Adaugă în contract un ascensor al clientului, cu datele acoperirii. Doar un contract de deservire acoperă ascensoare.",
        },
        {
          label: "Ascensorul acoperit",
          text: "Codul ascensorului (link) și datele „Acoperit”. „Încheie acoperirea” stabilește ultima zi, „Elimină” anulează o înregistrare greșită.",
        },
        {
          label: "Stabilește plata",
          text: "Stabilește plata lunară în lei din luna aleasă până la următoarea schimbare sau sfârșitul acoperirii.",
        },
        {
          label: "Perioada / Plata lunară",
          text: "Perioadele de plată ale ascensorului și suma în fiecare. „Plata nu este stabilită” înseamnă că ascensorul încă nu intră în act.",
        },
        {
          label: "Istoric",
          text: "Cine și când a modificat contractul și ascensoarele lui.",
        },
      ],
      howTo: [
        {
          title: "Cum atașați fișierul contractului",
          steps: [
            "Deschideți contractul: în „Clienți” alegeți clientul, apoi în fila „Contracte” apăsați numărul contractului.",
            "În cardul Documente apăsați „Adăugați fișiere” și alegeți exemplarul semnat (PDF) sau altă versiune.",
            "Steluța din rândul fișierului îl face exemplar semnat. Mesajul portocaliu „Lipsește fișierul contractului” dispare imediat ce contractul are un fișier.",
          ],
          note: "Detalii în articolul „Fișierele Contractelor”.",
        },
        {
          title: "Cum adăugați un ascensor în contract și stabiliți plata",
          steps: [
            "Deschideți contractul: în „Clienți” alegeți clientul, apoi în fila „Contracte” apăsați numărul contractului.",
            "Apăsați „Adaugă ascensor”, alegeți ascensorul clientului și ziua din care e acoperit. Sfârșitul poate rămâne gol.",
            "În rândul ascensorului apăsați „Stabilește plata”, alegeți luna la „Din luna” și suma.",
            "Verificați tabelul perioadelor de sub ascensor.",
          ],
          note: "Dacă ascensorul nu apare în listă, adăugați-l întâi în bloc, pe pagina clientului.",
        },
        {
          title: "Cum schimbați plata dintr-o lună nouă",
          steps: [
            "Deschideți contractul: în „Clienți” alegeți clientul, apoi în fila „Contracte” apăsați numărul contractului.",
            "În rândul ascensorului apăsați „Stabilește plata”.",
            "Alegeți luna din care se aplică suma nouă și salvați. Perioada veche se încheie înainte de această lună.",
          ],
          note: "O lună închisă pentru facturare nu se mai schimbă: modificarea începe din următoarea lună deschisă.",
        },
        {
          title: "Cum opriți deservirea unui ascensor sau reziliați contractul",
          steps: [
            "Deschideți contractul: în „Clienți” alegeți clientul, apoi în fila „Contracte” apăsați numărul contractului.",
            "Ca să nu mai deserviți un ascensor, apăsați în rândul lui „Încheie acoperirea” și alegeți ultima zi.",
            "Ca să încheiați tot contractul, apăsați „Reziliază”, alegeți ultima zi și scrieți motivul.",
          ],
          note: "„Elimină” e doar pentru un ascensor adăugat din greșeală: o astfel de înregistrare nu mai contează nicăieri, nici la deservire, nici la plată.",
        },
        {
          title: "Cum faceți actul o dată pe trimestru",
          steps: [
            "Deschideți contractul: în „Clienți” alegeți clientul, apoi în fila „Contracte” apăsați numărul contractului.",
            "În cardul cu datele contractului, la „Act de lucrări”, apăsați „Schimbă”.",
            "Alegeți „O Dată pe Trimestru” și trimestrul din care se aplică, apoi salvați.",
            "În primele două luni ale trimestrului contractul nu are act. Un act și o factură pentru trei luni apar cu ultima lună: martie, iunie, septembrie sau decembrie.",
          ],
          note: "Plata lunară nu se schimbă. Ciornele din lunile acestui trimestru se șterg singure. La acte lunare se revine la fel, de la începutul unui trimestru.",
        },
      ],
      statuses: [
        {
          label: "Activ",
          text: "Contractul e în vigoare: ascensoarele lui sunt deservite și intră în acte.",
        },
        {
          label: "Reziliat",
          text: "Contractul s-a încheiat. Nu se mai modifică, iar ascensoarele lui nu mai intră în acte.",
        },
        { label: "Ciornă", text: "Contractul încă nu e în vigoare și nu intră în acte." },
      ],
      mistakes: [
        {
          problem: "Lipsesc butoanele „Setează taxa”, „Adaugă ascensor” sau câmpul numărului.",
          fix: "Contractul are deja acte. Numărul, prețurile și ascensoarele se schimbă în „Corectarea Actelor”, cu aprobarea Șefului Deservirii: apăsați „Corectează în acte”.",
        },
        {
          problem: "„Luna este închisă pentru facturare”.",
          fix: "Contabilitatea a închis deja luna. Alegeți ca început al schimbării următoarea lună deschisă.",
        },
        {
          problem: "„Încheie acoperirea” nu merge: există plăți după această zi.",
          fix: "Mai întâi schimbați perioada de plată care începe după ultima zi, apoi încercați din nou.",
        },
        {
          problem: "Ascensorul nu se adaugă: e deja acoperit de alt contract.",
          fix: "Încheiați acoperirea în contractul vechi sau alegeți date care nu se suprapun.",
        },
        {
          problem: "Periodicitatea actelor nu se salvează: „există deja un act aprobat”.",
          fix: "În acest trimestru există deja un act aprobat al contractului. Alegeți trimestrul următor.",
        },
      ],
    },
    en: {
      title: "Contract",
      captions: [
        "A maintenance contract: the header, the contract details and the covered elevators with their fee periods.",
        "At the bottom of a contract's page: the history of changes.",
      ],
      purpose:
        "A contract's page shows which of the client's elevators it covers, from which day to which day, and the monthly fee in force in each period. The statements, monthly or quarterly, are built from this data, so a change here reaches the invoices directly.",
      access: [
        "Every staff member sees the page. It opens from the client's page (Contracts tab) or from an elevator's page.",
        "Accounting, Legal and the Global Admin change the contract, add and remove elevators, end coverage and terminate it.",
        "Accounting and the Global Admin set monthly fees. Accounting, Management and whoever sets fees see the amounts; others see a note that fees are hidden.",
      ],
      screen: [
        {
          label: "Contract header",
          text: "Number, status, kind and validity. Edit changes the number, signing date, payment terms and the fee rule while stopped.",
        },
        {
          label: "Terminate",
          text: "Ends the contract on the chosen last day: coverage of every elevator and its fees end. This cannot be undone.",
        },
        {
          label: "Contract details",
          text: "Client, signing date, payment terms in days and “Fee while an elevator is stopped”: how a stop reduces the monthly fee. “Statement of works” says whether a statement is made every month or once a quarter; “Change” changes it.",
        },
        {
          label: "Add elevator",
          text: "Adds one of the client's elevators to the contract, with its coverage dates. Only a servicing contract covers elevators.",
        },
        {
          label: "Covered elevator",
          text: "The elevator's code (a link) and its Covered dates. “End coverage” sets the last day; “Remove” undoes an entry made by mistake.",
        },
        {
          label: "Set fee",
          text: "Sets the monthly fee in lei from the chosen month until the next change or the end of coverage.",
        },
        {
          label: "Period / Monthly fee",
          text: "The elevator's fee periods and the amount in each. “No fee set yet” means the elevator is not billed on a statement yet.",
        },
        { label: "History", text: "Who changed the contract and its elevators, and when." },
      ],
      howTo: [
        {
          title: "How to attach the contract file",
          steps: [
            "Open the contract: pick the client in Clients, then click the contract's number on the Contracts tab.",
            'In the Documents card press "Add files" and choose the signed copy (PDF) or another version.',
            'The star on a file\'s row makes it the signed copy. The orange "Contract file missing" goes away as soon as the contract has a file.',
          ],
          note: 'More in the "Contract Files" article.',
        },
        {
          title: "How to add an elevator to the contract and set its fee",
          steps: [
            "Open the contract: pick the client in Clients, then click the contract's number on the Contracts tab.",
            "Click “Add elevator”, pick the client's elevator and the day coverage starts. The end can stay empty.",
            "On the elevator's row click “Set fee”, choose the month in “From month” and the amount.",
            "Check the period table under the elevator.",
          ],
          note: "If the elevator is not in the list, first add it to a building on the client's page.",
        },
        {
          title: "How to change a fee from a new month",
          steps: [
            "Open the contract: pick the client in Clients, then click the contract's number on the Contracts tab.",
            "On the elevator's row click “Set fee”.",
            "Choose the month the new amount starts in and save. The previous period ends before that month.",
          ],
          note: "A month closed for billing can't change: the change starts from the next open month.",
        },
        {
          title: "How to stop servicing an elevator or terminate the contract",
          steps: [
            "Open the contract: pick the client in Clients, then click the contract's number on the Contracts tab.",
            "To stop servicing one elevator, click “End coverage” on its row and choose the last day.",
            "To end the whole contract, click “Terminate”, choose the last day and give the reason.",
          ],
          note: "Remove is only for an elevator added by mistake: that entry then counts nowhere, neither in coverage nor in fees.",
        },
        {
          title: "How to make the statement once a quarter",
          steps: [
            "Open the contract: pick the client in Clients, then click the contract's number on the Contracts tab.",
            "In Contract details, on the “Statement of works” line, click “Change”.",
            "Choose “Once a Quarter” and the quarter it starts from, then save.",
            "The contract has no statement in the quarter's first two months. One statement and one invoice for the three months come with the last one: March, June, September or December.",
          ],
          note: "The monthly fee stays the same. Drafts for the months of that quarter are removed by themselves. Go back to monthly statements the same way, from the start of a quarter.",
        },
      ],
      statuses: [
        {
          label: "Active",
          text: "The contract is running: its elevators are serviced and billed on statements.",
        },
        {
          label: "Terminated",
          text: "The contract has ended. It can't be changed, and its elevators are no longer billed.",
        },
        { label: "Draft", text: "The contract is not in force yet and is not billed." },
      ],
      mistakes: [
        {
          problem: "The “Set fee” and “Add elevator” buttons or the number field are missing.",
          fix: "The contract already has statements. Its number, prices and elevators change under Edit Statements, with the approval of the Head Of Servicing: press “Edit on the statements”.",
        },
        {
          problem: "“That month is closed for billing.”",
          fix: "Accounting has already closed the month. Start the change in the next open month.",
        },
        {
          problem: "End coverage fails: fees are set after that day.",
          fix: "First change the fee period that starts after the last day, then try again.",
        },
        {
          problem: "The elevator can't be added: another contract already covers it.",
          fix: "End its coverage in the old contract, or choose dates that don't overlap.",
        },
        {
          problem: "The statement cycle is not saved: “a statement is already approved”.",
          fix: "A statement of this contract is already approved in that quarter. Choose the next quarter.",
        },
      ],
    },
  },
};
