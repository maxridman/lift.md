import type { HelpArticle } from "../engine/article";

/** Finance > Bank settings: own bank accounts, categories and remembered rules (ADR-057). */
export const bankSettings: HelpArticle = {
  id: "bank-settings",
  section: "finance",
  routes: ["/bank/settings/accounts", "/bank/settings/categories"],
  permissions: ["bank.read"],
  related: ["bank", "payments"],
  screenshots: ["accounts", "new-account", "categories"],
  guides: [
    {
      id: "add-company-account",
      howTo: 0,
      permissions: ["bank.settings.write"],
      steps: [
        { textStep: 0, page: "/bank/settings/accounts", target: "bank-accounts.new" },
        { textStep: 1, page: "/bank/settings/accounts", target: "bank-account.label" },
        { textStep: 1, page: "/bank/settings/accounts", target: "bank-account.iban" },
        { textStep: 2, page: "/bank/settings/accounts", target: "bank-account.submit" },
      ],
    },
    {
      id: "archive-company-account",
      howTo: 1,
      permissions: ["bank.settings.write"],
      steps: [
        { textStep: 0, page: "/bank/settings/accounts", target: "bank-accounts.archive" },
        { textStep: 1, page: "/bank/settings/accounts", target: "bank-accounts.archive-yes" },
      ],
    },
    {
      id: "archive-bank-rule",
      howTo: 2,
      permissions: ["bank.settings.write"],
      steps: [
        { textStep: 2, page: "/bank/settings/categories", target: "bank-rules.archive" },
        { textStep: 2, page: "/bank/settings/categories", target: "bank-rules.archive-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Настройки Банка",
      captions: [
        "Банковские Счета: собственные счета компании, их статус и кнопка «В архив».",
        "Форма «Добавить счёт»: название, IBAN и BIC банка.",
        "Категории и Правила: запомненные правила вверху, список категорий ниже.",
      ],
      purpose:
        "Здесь два окна настроек банка. В «Банковские Счета» указаны собственные счета компании: выписки импортируются только по ним. В «Категории и Правила» видно, какими категориями размечаются банковские строки и какие правила предлагают категорию сами.",
      access: [
        "Видят все, у кого есть доступ к разделу «Банк» (Бухгалтерия, Руководство, Администратор, Главный Администратор).",
        "Добавлять и архивировать счета и архивировать правила могут Бухгалтерия и Главный Администратор. Остальные видят окна только для просмотра.",
        "Сам список категорий в CRM постоянный: здесь его можно только посмотреть.",
      ],
      screen: [
        {
          label: "Добавить счёт",
          text: "Открывает форму нового собственного счёта компании. Кнопка есть только у тех, кто может менять настройки банка.",
        },
        {
          label: "Список счетов",
          text: "Название, IBAN, BIC банка и статус каждого счёта: «Активен» или «В архиве».",
        },
        {
          label: "В архив",
          text: "Отправляет счёт в архив, например когда его закрыли в банке. Новые выписки по нему будут отклоняться, уже импортированные строки останутся.",
        },
        {
          label: "Форма «Добавить счёт»",
          text: "Название (как вам удобно, например «MAIB лей»), IBAN и, по желанию, BIC банка. IBAN проверяется, и один и тот же счёт нельзя добавить дважды.",
        },
        {
          label: "Запомненные Правила",
          text: "Правила, которые предлагают категорию для строк одного контрагента: по IBAN, фискальному коду или тексту назначения. Правило только предлагает, решение всё равно подтверждает человек. Кнопка «В архив» в строке выключает правило.",
        },
        {
          label: "Категории",
          text: "Все категории банковских строк, к чему каждая применяется (Расходы, Поступления или Оба) и её статус.",
        },
      ],
      howTo: [
        {
          title: "Как добавить новый счёт компании",
          steps: [
            "Откройте «Банковские Счета» и нажмите «Добавить счёт».",
            "Введите название, IBAN и, если знаете, BIC банка.",
            "Сохраните. Теперь выписки по этому счёту можно импортировать в «Банковские Выписки».",
          ],
          note: "Выписка по счёту, которого нет в этом списке, не импортируется.",
        },
        {
          title: "Как убрать счёт, который закрыли",
          steps: [
            "В «Банковские Счета» найдите счёт и нажмите «В архив» в его строке.",
            "Подтвердите. Счёт получит статус «В архиве», его прошлые строки останутся в банке.",
          ],
        },
        {
          title: "Как появляется и выключается правило",
          steps: [
            "В окне «На Проверку» откройте банковскую строку и нажмите «Назначить Категорию».",
            "Выберите категорию и отметьте «В следующий раз предлагать эту категорию для этого контрагента». Правило появится в «Запомненные Правила».",
            "Если правило предлагает не то, нажмите «В архив» в его строке в «Категории и Правила» и подтвердите. Уже размеченные строки сохранят свою категорию.",
          ],
        },
      ],
      statuses: [
        {
          label: "Активен / Действует",
          text: "Счёт принимает выписки, категория или правило в работе.",
        },
        {
          label: "В архиве",
          text: "Счёт больше не принимает выписки, правило больше ничего не предлагает. История остаётся.",
        },
      ],
      mistakes: [
        {
          problem: "Выписка не импортируется: счёт не найден.",
          fix: "Проверьте, что IBAN из выписки есть в «Банковские Счета» и счёт не в архиве. Если нет, добавьте его.",
        },
        {
          problem: "Нет кнопок «Добавить счёт» и «В архив».",
          fix: "Менять настройки банка могут только Бухгалтерия или Главный Администратор. Попросите их.",
        },
      ],
    },
    ro: {
      title: "Setări Bancă",
      captions: [
        "Conturi Bancare: conturile proprii ale companiei, starea lor și butonul Arhivează.",
        "Formularul Adaugă cont: denumirea, IBAN-ul și BIC-ul băncii.",
        "Categorii și Reguli: regulile memorate sus, lista categoriilor dedesubt.",
      ],
      purpose:
        "Aici sunt două ferestre de setări ale băncii. În „Conturi Bancare” sunt conturile proprii ale companiei: extrasele se importă doar pentru ele. În „Categorii și Reguli” vedeți cu ce categorii se marchează rândurile bancare și ce reguli propun singure o categorie.",
      access: [
        "Le văd toți cei care au acces la secțiunea Bancă (Contabilitate, Conducere, Administrator, Administrator Global).",
        "Conturile le adaugă și le arhivează, iar regulile le arhivează, Contabilitatea și Administratorul Global. Ceilalți văd ferestrele doar pentru citire.",
        "Lista categoriilor este fixă în CRM: aici doar se vede.",
      ],
      screen: [
        {
          label: "Adaugă cont",
          text: "Deschide formularul unui cont propriu nou. Butonul apare doar celor care pot schimba setările băncii.",
        },
        {
          label: "Lista conturilor",
          text: "Denumirea, IBAN-ul, BIC-ul băncii și starea fiecărui cont: Activ sau Arhivat.",
        },
        {
          label: "Arhivează",
          text: "Arhivează contul, de exemplu când a fost închis la bancă. Extrasele noi pentru el vor fi refuzate, rândurile deja importate rămân.",
        },
        {
          label: "Formularul Adaugă cont",
          text: "Denumirea (cum vă e comod, de exemplu „MAIB lei”), IBAN-ul și, opțional, BIC-ul băncii. IBAN-ul se verifică, iar același cont nu poate fi adăugat de două ori.",
        },
        {
          label: "Reguli Memorate",
          text: "Regulile care propun o categorie pentru rândurile aceleiași contrapartide: după IBAN, cod fiscal sau textul destinației. O regulă doar sugerează, decizia o confirmă tot un om. Butonul Arhivează din rând oprește regula.",
        },
        {
          label: "Categorii",
          text: "Toate categoriile rândurilor bancare, la ce se aplică fiecare (Plăți Efectuate, Încasări sau Ambele) și starea ei.",
        },
      ],
      howTo: [
        {
          title: "Cum adăugați un cont nou al companiei",
          steps: [
            "Deschideți „Conturi Bancare” și apăsați „Adaugă cont”.",
            "Introduceți denumirea, IBAN-ul și, dacă îl știți, BIC-ul băncii.",
            "Salvați. Acum extrasele acestui cont se pot importa în „Extrase Bancare”.",
          ],
          note: "Un extras pentru un cont care nu e în această listă nu se importă.",
        },
        {
          title: "Cum scoateți un cont închis",
          steps: [
            "În „Conturi Bancare” găsiți contul și apăsați „Arhivează” în rândul lui.",
            "Confirmați. Contul trece în starea Arhivat, rândurile lui vechi rămân în bancă.",
          ],
        },
        {
          title: "Cum apare și cum se oprește o regulă",
          steps: [
            "În fereastra „De Verificat” deschideți un rând bancar și apăsați „Atribuie o Categorie”.",
            "Alegeți categoria și bifați „Sugerează această categorie pentru această contrapartidă data viitoare”. Regula apare în „Reguli Memorate”.",
            "Dacă regula propune greșit, apăsați „Arhivează” în rândul ei din „Categorii și Reguli” și confirmați. Rândurile deja categorisite își păstrează categoria.",
          ],
        },
      ],
      statuses: [
        {
          label: "Activ / Activă",
          text: "Contul primește extrase, categoria sau regula funcționează.",
        },
        {
          label: "Arhivat / Arhivată",
          text: "Contul nu mai primește extrase, regula nu mai propune nimic. Istoricul rămâne.",
        },
      ],
      mistakes: [
        {
          problem: "Extrasul nu se importă: contul nu este găsit.",
          fix: "Verificați că IBAN-ul din extras este în „Conturi Bancare” și contul nu e arhivat. Dacă lipsește, adăugați-l.",
        },
        {
          problem: "Nu am butoanele Adaugă cont și Arhivează.",
          fix: "Setările băncii le pot schimba doar Contabilitatea sau Administratorul Global. Rugați-i pe ei.",
        },
      ],
    },
    en: {
      title: "Bank Settings",
      captions: [
        "Bank Accounts: the company's own accounts, their status and the Archive button.",
        "The Add Account form: name, IBAN and bank BIC.",
        "Categories and Rules: remembered rules at the top, the list of categories below.",
      ],
      purpose:
        "These are the two bank settings windows. Bank Accounts lists the company's own accounts: statements are imported only for them. Categories and Rules shows the categories bank lines are sorted into and the rules that suggest a category by themselves.",
      access: [
        "Everyone with access to the Bank section sees them (Accounting, Management, the Administrator, the Global Admin).",
        "Accounting and the Global Admin may add and archive accounts and archive rules. Everyone else sees the windows read-only.",
        "The list of categories is fixed in the CRM: here you can only look at it.",
      ],
      screen: [
        {
          label: "Add Account",
          text: "Opens the form for a new company account. Only people who may change bank settings see it.",
        },
        {
          label: "Account list",
          text: "Name, IBAN, bank BIC and status of each account: Active or Archived.",
        },
        {
          label: "Archive",
          text: "Archives the account, for example when the bank closed it. New statements for it are refused; lines already imported stay.",
        },
        {
          label: "Add Account form",
          text: "A name that suits you (for example “MAIB lei”), the IBAN and, if you like, the bank BIC. The IBAN is checked, and the same account can't be added twice.",
        },
        {
          label: "Remembered Rules",
          text: "Rules that suggest a category for one counterparty's lines: by IBAN, fiscal code or text in the purpose. A rule only suggests; a person still confirms. Archive in a row switches the rule off.",
        },
        {
          label: "Categories",
          text: "Every category for bank lines, what it applies to (Payments Out, Payments In or Both) and its status.",
        },
      ],
      howTo: [
        {
          title: "How to add a new company account",
          steps: [
            "Open Bank Accounts and press “Add Account”.",
            "Enter the name, the IBAN and, if you know it, the bank BIC.",
            "Save. Statements for this account can now be imported under Bank Statements.",
          ],
          note: "A statement for an account that isn't on this list is not imported.",
        },
        {
          title: "How to retire a closed account",
          steps: [
            "In Bank Accounts find the account and press “Archive” in its row.",
            "Confirm. The account becomes Archived; its past lines stay in the bank.",
          ],
        },
        {
          title: "How a rule appears and how to switch it off",
          steps: [
            "In the Review Queue open a bank line and press “Give a Category”.",
            "Pick the category and tick “Suggest this category for this counterparty next time”. The rule appears under Remembered Rules.",
            "If a rule suggests the wrong thing, press “Archive” in its row in Categories and Rules and confirm. Lines already categorized keep their category.",
          ],
        },
      ],
      statuses: [
        { label: "Active", text: "The account takes statements; the category or rule is in use." },
        {
          label: "Archived",
          text: "The account takes no more statements; the rule suggests nothing. The history stays.",
        },
      ],
      mistakes: [
        {
          problem: "A statement won't import: the account isn't found.",
          fix: "Check that the statement's IBAN is in Bank Accounts and the account isn't archived. If it is missing, add it.",
        },
        {
          problem: "I don't see Add Account or Archive.",
          fix: "Only Accounting or the Global Admin may change bank settings. Ask one of them.",
        },
      ],
    },
  },
};
