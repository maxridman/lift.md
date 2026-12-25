import type { HelpArticle } from "../engine/article";

/** Projects > Projects: installation projects, their stages, configuration, permits and tasks (ADR-058, ADR-080). */
export const projects: HelpArticle = {
  id: "projects",
  section: "projects",
  routes: ["/projects", "/projects/[id]"],
  permissions: ["projects.read"],
  related: ["purchase-requests", "tasks", "phone"],
  screenshots: ["list", "project", "permits"],
  guides: [
    {
      id: "create-project",
      howTo: 0,
      permissions: ["projects.manage"],
      steps: [
        { textStep: 0, page: "/projects", target: "projects.new" },
        { textStep: 1, page: "/projects", target: "project-create.title" },
        { textStep: 1, page: "/projects", target: "project-create.site" },
        { textStep: 2, page: "/projects", target: "project-create.managerId" },
        { textStep: 3, page: "/projects", target: "project-create.submit" },
      ],
    },
    {
      id: "advance-project",
      howTo: 1,
      permissions: ["projects.manage"],
      steps: [
        { textStep: 0, page: "/projects", target: "table.projects" },
        { textStep: 1, page: "/projects/[id]", target: "projects.advance" },
        { textStep: 1, page: "/projects/[id]", target: "projects.advance-yes" },
      ],
    },
    {
      id: "update-permit",
      howTo: 2,
      permissions: ["projects.manage"],
      steps: [
        { textStep: 0, page: "/projects", target: "table.projects" },
        { textStep: 0, page: "/projects/[id]", target: "projects.tab.permits" },
        { textStep: 1, page: "/projects/[id]", target: "permits.edit" },
        { textStep: 1, page: "/projects/[id]", target: "permit-edit.responsibleId" },
        { textStep: 1, page: "/projects/[id]", target: "permit-edit.documentNumber" },
        { textStep: 1, page: "/projects/[id]", target: "permit-edit.submit" },
      ],
    },
    {
      id: "request-materials",
      howTo: 3,
      permissions: ["procurement.request.create"],
      steps: [
        { textStep: 0, page: "/projects", target: "table.projects" },
        { textStep: 0, page: "/projects/[id]", target: "projects.request" },
        { textStep: 1, page: "/projects/[id]", target: "purchase-request.stage" },
        { textStep: 1, page: "/projects/[id]", target: "purchase-request.lines" },
        { textStep: 2, page: "/projects/[id]", target: "purchase-request.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Проекты",
      captions: [
        "Список проектов: вкладки «Список» и «Доска», поиск с фильтрами и кнопка «Новый Проект».",
        "Страница проекта: кнопки этапа, полоса этапов, шаги конфигурации и доска задач по этапам.",
        "Вкладка «Разрешения»: карточки разрешений по колонкам и кнопка «Добавить разрешение».",
      ],
      purpose:
        "Здесь ведутся проекты установки лифтов: от конфигурации через заказ и закупку до монтажа. У каждого проекта есть страница с этапами, шагами конфигурации, разрешениями (avize), задачами, историей и файлами.",
      access: [
        "Видят все офисные роли: руководство, бухгалтерия, продажи, юрист, снабжение, монтаж, руководители проектов и обслуживания, администраторы. Техники проекты не видят.",
        "Создавать и менять проект, переводить его по этапам, приостанавливать, отменять, менять шаги конфигурации и вести разрешения могут Руководитель Проектов, Руководство, Администратор и Главный Администратор.",
        "Добавлять, назначать и переносить любые задачи могут ещё Монтаж и Начальник монтажа. Остальные работают только со своими задачами и задачами своего отдела: переносят, отмечают готовыми, комментируют.",
        "Суммы предоплаты видят только бухгалтерия и те, кто видит договоры продажи; остальные видят только «Оплачена» или «Не оплачена».",
      ],
      screen: [
        {
          label: "Список / Доска",
          text: "«Список» показывает все проекты таблицей. «Доска» показывает открытые проекты колонками по этапам; на доске проект не перетаскивается, этап меняется на странице проекта.",
        },
        {
          label: "Поиск и фильтры",
          text: "Поиск по номеру, названию или объекту и фильтры «Этап», «Статус» и «Просроченные Задачи».",
        },
        {
          label: "Новый Проект",
          text: "Создаёт проект: название, объект (клиент и адрес), менеджер, плановые даты и описание. Проект начинается с этапа «Конфигурация».",
        },
        {
          label: "Строка проекта",
          text: "Номер, название, объект, этап, статус, менеджер и плановое окончание. Нажмите на номер, чтобы открыть проект.",
        },
        {
          label: "Ещё",
          text: "Меню проекта: «Изменить», «Шаг Назад», «Приостановить» или «Возобновить» и «Отменить Проект». Для шага назад и отмены нужно указать причину.",
        },
        {
          label: "Завершить (этап)",
          text: "Завершает текущий этап и начинает следующий. На последнем этапе кнопка называется «Завершить Проект». Видна только у активного проекта.",
        },
        {
          label: "Этапы проекта",
          text: "Конфигурация, Заказ, Закупка, Монтаж. Текущий этап выделен, у готовых стоит дата, а жёлтая метка показывает заявки на закупку этапа, которые ещё ждут товар.",
        },
        {
          label: "Шаги конфигурации",
          text: "«Строительство шахты» и «Проект монтажа» со статусом «Не начат», «В работе» или «Готово» (кнопка «Изменить»). Если проект пришёл из договора продажи, здесь же видна предоплата.",
        },
        {
          label: "Задачи / История / Разрешения / Детали",
          text: "Вкладки проекта. «История» записывает каждое изменение, «Детали» показывают данные проекта, ссылки на предложение и договор продажи и файлы.",
        },
        {
          label: "Новая Задача",
          text: "Добавляет задачу на этап и назначает её человеку, отделу или обоим, со сроком и описанием.",
        },
        {
          label: "Задачи по этапам",
          text: "Задачи колонками по этапам. Нажмите на задачу, чтобы открыть её: там комментарии, файлы и кнопки «Отметить Готовой», «Назначить», «Отменить Задачу». Задачу можно перетащить на другой этап. Ниже доски есть карточка «Заявки На Закупку».",
        },
        {
          label: "Добавить разрешение",
          text: "Добавляет разрешение ещё одного органа. Каждый новый проект уже начинается с разрешений CTSiC и INST.",
        },
        {
          label: "Доска разрешений",
          text: "Колонки «Подготовить», «Подано», «Одобрено», «Отклонено». На карточке ответственный, номер документа и даты; значки на карточке открывают правку, файлы (заявление и скан) и отмену с причиной.",
        },
      ],
      howTo: [
        {
          title: "Как создать проект",
          steps: [
            "На странице «Проекты» нажмите «Новый Проект».",
            "Введите название и найдите объект по клиенту или адресу.",
            "При желании выберите менеджера, плановые даты и добавьте описание.",
            "Сохраните: откроется страница нового проекта на этапе «Конфигурация».",
          ],
        },
        {
          title: "Как перевести проект на следующий этап",
          steps: [
            "Откройте проект и проверьте, что задачи этапа сделаны.",
            "Нажмите «Завершить» с названием текущего этапа и подтвердите.",
            "Текущий этап отмечается готовым, следующий начинается. Если ошиблись, «Ещё» > «Шаг Назад» с причиной вернёт этап.",
          ],
          note: "Из «Конфигурации» в «Заказ» проект переходит, только когда предоплата по договору продажи внесена полностью; без неё пропустить проект может только бухгалтер, указав причину. Перед «Монтажом» в Графике монтажа должен быть назначен хотя бы один монтажник.",
        },
        {
          title: "Как вести разрешения",
          steps: [
            "Откройте вкладку «Разрешения».",
            "Значком правки укажите ответственного, номер документа и даты подачи и получения.",
            "Перетаскивайте карточку по колонкам по мере прохождения разрешения и прикладывайте файлы значком скрепки.",
            "Когда все разрешения одобрены или отменены, поменяйте шаг «Проект монтажа» на «Готово».",
          ],
        },
        {
          title: "Как запросить материалы для этапа",
          steps: [
            "Откройте проект: нажмите его название в списке.",
            "Откройте проект: нажмите его номер в списке.",
            "На вкладке «Задачи» под доской, в карточке «Заявки На Закупку», нажмите «Запросить Материалы».",
            "Выберите этап, добавьте позиции с количеством и единицей, при желании срок и закупщика.",
            "Отправьте: заявка появится в «Заявки На Закупку» у снабжения и в карточке проекта.",
          ],
        },
      ],
      statuses: [
        { label: "Активен", text: "Работа по проекту идёт, этапы можно завершать." },
        {
          label: "Приостановлен",
          text: "Работа остановлена до возобновления. Этап не меняется, но задачи и разрешения вести можно.",
        },
        { label: "Завершён", text: "Все этапы готовы. Шаг назад снова откроет «Монтаж»." },
        { label: "Отменён", text: "Проект закрыт с причиной и уходит с доски." },
      ],
      mistakes: [
        {
          problem: "Нет кнопок «Ещё» и «Завершить».",
          fix: "Вы не управляете проектами, или проект приостановлен, завершён или отменён. Приостановленный проект сначала возобновите.",
        },
        {
          problem: "«Проект монтажа» не ставится в «Готово».",
          fix: "Не все разрешения одобрены или отменены. Доведите их на вкладке «Разрешения».",
        },
        {
          problem: "Проект не переходит из «Конфигурации» в «Заказ».",
          fix: "Предоплата ещё не внесена полностью. Дождитесь оплаты или попросите бухгалтера пропустить проект с причиной.",
        },
      ],
    },
    ro: {
      title: "Proiecte",
      captions: [
        "Lista proiectelor: filele „Listă” și „Panou”, căutarea cu filtre și butonul „Proiect Nou”.",
        "Pagina proiectului: butoanele etapei, banda etapelor, pașii configurării și panoul sarcinilor pe etape.",
        "Fila „Avize”: cardurile avizelor pe coloane și butonul „Adaugă aviz”.",
      ],
      purpose:
        "Aici se țin proiectele de instalare a ascensoarelor: de la configurare, prin comandă și aprovizionare, până la montaj. Fiecare proiect are o pagină cu etapele, pașii configurării, avizele, sarcinile, istoricul și fișierele.",
      access: [
        "Văd toate rolurile de birou: conducerea, contabilitatea, vânzările, juridicul, achizițiile, montajul, managerii de proiect, șeful de deservire și administratorii. Tehnicienii nu văd proiectele.",
        "Creează și schimbă proiectul, îl trec de la o etapă la alta, îl suspendă, îl anulează, schimbă pașii configurării și țin avizele: Manager De Proiect, Conducere, Administrator și Administrator Global.",
        "Adaugă, atribuie și mută orice sarcină și Montaj, și Șef Montaj. Ceilalți lucrează doar cu sarcinile lor și ale departamentului lor: le mută, le marchează gata, le comentează.",
        "Sumele avansului le văd doar contabilitatea și cei care văd contractele de vânzare; ceilalți văd doar „Achitat” sau „Neachitat”.",
      ],
      screen: [
        {
          label: "Listă / Panou",
          text: "„Listă” arată toate proiectele într-un tabel. „Panou” arată proiectele deschise pe coloane, după etapă; pe panou proiectul nu se trage, etapa se schimbă pe pagina proiectului.",
        },
        {
          label: "Căutare și filtre",
          text: "Căutare după număr, titlu sau obiect și filtrele „Etapă”, „Stare” și „Sarcini Întârziate”.",
        },
        {
          label: "Proiect Nou",
          text: "Creează un proiect: denumirea, obiectul (client și adresă), managerul, datele planificate și descrierea. Proiectul începe cu etapa „Configurare”.",
        },
        {
          label: "Rândul proiectului",
          text: "Numărul, denumirea, obiectul, etapa, starea, managerul și sfârșitul planificat. Apăsați pe număr ca să deschideți proiectul.",
        },
        {
          label: "Mai Mult",
          text: "Meniul proiectului: „Editează”, „Pas Înapoi”, „Suspendă” sau „Reia” și „Anulează Proiectul”. Pasul înapoi și anularea cer un motiv.",
        },
        {
          label: "Finalizează (etapa)",
          text: "Încheie etapa curentă și o începe pe următoarea. La ultima etapă butonul se numește „Finalizează Proiectul”. Apare doar la un proiect activ.",
        },
        {
          label: "Etapele proiectului",
          text: "Configurare, Comandă, Aprovizionare, Montaj. Etapa curentă e evidențiată, cele gata au data, iar eticheta galbenă arată cererile de achiziție ale etapei care încă așteaptă bunurile.",
        },
        {
          label: "Pașii configurării",
          text: "„Construcția puțului” și „Proiectul de instalare”, cu starea „Neînceput”, „În lucru” sau „Gata” (butonul „Schimbă”). Dacă proiectul vine dintr-un contract de vânzare, tot aici se vede avansul.",
        },
        {
          label: "Sarcini / Istoric / Avize / Detalii",
          text: "Filele proiectului. „Istoric” notează fiecare schimbare, „Detalii” arată datele proiectului, legăturile la oferta și contractul de vânzare și fișierele.",
        },
        {
          label: "Sarcină Nouă",
          text: "Adaugă o sarcină la o etapă și o atribuie unei persoane, unui departament sau ambelor, cu termen și descriere.",
        },
        {
          label: "Sarcini pe etape",
          text: "Sarcinile pe coloane, după etapă. Apăsați pe o sarcină ca s-o deschideți: acolo sunt comentariile, fișierele și butoanele „Marchează Gata”, „Atribuie”, „Anulează Sarcina”. Sarcina se poate trage la altă etapă. Sub panou e cardul „Cereri De Achiziție”.",
        },
        {
          label: "Adaugă aviz",
          text: "Adaugă avizul încă unei autorități. Fiecare proiect nou începe deja cu avizele CTSiC și INST.",
        },
        {
          label: "Tabla avizelor",
          text: "Coloanele „De pregătit”, „Depus”, „Aprobat”, „Respins”. Pe card sunt responsabilul, numărul documentului și datele; pictogramele de pe card deschid editarea, fișierele (cererea și scanarea) și anularea cu motiv.",
        },
      ],
      howTo: [
        {
          title: "Cum creați un proiect",
          steps: [
            "Pe pagina „Proiecte” apăsați „Proiect Nou”.",
            "Introduceți denumirea și găsiți obiectul după client sau adresă.",
            "La dorință alegeți managerul, datele planificate și adăugați o descriere.",
            "Salvați: se deschide pagina proiectului nou, la etapa „Configurare”.",
          ],
        },
        {
          title: "Cum treceți proiectul la etapa următoare",
          steps: [
            "Deschideți proiectul și verificați că sarcinile etapei sunt făcute.",
            "Apăsați „Finalizează” cu numele etapei curente și confirmați.",
            "Etapa curentă se marchează gata, următoarea începe. Dacă ați greșit, „Mai Mult” > „Pas Înapoi” cu un motiv redeschide etapa.",
          ],
          note: "Din „Configurare” în „Comandă” proiectul trece doar când avansul din contractul de vânzare e achitat integral; fără el, doar contabilul îl poate trece, cu un motiv. Înainte de „Montaj”, în Graficul de montaj trebuie să fie repartizat cel puțin un montator.",
        },
        {
          title: "Cum țineți avizele",
          steps: [
            "Deschideți fila „Avize”.",
            "Cu pictograma de editare indicați responsabilul, numărul documentului și datele depunerii și primirii.",
            "Trageți cardul pe coloane pe măsură ce avizul avansează și atașați fișierele cu agrafa.",
            "Când toate avizele sunt aprobate sau anulate, schimbați pasul „Proiectul de instalare” în „Gata”.",
          ],
        },
        {
          title: "Cum cereți materiale pentru o etapă",
          steps: [
            "Deschideți proiectul: apăsați numele lui din listă.",
            "Deschideți proiectul: apăsați numărul lui din listă.",
            "În fila „Sarcini”, sub panou, în cardul „Cereri De Achiziție”, apăsați „Cere Materiale”.",
            "Alegeți etapa, adăugați pozițiile cu cantitatea și unitatea, la dorință termenul și cumpărătorul.",
            "Trimiteți: cererea apare la aprovizionare, în „Cereri De Achiziție”, și în cardul proiectului.",
          ],
        },
      ],
      statuses: [
        { label: "Activ", text: "Lucrul pe proiect merge, etapele se pot finaliza." },
        {
          label: "Suspendat",
          text: "Lucrul e oprit până la reluare. Etapa nu se schimbă, dar sarcinile și avizele se pot ține.",
        },
        { label: "Finalizat", text: "Toate etapele sunt gata. Pasul înapoi redeschide „Montaj”." },
        { label: "Anulat", text: "Proiectul e închis cu un motiv și dispare de pe panou." },
      ],
      mistakes: [
        {
          problem: "Lipsesc butoanele „Mai Mult” și „Finalizează”.",
          fix: "Nu gestionați proiecte, sau proiectul e suspendat, finalizat ori anulat. Un proiect suspendat trebuie întâi reluat.",
        },
        {
          problem: "„Proiectul de instalare” nu se poate pune pe „Gata”.",
          fix: "Nu toate avizele sunt aprobate sau anulate. Duceți-le la capăt în fila „Avize”.",
        },
        {
          problem: "Proiectul nu trece din „Configurare” în „Comandă”.",
          fix: "Avansul nu e încă achitat integral. Așteptați plata sau rugați contabilul să treacă proiectul cu un motiv.",
        },
      ],
    },
    en: {
      title: "Projects",
      captions: [
        "The project list: the List and Board tabs, search with filters and the New Project button.",
        "A project page: the stage buttons, the stage strip, the configuration steps and the task board by stage.",
        "The Permits tab: permit cards by column and the Add Permit button.",
      ],
      purpose:
        "Here the company runs its elevator installation projects: from configuration through ordering and procurement to installation. Each project has a page with its stages, configuration steps, permits (avize), tasks, history and files.",
      access: [
        "Every office role sees it: Management, Accounting, Sales, Legal, Procurement, Installation, Project Managers, the Head Of Servicing and administrators. Technicians do not see projects.",
        "Creating and editing a project, moving it between stages, putting it on hold, cancelling it, changing configuration steps and keeping permits: Project Manager, Management, Administrator and Global Admin.",
        "Installation and the Head Of Installation may also add, assign and move any task. Everyone else works only on their own tasks and their department's: moving them, marking them done, commenting.",
        "Prepayment amounts show only to Accounting and to those who see sales contracts; others see only Paid or Not paid.",
      ],
      screen: [
        {
          label: "List / Board",
          text: "List shows every project in a table. Board shows the open projects in columns by stage; on the board a project is not dragged, the stage changes on the project page.",
        },
        {
          label: "Search and filters",
          text: "Search by number, title or site, and the Stage, Status and Overdue Tasks filters.",
        },
        {
          label: "New Project",
          text: "Creates a project: title, site (client and address), manager, planned dates and description. The project starts at the Configuration stage.",
        },
        {
          label: "Project row",
          text: "Number, title, site, stage, status, manager and planned end. Click the number to open the project.",
        },
        {
          label: "More",
          text: "The project menu: Edit, Step Back, Put On Hold or Resume, and Cancel Project. Step Back and Cancel Project ask for a reason.",
        },
        {
          label: "Complete (stage)",
          text: "Completes the current stage and starts the next. On the last stage the button reads Complete Project. It shows only on an active project.",
        },
        {
          label: "Project stages",
          text: "Configuration, Ordering, Procurement, Installation. The current stage is highlighted, finished ones show their date, and a yellow tag counts the stage's purchase requests still waiting for goods.",
        },
        {
          label: "Configuration steps",
          text: "Shaft Construction and Installation Design, each Not Started, In Progress or Done (the Change button). When the project came from a sales contract, the Prepayment shows here too.",
        },
        {
          label: "Tasks / History / Permits / Details",
          text: "The project's tabs. History records every change; Details shows the project data, links to the sales offer and contract, and the files.",
        },
        {
          label: "New Task",
          text: "Adds a task to a stage and gives it to a person, a department or both, with a due day and a description.",
        },
        {
          label: "Tasks by stage",
          text: "Tasks in columns by stage. Click a task to open it: comments, files and the Mark Done, Assign and Cancel Task buttons. A task can be dragged to another stage. Below the board is the Purchase Requests card.",
        },
        {
          label: "Add Permit",
          text: "Adds a permit from one more authority. Every new project already starts with the CTSiC and INST permits.",
        },
        {
          label: "Permits board",
          text: "Columns To Prepare, Submitted, Approved, Rejected. A card shows the responsible person, the document number and the dates; its icons open editing, the files (the application and the scan) and cancelling with a reason.",
        },
      ],
      howTo: [
        {
          title: "How to create a project",
          steps: [
            "On the Projects page, click “New Project”.",
            "Type the title and find the site by client or address.",
            "Optionally pick the manager and the planned dates, and add a description.",
            "Save: the new project's page opens at the Configuration stage.",
          ],
        },
        {
          title: "How to move a project to the next stage",
          steps: [
            "Open the project and check that the stage's tasks are done.",
            "Click “Complete” with the current stage's name and confirm.",
            "The current stage is marked done and the next one starts. If it was a mistake, More > Step Back with a reason opens the stage again.",
          ],
          note: "A project leaves Configuration for Ordering only when the sales contract's prepayment is paid in full; until then only the accountant can let it through, with a reason. Before Installation, at least one installer must be on the Installation Roster.",
        },
        {
          title: "How to keep the permits",
          steps: [
            "Open the Permits tab.",
            "With the edit icon, set the responsible person, the document number and the submitted and received dates.",
            "Drag the card from column to column as the permit goes through, and attach files with the paper clip.",
            "When every permit is approved or cancelled, change the Installation Design step to Done.",
          ],
        },
        {
          title: "How to request materials for a stage",
          steps: [
            "Open the project: click its name in the list.",
            "Open the project: click its number in the list.",
            "On the Tasks tab, below the board, in the Purchase Requests card, click “Request Materials”.",
            "Pick the stage, add the items with quantity and unit, and optionally the needed-by day and the buyer.",
            "Send: the request appears in Procurement's Purchase Requests and in the project's card.",
          ],
        },
      ],
      statuses: [
        { label: "Active", text: "Work on the project goes on; stages can be completed." },
        {
          label: "On Hold",
          text: "Work is stopped until the project is resumed. The stage does not change, but tasks and permits can still be kept.",
        },
        { label: "Completed", text: "All stages are done. Step Back opens Installation again." },
        { label: "Cancelled", text: "The project is closed with a reason and leaves the board." },
      ],
      mistakes: [
        {
          problem: "There are no More and Complete buttons.",
          fix: "You don't manage projects, or the project is on hold, completed or cancelled. Resume a project on hold first.",
        },
        {
          problem: "Installation Design can't be set to Done.",
          fix: "Not every permit is approved or cancelled. Finish them on the Permits tab.",
        },
        {
          problem: "The project won't move from Configuration to Ordering.",
          fix: "The prepayment is not paid in full yet. Wait for the payment, or ask the accountant to let the project through with a reason.",
        },
      ],
    },
  },
};
