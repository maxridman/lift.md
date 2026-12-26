import type { HelpArticle } from "../engine/article";

/** Procurement > Suppliers: who procurement orders from (ADR-058). */
export const suppliers: HelpArticle = {
  id: "suppliers",
  section: "projects",
  routes: ["/procurement/suppliers"],
  permissions: ["procurement.read"],
  related: ["purchase-requests", "tenders"],
  screenshots: ["list"],
  guides: [
    {
      id: "add-supplier",
      howTo: 0,
      permissions: ["procurement.manage"],
      steps: [
        { textStep: 0, page: "/procurement/suppliers", target: "suppliers.new" },
        { textStep: 1, page: "/procurement/suppliers", target: "supplier.name" },
        { textStep: 2, page: "/procurement/suppliers", target: "supplier.submit" },
      ],
    },
    {
      id: "archive-supplier",
      howTo: 1,
      permissions: ["procurement.manage"],
      steps: [
        { textStep: 0, page: "/procurement/suppliers", target: "suppliers.archive" },
        { textStep: 1, page: "/procurement/suppliers", target: "suppliers.archive-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Поставщики",
      captions: [
        "Список поставщиков: кнопка «Новый Поставщик», строка, статус и кнопки изменения.",
      ],
      purpose:
        "Список фирм, у которых снабжение заказывает материалы и оборудование. Поставщика выбирают при заказе по заявке на закупку, поэтому здесь держат актуальные название, IDNO и контакты.",
      access: [
        "Видят все, у кого есть доступ к снабжению: Администратор, Руководство, Бухгалтерия, Руководитель Обслуживания, Руководитель Проектов, Монтаж, Начальник монтажа, Закупки и Главный Администратор.",
        "Добавлять, изменять и отправлять поставщиков в архив могут Закупки и Администратор.",
      ],
      screen: [
        {
          label: "Новый Поставщик",
          text: "Открывает форму: название, IDNO, телефон, email и примечание. Обязательно только название.",
        },
        {
          label: "Строка поставщика",
          text: "Название, IDNO, телефон и email. В списке и активные, и архивные поставщики.",
        },
        {
          label: "Статус",
          text: "«Активен» — можно выбрать для новых заказов. «В Архиве» — остаётся в прошлых заявках, но для новых заказов не предлагается.",
        },
        {
          label: "Изменить / В Архив",
          text: "Кнопки у активного поставщика. «Изменить» открывает ту же форму, «В Архив» спрашивает подтверждение.",
        },
      ],
      howTo: [
        {
          title: "Как добавить поставщика",
          steps: [
            "Нажмите «Новый Поставщик».",
            "Введите название и, если знаете, IDNO, телефон и email.",
            "Сохраните: поставщик сразу доступен при заказе по заявке на закупку.",
          ],
        },
        {
          title: "Как убрать поставщика, с которым больше не работаем",
          steps: [
            "Найдите его строку и нажмите «В Архив».",
            "Подтвердите. Прошлые заявки сохранят его имя, а новые заказы его уже не предложат.",
          ],
          note: "Вернуть поставщика из архива в CRM нельзя, поэтому архивируйте только тех, с кем больше не работаете.",
        },
      ],
      statuses: [
        { label: "Активен", text: "Поставщика можно выбрать для заказа." },
        { label: "В Архиве", text: "Только в истории прошлых заявок." },
      ],
      mistakes: [
        {
          problem: "Не сохраняется: IDNO уже занят.",
          fix: "Поставщик с таким IDNO уже есть в списке. Найдите его и при необходимости измените.",
        },
        {
          problem: "Нет кнопок «Новый Поставщик» и «Изменить».",
          fix: "У вас доступ только для просмотра. Список ведут Закупки.",
        },
      ],
    },
    ro: {
      title: "Furnizori",
      captions: [
        "Lista furnizorilor: butonul Furnizor Nou, un rând, starea și butoanele de modificare.",
      ],
      purpose:
        "Lista firmelor de la care aprovizionarea comandă materiale și echipament. Furnizorul se alege la comanda unei cereri de achiziție, de aceea aici se țin la zi denumirea, IDNO-ul și contactele.",
      access: [
        "O văd toți cei cu acces la aprovizionare: Administrator, Conducere, Contabilitate, Șef Deservire, Manager De Proiect, Montaj, Șef Montaj, Achiziții și Administrator Global.",
        "Achiziții și Administrator adaugă, modifică și arhivează furnizori.",
      ],
      screen: [
        {
          label: "Furnizor Nou",
          text: "Deschide formularul: denumire, IDNO, telefon, email și notă. Obligatorie e doar denumirea.",
        },
        {
          label: "Rândul furnizorului",
          text: "Denumirea, IDNO, telefonul și emailul. Lista are atât furnizori activi, cât și arhivați.",
        },
        {
          label: "Stare",
          text: "„Activ” se poate alege pentru comenzi noi. „Arhivat” rămâne pe cererile trecute, dar nu mai e propus pentru comenzi noi.",
        },
        {
          label: "Editează / Arhivează",
          text: "Butoanele unui furnizor activ. „Editează” deschide același formular, „Arhivează” cere confirmare.",
        },
      ],
      howTo: [
        {
          title: "Cum adăugați un furnizor",
          steps: [
            "Apăsați „Furnizor Nou”.",
            "Introduceți denumirea și, dacă le știți, IDNO, telefonul și emailul.",
            "Salvați: furnizorul e imediat disponibil la comanda unei cereri de achiziție.",
          ],
        },
        {
          title: "Cum scoateți un furnizor cu care nu mai lucrăm",
          steps: [
            "Găsiți rândul lui și apăsați „Arhivează”.",
            "Confirmați. Cererile trecute îi păstrează numele, iar comenzile noi nu-l mai propun.",
          ],
          note: "Un furnizor nu se poate scoate din arhivă în CRM, așa că arhivați doar furnizorii cu care nu mai lucrați.",
        },
      ],
      statuses: [
        { label: "Activ", text: "Furnizorul se poate alege pentru o comandă." },
        { label: "Arhivat", text: "Doar în istoricul cererilor trecute." },
      ],
      mistakes: [
        {
          problem: "Nu se salvează: IDNO-ul e deja folosit.",
          fix: "Un furnizor cu acest IDNO e deja în listă. Găsiți-l și modificați-l dacă e nevoie.",
        },
        {
          problem: "Lipsesc butoanele „Furnizor Nou” și „Editează”.",
          fix: "Aveți acces doar pentru vizualizare. Lista o ține Achiziții.",
        },
      ],
    },
    en: {
      title: "Suppliers",
      captions: [
        "The supplier list: the New Supplier button, a row, its status and the change buttons.",
      ],
      purpose:
        "The firms procurement orders materials and equipment from. A supplier is chosen when a purchase request is ordered, so the name, IDNO and contacts are kept up to date here.",
      access: [
        "Everyone with access to procurement sees it: Administrator, Management, Accounting, Head Of Servicing, Project Manager, Installation, Head Of Installation, Procurement and the Global Admin.",
        "Procurement and Administrator add, edit and archive suppliers.",
      ],
      screen: [
        {
          label: "New Supplier",
          text: "Opens the form: name, IDNO, phone, email and note. Only the name is required.",
        },
        {
          label: "Supplier row",
          text: "Name, IDNO, phone and email. The list holds both active and archived suppliers.",
        },
        {
          label: "Status",
          text: "Active can be chosen for new orders. Archived stays on past requests but is no longer offered for new orders.",
        },
        {
          label: "Edit / Archive",
          text: "The buttons of an active supplier. Edit opens the same form; Archive asks to confirm.",
        },
      ],
      howTo: [
        {
          title: "How to add a supplier",
          steps: [
            "Click “New Supplier”.",
            "Type the name and, if you know them, the IDNO, phone and email.",
            "Save: the supplier can be chosen at once when ordering a purchase request.",
          ],
        },
        {
          title: "How to retire a supplier we no longer use",
          steps: [
            "Find its row and click “Archive”.",
            "Confirm. Past requests keep its name, and new orders no longer offer it.",
          ],
          note: "The CRM can't take a supplier out of the archive, so archive only suppliers you no longer use.",
        },
      ],
      statuses: [
        { label: "Active", text: "The supplier can be chosen for an order." },
        { label: "Archived", text: "Only in the history of past requests." },
      ],
      mistakes: [
        {
          problem: "It doesn't save: the IDNO is taken.",
          fix: "A supplier with this IDNO is already in the list. Find it and edit it if needed.",
        },
        {
          problem: "There are no “New Supplier” and “Edit” buttons.",
          fix: "Your access is read-only. Procurement keeps the list.",
        },
      ],
    },
  },
};
