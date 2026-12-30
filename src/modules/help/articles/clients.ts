import type { HelpArticle } from "../engine/article";

/** Register > Clients: the client list and one client's page (ADR-100). */
export const clients: HelpArticle = {
  id: "clients",
  section: "register",
  routes: ["/register/clients", "/register/clients/[id]"],
  permissions: ["register.read"],
  related: ["contract-files", "elevators", "contracts", "receivables"],
  screenshots: ["list", "client", "client-more"],
  guides: [
    {
      id: "add-client",
      howTo: 1,
      permissions: ["register.client.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "clients.new" },
        {
          textStep: 1,
          page: "/register/clients",
          target: "clients.register-search",
          optional: true,
        },
        { textStep: 2, page: "/register/clients", target: "create-client.legalAddress" },
        { textStep: 2, page: "/register/clients", target: "create-client.submit" },
      ],
    },
    {
      id: "add-elevator",
      howTo: 2,
      permissions: ["register.building.write", "register.elevator.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 0, page: "/register/clients/[id]", target: "buildings.new" },
        { textStep: 1, page: "/register/clients/[id]", target: "add-building.type" },
        { textStep: 1, page: "/register/clients/[id]", target: "add-building.submit" },
        { textStep: 2, page: "/register/clients/[id]", target: "elevators.new" },
        { textStep: 2, page: "/register/clients/[id]", target: "add-elevator.kind" },
        { textStep: 2, page: "/register/clients/[id]", target: "add-elevator.submit" },
      ],
    },
    {
      id: "add-bank-account",
      howTo: 3,
      permissions: ["register.client.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.tab.bank" },
        { textStep: 0, page: "/register/clients/[id]", target: "clients.bank-new" },
        { textStep: 0, page: "/register/clients/[id]", target: "add-bank.iban" },
        { textStep: 0, page: "/register/clients/[id]", target: "add-bank.submit" },
        { textStep: 2, page: "/register/clients/[id]", target: "clients.tab.contacts" },
        { textStep: 2, page: "/register/clients/[id]", target: "clients.contact-new" },
        { textStep: 2, page: "/register/clients/[id]", target: "contact.fullName" },
        { textStep: 2, page: "/register/clients/[id]", target: "contact.submit" },
      ],
    },
    {
      id: "archive-client",
      howTo: 4,
      permissions: ["register.client.write"],
      steps: [
        { textStep: 0, page: "/register/clients", target: "table.register-clients" },
        { textStep: 1, page: "/register/clients/[id]", target: "clients.archive" },
        { textStep: 1, page: "/register/clients/[id]", target: "clients.archive-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Клиенты",
      captions: [
        "Список клиентов: вкладки по типу договора, поиск, фильтр «Состояние» и кнопка «Добавить Клиента».",
        "Страница клиента: шапка с IDNO и адресом, вкладки с домами, лифтами, договорами, счетами и контактами.",
        "Ниже на странице клиента: данные компании, госреестр, почта и история изменений.",
      ],
      purpose:
        "Здесь собраны все компании и ассоциации, которых мы обслуживаем: их дома, лифты, договоры, банковские счета и контакты. С карточки клиента начинается всё остальное: из его домов добавляют лифты, из его договоров считаются ежемесячные оплаты и акты.",
      access: [
        "Список и страницу клиента видят все сотрудники.",
        "Добавлять и менять клиентов, их банковские счета и контакты, а также отправлять клиента в архив могут Администратор, Бухгалтерия, Руководитель Обслуживания, Продажи и Главный Администратор.",
        "Добавлять и менять дома могут Бухгалтерия, Руководитель Обслуживания и Продажи. Тип дома (жилой или коммерческий) меняет только Бухгалтерия, потому что от него зависит НДС.",
        "Лифты в дом добавляют Руководитель Обслуживания и Монтаж, новые договоры заводят Бухгалтерия и Юрист.",
        "Блок «Госреестр» видят офисные роли с доступом к госреестру. Блок «История» видят Администратор, Руководство и Бухгалтерия.",
      ],
      screen: [
        {
          label: "Все / Обслуживание / Монтаж",
          text: "Все клиенты или только те, у кого есть действующий договор на обслуживание или на монтаж.",
        },
        { label: "Поиск по названию или IDNO", text: "Ищет клиента по названию или по IDNO." },
        {
          label: "Состояние",
          text: "Фильтр: «Действующий» или «В архиве». Без фильтра архивные клиенты в список не попадают.",
        },
        {
          label: "Добавить Клиента",
          text: "Открывает форму нового клиента. Поле «Найти в госреестре» вверху формы заполняет реквизиты по названию или IDNO.",
        },
        {
          label: "Строка клиента",
          text: "Юридическое и краткое название, IDNO, число домов и лифтов, тип договора и состояние. Любой столбец сортируется. Нажмите на строку, чтобы открыть клиента.",
        },
        {
          label: "Шапка клиента",
          text: "Название, IDNO и юридический адрес. Кнопки «Изменить» и «В архив» видят те, кто может менять клиента.",
        },
        {
          label: "Дома / Лифты / Договоры / Банковские счета / Контакты",
          text: "Вкладки со списками клиента; число рядом показывает, сколько записей в каждой.",
        },
        {
          label: "Дома",
          text: "Дома клиента с адресом, населённым пунктом и числом лифтов. Здесь кнопки «Добавить дом», «Добавить лифт», «Изменить» и «Сменить тип».",
        },
        {
          label: "Данные компании",
          text: "Реквизиты: юридическая форма, IDNO, код плательщика НДС, почта, телефон, язык документов и внешний код.",
        },
        {
          label: "Госреестр",
          text: "Что о клиенте говорит госреестр: статус, руководители, учредители, виды деятельности. Отличия от наших данных выделены, кнопка «Обновить Из Реестра» переносит их в карточку.",
        },
        {
          label: "Почта",
          text: "Последние письма с клиентом, только из ваших ящиков и общих ящиков, в которых вы состоите.",
        },
        { label: "История", text: "Кто и когда менял клиента, его дома, контакты и счета." },
      ],
      howTo: [
        {
          title: "Что значит оранжевая строка",
          steps: [
            "Оранжевая полоса и «Нет Файла Договора»: у действующего договора на обслуживание этого клиента нет файла в CRM.",
            "«Нет в Актах: Уточнить»: у клиента есть договор-черновик, которого нет в актах; по нему не делаются начисления.",
            "Фильтр «Файл Договора» оставляет только такие строки. Файлы договоров клиента собраны в карточке «Документы договоров» на его странице.",
          ],
        },
        {
          title: "Как добавить нового клиента",
          steps: [
            "Нажмите «Добавить Клиента».",
            "В поле «Найти в госреестре» введите название или IDNO и выберите компанию: реквизиты заполнятся сами. Если компании нет в реестре, впишите данные вручную.",
            "Проверьте юридический адрес и язык документов, на котором клиент получает акты и счета, и сохраните.",
          ],
          note: "Если клиент с таким IDNO уже есть, форма покажет ссылку на него, чтобы не завести дубль.",
        },
        {
          title: "Как добавить дом и лифт",
          steps: [
            "Откройте клиента, вкладка «Дома», и нажмите «Добавить дом».",
            "Укажите тип здания (обслуживание жилых домов без НДС, коммерческих с НДС), адрес, населённый пункт и при необходимости район.",
            "В строке дома нажмите «Добавить лифт» и заполните данные оборудования. Внутренний код лифта присвоится сам.",
          ],
        },
        {
          title: "Как добавить банковский счёт или контакт",
          steps: [
            "Откройте вкладку «Банковские счета» и нажмите «Добавить счёт»: IBAN начинается с MD и имеет ещё 22 знака.",
            "Если счетов несколько, нажмите «Сделать основным» у нужного.",
            "На вкладке «Контакты» нажмите «Добавить контакт» и отметьте «Получает акты и счета» для того, кому отправлять документы.",
          ],
        },
        {
          title: "Как отправить клиента в архив",
          steps: [
            "Сначала расторгните все действующие договоры клиента.",
            "В шапке клиента нажмите «В архив» и укажите причину.",
          ],
          note: "Клиент в архиве пропадает из списков и больше не меняется. Найти его можно фильтром «Состояние: В архиве».",
        },
      ],
      statuses: [
        {
          label: "Действующий",
          text: "Обычный клиент: его можно менять, добавлять дома и договоры.",
        },
        {
          label: "В архиве",
          text: "Клиент больше не обслуживается. Он скрыт из списков и доступен только для просмотра.",
        },
      ],
      mistakes: [
        {
          problem: "«В архив» не срабатывает: у клиента есть действующий договор.",
          fix: "Откройте договор на вкладке «Договоры» и расторгните его, затем повторите.",
        },
        {
          problem: "После сохранения появилось предупреждение о контрольной цифре IDNO.",
          fix: "Клиент сохранён, но IDNO, скорее всего, введён с ошибкой. Сверьте его со свидетельством о регистрации и исправьте через «Изменить».",
        },
        {
          problem: "Нет кнопок «Изменить», «Добавить дом» или «Новый договор».",
          fix: "Ваша роль может только смотреть эту часть. Попросите коллегу с нужной ролью или администратора.",
        },
      ],
    },
    ro: {
      title: "Clienți",
      captions: [
        "Lista clienților: file după tipul contractului, căutare, filtrul „Stare” și butonul „Adaugă Client”.",
        "Pagina clientului: antetul cu IDNO și adresa, filele cu blocuri, ascensoare, contracte, conturi și persoane de contact.",
        "Mai jos pe pagina clientului: datele companiei, Registrul de Stat, e-mailul și istoricul schimbărilor.",
      ],
      purpose:
        "Aici sunt toate companiile și asociațiile pe care le deservim, cu blocurile, ascensoarele, contractele, conturile bancare și persoanele de contact. De la fișa clientului pornește restul: din blocurile lui se adaugă ascensoarele, iar din contractele lui se calculează plata lunară și actele.",
      access: [
        "Lista și pagina clientului le văd toți angajații.",
        "Clienții, conturile bancare și persoanele de contact le adaugă și le modifică Administrator, Contabilitate, Șef Deservire, Vânzări și Administratorul Global; tot ei pot arhiva un client.",
        "Blocurile le adaugă și le modifică Contabilitate, Șef Deservire și Vânzări. Tipul blocului (locativ sau comercial) îl schimbă doar Contabilitatea, pentru că de el depinde TVA-ul.",
        "Ascensoarele într-un bloc le adaugă Șef Deservire și Montaj, contractele noi le creează Contabilitate și Juridic.",
        "Panoul „Registrul De Stat” îl văd rolurile de birou cu acces la registru. Panoul „Istoric” îl văd Administrator, Conducere și Contabilitate.",
      ],
      screen: [
        {
          label: "Toți / Deservire / Instalare",
          text: "Toți clienții sau doar cei cu un contract în vigoare de deservire sau de instalare.",
        },
        {
          label: "Căutați după denumire sau IDNO",
          text: "Caută clientul după denumire sau după IDNO.",
        },
        {
          label: "Stare",
          text: "Filtru: „Activ” sau „Arhivat”. Fără filtru, clienții arhivați nu apar în listă.",
        },
        {
          label: "Adaugă Client",
          text: "Deschide formularul unui client nou. Câmpul „Căutați în Registrul de stat” de sus completează datele după denumire sau IDNO.",
        },
        {
          label: "Rândul clientului",
          text: "Denumirea juridică și cea scurtă, IDNO, numărul de blocuri și ascensoare, tipul contractului și starea. Orice coloană se poate sorta. Apăsați rândul pentru a deschide clientul.",
        },
        {
          label: "Antetul clientului",
          text: "Denumirea, IDNO și adresa juridică. Butoanele „Editează” și „Arhivează” le vede cine poate modifica clientul.",
        },
        {
          label: "Blocuri / Ascensoare / Contracte / Conturi bancare / Persoane de contact",
          text: "File cu listele clientului; cifra de alături arată câte înregistrări are fiecare.",
        },
        {
          label: "Blocuri",
          text: "Blocurile clientului cu adresa, localitatea și numărul de ascensoare. Aici sunt butoanele „Adaugă bloc”, „Adaugă ascensor”, „Editează” și „Schimbă tipul”.",
        },
        {
          label: "Datele companiei",
          text: "Rechizitele: forma juridică, IDNO, codul de plătitor TVA, e-mailul, telefonul, limba documentelor și referința externă.",
        },
        {
          label: "Registrul De Stat",
          text: "Ce spune Registrul de stat despre client: statutul, conducătorii, fondatorii, activitățile. Diferențele față de datele noastre sunt evidențiate, iar „Actualizează Din Registru” le copiază în fișă.",
        },
        {
          label: "E-mail",
          text: "Ultimele mesaje cu clientul, doar din cutiile dvs. și din cutiile comune din care faceți parte.",
        },
        {
          label: "Istoric",
          text: "Cine și când a modificat clientul, blocurile, persoanele de contact și conturile lui.",
        },
      ],
      howTo: [
        {
          title: "Ce înseamnă un rând portocaliu",
          steps: [
            "Bara portocalie și „Fără Fișier de Contract”: contractul de deservire în vigoare al clientului nu are fișier în CRM.",
            "„Nu e în Acte: de Verificat”: clientul are un contract-ciornă care nu este în acte; nu se facturează.",
            "Filtrul „Fișier Contract” lasă doar aceste rânduri. Fișierele contractelor clientului sunt în cardul „Documentele contractelor” de pe pagina lui.",
          ],
        },
        {
          title: "Cum adăugați un client nou",
          steps: [
            "Apăsați „Adaugă Client”.",
            "În câmpul „Căutați în Registrul de stat” scrieți denumirea sau IDNO și alegeți compania: datele se completează singure. Dacă firma nu e în registru, scrieți datele de mână.",
            "Verificați adresa juridică și limba în care clientul primește actele și facturile, apoi salvați.",
          ],
          note: "Dacă există deja un client cu același IDNO, formularul arată un link spre el, ca să nu creați o dublură.",
        },
        {
          title: "Cum adăugați un bloc și un ascensor",
          steps: [
            "Deschideți clientul, fila „Blocuri”, și apăsați „Adaugă bloc”.",
            "Alegeți tipul clădirii (deservirea blocurilor locative e fără TVA, a clădirilor comerciale cu TVA), adresa, localitatea și, la nevoie, sectorul.",
            "În rândul blocului apăsați „Adaugă ascensor” și completați datele echipamentului. Codul intern al ascensorului se dă automat.",
          ],
        },
        {
          title: "Cum adăugați un cont bancar sau o persoană de contact",
          steps: [
            "Deschideți fila „Conturi bancare” și apăsați „Adaugă cont bancar”: IBAN-ul începe cu MD, urmat de 22 de caractere.",
            "Dacă sunt mai multe conturi, apăsați „Fă principal” la cel potrivit.",
            "În fila „Persoane de contact” apăsați „Adaugă persoană de contact” și bifați „Primește actele și facturile” pentru cine primește documentele.",
          ],
        },
        {
          title: "Cum arhivați un client",
          steps: [
            "Mai întâi reziliați toate contractele active ale clientului.",
            "În antetul clientului apăsați „Arhivează” și scrieți motivul.",
          ],
          note: "Un client arhivat dispare din liste și nu mai poate fi modificat. Îl găsiți cu filtrul „Stare: Arhivat”.",
        },
      ],
      statuses: [
        {
          label: "Activ",
          text: "Client obișnuit: se poate modifica, i se pot adăuga blocuri și contracte.",
        },
        {
          label: "Arhivat",
          text: "Clientul nu mai este deservit. E ascuns din liste și poate fi doar vizualizat.",
        },
      ],
      mistakes: [
        {
          problem: "„Arhivează” nu merge: clientul are un contract activ.",
          fix: "Deschideți contractul din fila „Contracte”, reziliați-l, apoi încercați din nou.",
        },
        {
          problem: "După salvare apare un avertisment despre cifra de control a IDNO.",
          fix: "Clientul s-a salvat, dar IDNO-ul pare greșit. Verificați-l în certificatul de înregistrare și corectați-l cu „Editează”.",
        },
        {
          problem: "Lipsesc butoanele „Editează”, „Adaugă bloc” sau „Contract nou”.",
          fix: "Rolul dvs. poate doar vedea această parte. Cereți ajutorul unui coleg cu rolul potrivit sau al administratorului.",
        },
      ],
    },
    en: {
      title: "Clients",
      captions: [
        "The client list: tabs by contract kind, the search, the State filter and the Add Client button.",
        "A client's page: the header with IDNO and address, and the tabs with buildings, elevators, contracts, bank accounts and contacts.",
        "Further down a client's page: company details, the State Register, email and the history of changes.",
      ],
      purpose:
        "Here are all the companies and associations we service, with their buildings, elevators, contracts, bank accounts and contacts. Everything else starts from the client: elevators are added from its buildings, and its contracts drive the monthly fees and statements.",
      access: [
        "Every staff member sees the list and the client pages.",
        "Administrator, Accounting, Head Of Servicing, Sales and the Global Admin add and change clients, their bank accounts and contacts, and may archive a client.",
        "Accounting, Head Of Servicing and Sales add and change buildings. Only Accounting changes a building's type (residential or commercial), because it decides VAT.",
        "Head Of Servicing and Installation add elevators to a building; Accounting and Legal create new contracts.",
        "Office roles with access to the state register see the State Register panel. Administrator, Management and Accounting see the History card.",
      ],
      screen: [
        {
          label: "All / Maintenance / Installation",
          text: "All clients, or only those with a running maintenance or installation contract.",
        },
        { label: "Search by name or IDNO", text: "Finds a client by name or IDNO." },
        {
          label: "State",
          text: "Filter: Current or Archived. Without it, archived clients stay out of the list.",
        },
        {
          label: "Add Client",
          text: "Opens the new client form. The “Find in the State Register” field at its top fills in the details from a name or IDNO.",
        },
        {
          label: "Client row",
          text: "Legal and short name, IDNO, number of buildings and elevators, agreement and state. Every column sorts. Click the row to open the client.",
        },
        {
          label: "Client header",
          text: "Name, IDNO and legal address. The Edit and Archive buttons show for those who may change the client.",
        },
        {
          label: "Buildings / Elevators / Contracts / Bank accounts / Contacts",
          text: "Tabs with the client's lists; the number beside each says how many entries it has.",
        },
        {
          label: "Buildings",
          text: "The client's buildings with address, locality and number of elevators. Here are “Add building”, “Add elevator”, “Edit” and “Change type”.",
        },
        {
          label: "Company details",
          text: "Legal form, IDNO, VAT payer code, email, phone, language of documents and external reference.",
        },
        {
          label: "State Register",
          text: "What the state register says about the client: status, leaders, founders, activities. Differences from our data are highlighted, and “Update From Register” copies them into the client.",
        },
        {
          label: "Email",
          text: "The latest email with the client, only from your own mailboxes and the shared inboxes you belong to.",
        },
        {
          label: "History",
          text: "Who changed the client, its buildings, contacts and bank accounts, and when.",
        },
      ],
      howTo: [
        {
          title: "What an orange row means",
          steps: [
            'An orange bar and "No Contract File": the client\'s live maintenance contract has no file in the CRM.',
            '"Not In Acts: Check": the client has a draft contract that is not in the statements of works; it is never billed.',
            'The "Contract File" filter keeps only those rows. The client\'s contract files are in the "Contract documents" card on its page.',
          ],
        },
        {
          title: "How to add a new client",
          steps: [
            "Click “Add Client”.",
            "In “Find in the State Register”, type the name or IDNO and pick the company: the details fill in by themselves. If the company is not in the register, type them by hand.",
            "Check the legal address and the language of documents the client receives statements and invoices in, then save.",
          ],
          note: "If a client with this IDNO already exists, the form links to it, so you don't create a duplicate.",
        },
        {
          title: "How to add a building and an elevator",
          steps: [
            "Open the client, the Buildings tab, and click “Add building”.",
            "Choose the building type (servicing is VAT-exempt in residential buildings, not in commercial ones), the address, the locality and, if needed, the district.",
            "On the building's row click “Add elevator” and fill in the equipment. The elevator's internal code is given automatically.",
          ],
        },
        {
          title: "How to add a bank account or a contact",
          steps: [
            "Open the Bank accounts tab and click “Add bank account”: the IBAN is MD followed by 22 characters.",
            "If there are several accounts, click “Make primary” on the right one.",
            "On the Contacts tab click “Add contact” and tick “Receives statements and invoices” for the person who gets the documents.",
          ],
        },
        {
          title: "How to archive a client",
          steps: [
            "First terminate every active contract of the client.",
            "In the client's header click “Archive” and give the reason.",
          ],
          note: "An archived client leaves the lists and can no longer be changed. Find it with the filter State: Archived.",
        },
      ],
      statuses: [
        {
          label: "Current",
          text: "A normal client: it can be changed and get buildings and contracts.",
        },
        {
          label: "Archived",
          text: "The client is no longer serviced. It is hidden from the lists and is read-only.",
        },
      ],
      mistakes: [
        {
          problem: "Archive fails: the client has an active contract.",
          fix: "Open the contract on the Contracts tab, terminate it, then try again.",
        },
        {
          problem: "After saving, a warning says the IDNO check digit does not match.",
          fix: "The client was saved, but the IDNO is probably mistyped. Check it against the registration certificate and correct it with Edit.",
        },
        {
          problem: "There are no Edit, Add building or New contract buttons.",
          fix: "Your role can only view that part. Ask a colleague with the right role, or an administrator.",
        },
      ],
    },
  },
};
