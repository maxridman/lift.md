import type { HelpArticle } from "../engine/article";

/** Finance > Billing settings: Company Details, VAT Rules, Receivable Types (ADR-021, ADR-052, ADR-074). */
export const billingSettings: HelpArticle = {
  id: "billing-settings",
  section: "finance",
  routes: [
    "/billing/settings/company",
    "/billing/settings/vat",
    "/billing/settings/receivable-types",
  ],
  permissions: ["billing.read", "billing.receivable_type.manage"],
  related: ["billing-periods", "receivables", "payments", "efactura"],
  screenshots: ["company", "vat", "types"],
  guides: [
    {
      id: "edit-company-details",
      howTo: 0,
      permissions: ["billing.vat_rule.write"],
      steps: [
        { textStep: 0, page: "/billing/settings/company", target: "company.edit" },
        { textStep: 1, page: "/billing/settings/company", target: "company-profile.legalName" },
        { textStep: 2, page: "/billing/settings/company", target: "company-profile.submit" },
      ],
    },
    {
      id: "add-vat-rule",
      howTo: 1,
      permissions: ["billing.vat_rule.write"],
      steps: [
        { textStep: 0, page: "/billing/settings/vat", target: "vat.new" },
        { textStep: 1, page: "/billing/settings/vat", target: "vat-rule.buildingType" },
        { textStep: 1, page: "/billing/settings/vat", target: "vat-rule.lineKind" },
        { textStep: 1, page: "/billing/settings/vat", target: "vat-rule.treatment" },
        { textStep: 1, page: "/billing/settings/vat", target: "vat-rule.rateBp" },
        { textStep: 2, page: "/billing/settings/vat", target: "vat-rule.effectiveFrom" },
        { textStep: 2, page: "/billing/settings/vat", target: "vat-rule.submit" },
      ],
    },
    {
      id: "add-receivable-type",
      howTo: 2,
      permissions: ["billing.receivable_type.manage"],
      steps: [
        { textStep: 0, page: "/billing/settings/receivable-types", target: "receivable-types.new" },
        {
          textStep: 0,
          page: "/billing/settings/receivable-types",
          target: "add-receivable-type.name",
        },
        {
          textStep: 0,
          page: "/billing/settings/receivable-types",
          target: "add-receivable-type.submit",
        },
      ],
    },
  ],
  text: {
    ru: {
      title: "Настройки Биллинга",
      captions: [
        "Данные Компании: реквизиты, которые печатаются на актах и счетах.",
        "Правила НДС: режим и ставка по типу здания и типу строки, с датой начала.",
        "Типы Задолженностей: встроенные и добавленные типы и кнопка «Изменить».",
      ],
      purpose:
        "Три окна настроек, от которых зависят акты выполненных работ и счета. «Данные Компании» печатаются на каждом документе, «Правила НДС» решают, какой НДС применяется к строке, а «Типы Задолженностей» дают список, за что может быть задолженность или платёж.",
      access: [
        "Данные компании и правила НДС видят все, у кого есть доступ к разделу «Биллинг» (Бухгалтерия, Руководство, Главный Администратор).",
        "Менять данные компании и добавлять правила НДС могут Бухгалтерия и Главный Администратор.",
        "Типы задолженностей добавляют, переименовывают и архивируют Бухгалтерия, Администратор и Главный Администратор. Администратор видит только это окно из трёх.",
      ],
      screen: [
        {
          label: "Изменить данные компании / Добавить данные компании",
          text: "Открывает форму реквизитов: юридическое название, IDNO, код НДС, адреса, телефон, email, сайт, IBAN, банк и кто подписывает акты.",
        },
        {
          label: "Карточка данных компании",
          text: "Реквизиты, которые сейчас печатаются на документах, и когда их меняли в последний раз. Без них акт нельзя утвердить.",
        },
        {
          label: "Новое правило НДС",
          text: "Открывает форму правила: тип здания, тип строки, режим, ставка в базисных пунктах (2000 = 20 %), код НДС e-Factura, правовое основание и дата начала.",
        },
        {
          label: "Список правил НДС",
          text: "Для каждого сочетания типа здания (Жилое, Коммерческое) и типа строки: режим, ставка, правовое основание и даты.",
        },
        {
          label: "По",
          text: "До какого дня правило действовало. «Текущее» значит, что правило действует сейчас и срока окончания нет.",
        },
        {
          label: "Добавить тип",
          text: "Добавляет новый тип задолженности. Достаточно названия.",
        },
        {
          label: "Список типов",
          text: "Все типы с отметкой «Встроенный» у пяти стандартных (Обслуживание, Монтаж, Проектный Договор, Офис, Прочее) и статус: «Активен» или «В архиве».",
        },
        {
          label: "Изменить",
          text: "Переименовать тип или отправить его в архив отметкой «В архиве». Типы никогда не удаляются.",
        },
      ],
      howTo: [
        {
          title: "Как поменять реквизиты компании",
          steps: [
            "Откройте «Данные Компании» и нажмите «Изменить данные компании».",
            "Исправьте нужные поля. Обязательны юридическое название, IDNO, оба адреса и кто подписывает акты.",
            "Сохраните.",
          ],
          note: "Новые данные попадут в акты, утверждённые с этого момента. Уже утверждённые акты сохраняют свои данные.",
        },
        {
          title: "Как ввести новую ставку НДС с даты",
          steps: [
            "Откройте «Правила НДС» и нажмите «Новое правило НДС».",
            "Выберите тип здания, тип строки и режим, введите ставку (например 2000 для 20 % или 0 для освобождённых) и правовое основание.",
            "Укажите дату начала и сохраните. Текущее правило для того же сочетания закончится за день до неё.",
          ],
          note: "Историю нельзя переписать: новое правило не может начинаться раньше текущего или в закрытом месяце. Акты, которые ещё на проверке в открытом месяце, пересоздайте, чтобы они взяли новое правило.",
        },
        {
          title: "Как добавить или убрать тип задолженности",
          steps: [
            "Откройте «Типы Задолженностей» и нажмите «Добавить тип», введите название и сохраните.",
            "Чтобы переименовать или убрать тип, нажмите «Изменить» в его строке, поменяйте название или отметьте «В архиве» и сохраните.",
          ],
          note: "Архивный тип нельзя выбрать для новой задолженности, но старые позиции его сохраняют.",
        },
      ],
      mistakes: [
        {
          problem: "Акт не утверждается: нет данных компании.",
          fix: "Заполните «Данные Компании»: они печатаются на каждом акте, поэтому без них утверждение не проходит.",
        },
        {
          problem: "Новое правило НДС не сохраняется.",
          fix: "Дата начала должна быть позже начала текущего правила и не попадать в закрытый месяц. Выберите более позднюю дату.",
        },
      ],
    },
    ro: {
      title: "Setări Facturare",
      captions: [
        "Datele Companiei: rechizitele tipărite pe acte și facturi.",
        "Reguli TVA: regimul și cota pe tip de clădire și tip de rând, cu data de început.",
        "Tipuri de Creanțe: tipurile predefinite și cele adăugate, cu butonul Editează.",
      ],
      purpose:
        "Trei ferestre de setări de care depind actele de lucrări și facturile. „Datele Companiei” se tipăresc pe fiecare document, „Reguli TVA” decid ce TVA se aplică unui rând, iar „Tipuri de Creanțe” dau lista pentru ce poate fi o creanță sau o plată.",
      access: [
        "Datele companiei și regulile TVA le văd toți cei care au acces la secțiunea Facturare (Contabilitate, Conducere, Administrator Global).",
        "Datele companiei le modifică și regulile TVA le adaugă Contabilitatea și Administratorul Global.",
        "Tipurile de creanțe le adaugă, redenumesc și arhivează Contabilitatea, Administratorul și Administratorul Global. Administratorul vede doar această fereastră din cele trei.",
      ],
      screen: [
        {
          label: "Modifică datele companiei / Adaugă datele companiei",
          text: "Deschide formularul rechizitelor: denumirea juridică, IDNO, codul TVA, adresele, telefonul, emailul, site-ul, IBAN-ul, banca și cine semnează actele.",
        },
        {
          label: "Cardul datelor companiei",
          text: "Rechizitele care se tipăresc acum pe documente și când au fost schimbate ultima dată. Fără ele un act nu poate fi aprobat.",
        },
        {
          label: "Regulă TVA nouă",
          text: "Deschide formularul regulii: tipul clădirii, tipul rândului, regimul, cota în puncte de bază (2000 = 20 %), codul TVA e-Factura, temeiul legal și data de început.",
        },
        {
          label: "Lista regulilor TVA",
          text: "Pentru fiecare combinație de tip de clădire (Locativă, Comercială) și tip de rând: regimul, cota, temeiul legal și datele.",
        },
        {
          label: "Până la",
          text: "Până în ce zi a fost în vigoare regula. „Curentă” înseamnă că regula se aplică acum și nu are dată de sfârșit.",
        },
        {
          label: "Adaugă tip",
          text: "Adaugă un tip nou de creanță. Ajunge denumirea.",
        },
        {
          label: "Lista tipurilor",
          text: "Toate tipurile, cu eticheta Predefinit la cele cinci standard (Mentenanță, Instalare, Contract de Proiect, Oficiu, Altele), și starea: Activ sau Arhivat.",
        },
        {
          label: "Editează",
          text: "Redenumiți tipul sau arhivați-l bifând „Arhivat”. Tipurile nu se șterg niciodată.",
        },
      ],
      howTo: [
        {
          title: "Cum schimbați rechizitele companiei",
          steps: [
            "Deschideți „Datele Companiei” și apăsați „Modifică datele companiei”.",
            "Corectați câmpurile necesare. Obligatorii sunt denumirea juridică, IDNO, ambele adrese și cine semnează actele.",
            "Salvați.",
          ],
          note: "Datele noi intră în actele aprobate de acum înainte. Actele deja aprobate își păstrează datele.",
        },
        {
          title: "Cum introduceți o cotă TVA nouă de la o dată",
          steps: [
            "Deschideți „Reguli TVA” și apăsați „Regulă TVA nouă”.",
            "Alegeți tipul clădirii, tipul rândului și regimul, introduceți cota (de exemplu 2000 pentru 20 % sau 0 pentru scutit) și temeiul legal.",
            "Indicați data de început și salvați. Regula curentă pentru aceeași combinație se încheie cu o zi înainte.",
          ],
          note: "Istoricul nu se rescrie: regula nouă nu poate începe înaintea celei curente sau într-o lună închisă. Actele încă în verificare într-o lună deschisă trebuie regenerate ca să ia regula nouă.",
        },
        {
          title: "Cum adăugați sau scoateți un tip de creanță",
          steps: [
            "Deschideți „Tipuri de Creanțe”, apăsați „Adaugă tip”, introduceți denumirea și salvați.",
            "Ca să redenumiți sau să scoateți un tip, apăsați „Editează” în rândul lui, schimbați denumirea sau bifați „Arhivat” și salvați.",
          ],
          note: "Un tip arhivat nu se mai poate alege pentru o creanță nouă, dar pozițiile vechi îl păstrează.",
        },
      ],
      mistakes: [
        {
          problem: "Actul nu se aprobă: lipsesc datele companiei.",
          fix: "Completați „Datele Companiei”: se tipăresc pe fiecare act, așa că fără ele aprobarea nu trece.",
        },
        {
          problem: "Regula TVA nouă nu se salvează.",
          fix: "Data de început trebuie să fie după începutul regulii curente și să nu cadă într-o lună închisă. Alegeți o dată mai târzie.",
        },
      ],
    },
    en: {
      title: "Billing Settings",
      captions: [
        "Company Details: the details printed on statements and invoices.",
        "VAT Rules: treatment and rate by building type and line kind, with a start date.",
        "Receivable Types: the built-in and added types, with the Edit button.",
      ],
      purpose:
        "Three settings windows that statements of works and invoices depend on. Company Details are printed on every document, VAT Rules decide which VAT a line gets, and Receivable Types are the list of what a receivable or a payment can be for.",
      access: [
        "Everyone with access to the Billing section sees Company Details and VAT Rules (Accounting, Management, the Global Admin).",
        "Accounting and the Global Admin may change the company details and add VAT rules.",
        "Accounting, the Administrator and the Global Admin may add, rename and archive receivable types. The Administrator sees only this one of the three windows.",
      ],
      screen: [
        {
          label: "Edit company details / Add company details",
          text: "Opens the form: legal name, IDNO, VAT code, addresses, phone, email, website, IBAN, bank and who signs statements.",
        },
        {
          label: "Company details card",
          text: "The details printed on documents now, and when they last changed. A statement can't be approved without them.",
        },
        {
          label: "New VAT rule",
          text: "Opens the rule form: building type, line kind, treatment, rate in basis points (2000 = 20 %), e-Factura VAT code, legal basis and start date.",
        },
        {
          label: "VAT rule list",
          text: "For each pair of building type (Residential, Commercial) and line kind: the treatment, rate, legal basis and dates.",
        },
        {
          label: "Until",
          text: "The last day the rule applied. “Current” means the rule applies now and has no end date.",
        },
        {
          label: "Add type",
          text: "Adds a new receivable type. A name is enough.",
        },
        {
          label: "Type list",
          text: "Every type, with Built-in on the five standard ones (Maintenance, Installation, Project Contract, Office, Other), and its status: Active or Archived.",
        },
        {
          label: "Edit",
          text: "Rename the type, or archive it by ticking “Archived”. Types are never deleted.",
        },
      ],
      howTo: [
        {
          title: "How to change the company details",
          steps: [
            "Open Company Details and press “Edit company details”.",
            "Correct the fields. Legal name, IDNO, both addresses and who signs statements are required.",
            "Save.",
          ],
          note: "The new details go on statements approved from now on. Statements already approved keep the details they were approved with.",
        },
        {
          title: "How to bring in a new VAT rate from a date",
          steps: [
            "Open VAT Rules and press “New VAT rule”.",
            "Pick the building type, line kind and treatment, enter the rate (for example 2000 for 20 %, or 0 for exempt) and the legal basis.",
            "Set the start date and save. The current rule for the same pair ends the day before.",
          ],
          note: "History is never rewritten: a new rule can't start before the current one or in a closed month. Statements still in review in an open month must be regenerated to pick up the new rule.",
        },
        {
          title: "How to add or retire a receivable type",
          steps: [
            "Open Receivable Types, press “Add type”, enter the name and save.",
            "To rename or retire a type, press “Edit” in its row, change the name or tick “Archived”, and save.",
          ],
          note: "An archived type can't be picked for a new receivable, but old items keep it.",
        },
      ],
      mistakes: [
        {
          problem: "A statement won't approve: company details are missing.",
          fix: "Fill in Company Details: they are printed on every statement, so approval needs them.",
        },
        {
          problem: "A new VAT rule won't save.",
          fix: "The start date must be after the current rule's start and not in a closed month. Pick a later date.",
        },
      ],
    },
  },
};
