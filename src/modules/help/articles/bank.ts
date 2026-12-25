import type { HelpArticle } from "../engine/article";

/** Finance > Bank: statement imports and the review queue (M3 phases 4 and 7, ADR-057). */
export const bank: HelpArticle = {
  id: "bank",
  section: "finance",
  routes: ["/bank/transactions", "/bank/transactions/[id]", "/bank/imports", "/bank/imports/[id]"],
  permissions: ["bank.read"],
  related: ["payments", "receivables", "billing-periods", "clients"],
  screenshots: ["queue", "line", "imports"],
  guides: [
    {
      id: "import-bank-statement",
      howTo: 0,
      permissions: ["bank.import"],
      steps: [
        { textStep: 0, page: "/bank/imports", target: "bank.upload" },
        { textStep: 1, page: "/bank/imports", target: "bank.file" },
        { textStep: 1, page: "/bank/imports", target: "bank.upload-send" },
        { textStep: 2, page: "/bank/imports/[id]", target: "bank.totals" },
        { textStep: 3, page: "/bank/imports/[id]", target: "bank.import" },
        { textStep: 3, page: "/bank/imports/[id]", target: "bank.import-yes" },
      ],
    },
    {
      id: "match-bank-line",
      howTo: 1,
      permissions: ["bank.match", "billing.payment.write"],
      steps: [
        { textStep: 0, page: "/bank/transactions", target: "bank.tab.review" },
        { textStep: 0, page: "/bank/transactions", target: "table.bank-queue-review" },
        { textStep: 1, page: "/bank/transactions/[id]", target: "bank.suggestions" },
        { textStep: 2, page: "/bank/transactions/[id]", target: "bank.confirm" },
      ],
    },
    {
      id: "categorize-debit",
      howTo: 2,
      permissions: ["bank.expense.assign"],
      steps: [
        { textStep: 0, page: "/bank/transactions", target: "bank.tab.debits" },
        { textStep: 0, page: "/bank/transactions", target: "table.bank-queue-debits" },
        { textStep: 1, page: "/bank/transactions/[id]", target: "bank.categorize" },
        { textStep: 1, page: "/bank/transactions/[id]", target: "bank-categorize.categoryId" },
        {
          textStep: 2,
          page: "/bank/transactions/[id]",
          target: "bank-categorize.remember",
          optional: true,
        },
        { textStep: 2, page: "/bank/transactions/[id]", target: "bank-categorize.submit" },
      ],
    },
    {
      id: "reverse-bank-decision",
      howTo: 3,
      permissions: ["bank.match", "billing.payment.write"],
      steps: [
        { textStep: 0, page: "/bank/transactions", target: "bank.tab.matched" },
        { textStep: 0, page: "/bank/transactions", target: "table.bank-queue-matched" },
        { textStep: 0, page: "/bank/transactions/[id]", target: "bank.reverse" },
        { textStep: 1, page: "/bank/transactions/[id]", target: "bank.reverse-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Банк: Выписки и Сопоставление",
      captions: [
        "Очередь «На Проверку»: строки выписки, для которых CRM нашла клиента, ждут решения.",
        "Банковская строка: данные банка, предложения CRM с кнопками и история решений.",
        "Банковские Выписки: загрузка XML-файла и последние импорты.",
      ],
      purpose:
        "Здесь деньги из банковских выписок FinComBank попадают в CRM. Вы загружаете XML-выписку, сверяете итоги с банком и импортируете новые строки, а затем каждое поступление сопоставляется с клиентом и его актами, а каждое списание получает категорию расходов.",
      access: [
        "Окна банка видят те, у кого есть доступ к банку: Бухгалтерия, Руководство, Администратор и Главный Администратор.",
        "Загружать и импортировать выписки могут Бухгалтерия, Администратор и Главный Администратор.",
        "Сопоставлять поступления с клиентами, назначать категории и отменять решения могут Бухгалтерия и Главный Администратор. Для сопоставления с клиентом нужно ещё право записывать платежи.",
        "Остальные видят строки только для чтения: кнопок решения у них нет.",
      ],
      screen: [
        {
          label: "На Проверку / Не Сопоставлены / Решённые / Списания",
          text: "Вкладки очереди с числом строк. «На Проверку»: поступления, для которых есть предложение. «Не Сопоставлены»: поступления без предложения. «Решённые»: сопоставленные и с категорией. «Списания»: исходящие платежи без категории.",
        },
        {
          label: "Клиент Или Категория",
          text: "Кого предлагает CRM или кого уже выбрали, и по какому правилу: «Точный Номер Счёта и Сумма», «Указан Счёт, Другая Сумма», «Известный Плательщик», «Правило Категории» или «Вручную».",
        },
        {
          label: "Строка выписки",
          text: "Дата, контрагент с IBAN, назначение платежа, сумма в леях и статус. Нажмите на строку, чтобы открыть её. Показываются 200 последних строк вкладки.",
        },
        {
          label: "Банковская Строка",
          text: "Данные из банка: сумма, дата, IBAN и IDNO контрагента, номер документа, наш счёт и полное назначение платежа.",
        },
        {
          label: "Предложения",
          text: "Что нашла CRM: клиент и сколько актов оплачивает сумма (или «Как аванс клиента»), либо категория для списания. «Подтвердить» записывает решение, «Отклонить» убирает предложение, и оно больше не вернётся.",
        },
        {
          label: "Сопоставить с Клиентом / Назначить Категорию",
          text: "Решение вручную, если предложения нет или оно неверно. Клиента можно выбрать только для поступления.",
        },
        {
          label: "Решения",
          text: "Все решения по строке: кто или что выбрано, вручную или «Автоматически», когда, и отменено ли. Ссылка ведёт на платёж клиента. Кнопка «Отменить» вверху снимает действующее решение.",
        },
        {
          label: "Загрузить Выписку",
          text: "Выберите XML-файл из интернет-банкинга FinComBank (до 5 МБ) и нажмите «Загрузить и Проверить». Рядом, в «Как Это Работает», кратко описаны шаги.",
        },
        {
          label: "Последние Импорты",
          text: "Загруженные выписки: когда, статус, счёт, период, сумма поступлений и списаний и число новых строк. Нажмите, чтобы открыть импорт.",
        },
      ],
      howTo: [
        {
          title: "Как импортировать выписку",
          steps: [
            "В интернет-банкинге выгрузите выписку по счёту в XML за нужные дни. Пересекающиеся дни допустимы.",
            "Откройте «Банковские Выписки», выберите файл и нажмите «Загрузить и Проверить».",
            "Дождитесь статуса «Проверено» и сверьте «Итоги по Дням» с итогами в интернет-банкинге.",
            "Нажмите «Импортировать Новые Строки» и подтвердите. Уже импортированные строки пропускаются.",
          ],
          note: "После импорта CRM сама ищет клиентов. Платёж, где указаны номера актов одного клиента и сумма совпадает точно, сопоставляется автоматически, если у импортировавшего есть права на сопоставление и платежи.",
        },
        {
          title: "Как разобрать поступление",
          steps: [
            "Откройте «На Проверку» и нажмите на строку.",
            "Проверьте клиента и сколько актов оплачивает сумма в «Предложения».",
            "Нажмите «Подтвердить», если верно: платёж клиента записывается и закрывает его акты. Иначе нажмите «Отклонить».",
            "Если верного предложения нет, нажмите «Сопоставить с Клиентом», выберите клиента и «Сначала самые старые открытые акты» или «Оставить авансом».",
          ],
        },
        {
          title: "Как назначить категорию списанию",
          steps: [
            "Откройте вкладку «Списания» и нажмите на строку.",
            "Подтвердите предложенную категорию или нажмите «Назначить Категорию» и выберите её.",
            "Отметьте «В следующий раз предлагать эту категорию для этого контрагента», чтобы CRM запомнила правило.",
          ],
        },
        {
          title: "Как исправить ошибочное решение",
          steps: [
            "Откройте строку во вкладке «Решённые» и нажмите «Отменить».",
            "Укажите причину и подтвердите. Платёж клиента аннулируется, его акты снова открыты.",
            "Строка возвращается в очередь: решите её заново.",
          ],
        },
      ],
      statuses: [
        { label: "Не Сопоставлено", text: "Для строки нет предложения и решения." },
        {
          label: "На Проверку",
          text: "CRM предлагает клиента или категорию, нужно подтверждение.",
        },
        { label: "Сопоставлено", text: "Поступление записано как платёж клиента." },
        { label: "С Категорией", text: "Строке назначена категория расходов или доходов." },
        {
          label: "В Очереди / Проверяется / Проверено",
          text: "Импорт выписки: файл ждёт проверки, проверяется или проверен и ждёт импорта.",
        },
        {
          label: "Импортируется / Импортировано",
          text: "Новые строки добавляются или уже добавлены в очередь.",
        },
        {
          label: "Ошибка",
          text: "Файл не принят, ничего не импортировано. Причина написана на странице импорта; исправьте и загрузите файл снова.",
        },
      ],
      mistakes: [
        {
          problem: "«Выписка по счёту, которого нет в Банковских Счетах».",
          fix: "Попросите администратора добавить наш счёт в «Банковские Счета» и загрузите файл снова.",
        },
        {
          problem: "«Этот файл уже загружен».",
          fix: "Тот же файл второй раз ничего не добавит. Для новых дней выгрузите новую выписку.",
        },
        {
          problem: "Нет кнопки «Сопоставить с Клиентом».",
          fix: "Кнопка есть только у поступлений и только при праве на сопоставление и платежи. В списке только клиенты, которым уже выставлялись акты.",
        },
      ],
    },
    ro: {
      title: "Bancă: Extrase și Potrivire",
      captions: [
        "Coada „De Verificat”: liniile din extras pentru care CRM a găsit un client așteaptă o decizie.",
        "Linia bancară: datele băncii, sugestiile CRM cu butoane și istoricul deciziilor.",
        "Extrase Bancare: încărcarea fișierului XML și importurile recente.",
      ],
      purpose:
        "Aici banii din extrasele FinComBank ajung în CRM. Încărcați extrasul XML, comparați totalurile cu banca și importați liniile noi, apoi fiecare încasare se potrivește cu un client și actele lui, iar fiecare plată primește o categorie de cheltuieli.",
      access: [
        "Ferestrele băncii le văd cei cu acces la bancă: Contabilitate, Conducere, Administrator și Administrator Global.",
        "Extrasele le pot încărca și importa Contabilitatea, Administratorul și Administratorul Global.",
        "Potrivirea încasărilor cu clienții, categoriile și anularea deciziilor le pot face Contabilitatea și Administratorul Global. Pentru potrivirea cu un client e nevoie și de dreptul de a înregistra plăți.",
        "Ceilalți văd liniile doar pentru citire, fără butoane de decizie.",
      ],
      screen: [
        {
          label: "De Verificat / Nepotrivite / Decise / Plăți",
          text: "Filele cozii, cu numărul de linii. „De Verificat”: încasări cu o sugestie. „Nepotrivite”: încasări fără sugestie. „Decise”: potrivite și categorizate. „Plăți”: plățile ieșite fără categorie.",
        },
        {
          label: "Client sau Categorie",
          text: "Pe cine sugerează CRM sau pe cine s-a ales deja și după ce regulă: „Număr de Factură și Sumă Exacte”, „Factură Indicată, Altă Sumă”, „Plătitor Cunoscut”, „Regulă de Categorie” sau „Manual”.",
        },
        {
          label: "Rândul liniei",
          text: "Data, contrapartida cu IBAN, destinația plății, suma în lei și starea. Apăsați pe rând pentru a-l deschide. Se afișează cele mai noi 200 de linii ale filei.",
        },
        {
          label: "Linie Bancară",
          text: "Datele de la bancă: suma, data, IBAN-ul și IDNO-ul contrapartidei, numărul documentului, contul nostru și destinația completă.",
        },
        {
          label: "Sugestii",
          text: "Ce a găsit CRM: clientul și câte acte achită suma (sau „Ca avans al clientului”), ori o categorie pentru o plată. „Confirmă” înregistrează decizia, „Respinge” înlătură sugestia, care nu mai revine.",
        },
        {
          label: "Potrivește cu un Client / Atribuie o Categorie",
          text: "Decizia manuală, când nu există sugestie sau aceasta e greșită. Clientul se poate alege doar pentru o încasare.",
        },
        {
          label: "Decizii",
          text: "Toate deciziile liniei: cine sau ce s-a ales, manual sau „Automat”, când și dacă a fost anulată. Linkul duce la plata clientului. Butonul „Anulează” de sus retrage decizia activă.",
        },
        {
          label: "Încărcați un Extras",
          text: "Alegeți fișierul XML din internet banking FinComBank (până la 5 MB) și apăsați „Încărcați și Verificați”. Alături, „Cum Funcționează” rezumă pașii.",
        },
        {
          label: "Importuri Recente",
          text: "Extrasele încărcate: când, starea, contul, perioada, intrările și ieșirile și câte linii noi. Apăsați pentru a deschide importul.",
        },
      ],
      howTo: [
        {
          title: "Cum importați un extras",
          steps: [
            "În internet banking, exportați extrasul de cont în XML pentru zilele necesare. Zilele suprapuse nu sunt o problemă.",
            "Deschideți „Extrase Bancare”, alegeți fișierul și apăsați „Încărcați și Verificați”.",
            "Așteptați starea „Verificat” și comparați „Totaluri pe Zile” cu totalurile din internet banking.",
            "Apăsați „Importați Liniile Noi” și confirmați. Liniile deja importate se omit.",
          ],
          note: "După import, CRM caută singur clienții. O plată care indică actele unui singur client cu suma exactă se potrivește automat, dacă cel care a importat are drept de potrivire și de plăți.",
        },
        {
          title: "Cum rezolvați o încasare",
          steps: [
            "Deschideți „De Verificat” și apăsați pe linie.",
            "Verificați în „Sugestii” clientul și câte acte achită suma.",
            "Apăsați „Confirmă” dacă e corect: plata clientului se înregistrează și îi închide actele. Altfel apăsați „Respinge”.",
            "Dacă nu există o sugestie corectă, apăsați „Potrivește cu un Client”, alegeți clientul și „Cele mai vechi acte deschise întâi” sau „Păstrează ca avans”.",
          ],
        },
        {
          title: "Cum atribuiți o categorie unei plăți",
          steps: [
            "Deschideți fila „Plăți” și apăsați pe linie.",
            "Confirmați categoria sugerată sau apăsați „Atribuie o Categorie” și alegeți-o.",
            "Bifați „Sugerează această categorie pentru această contrapartidă data viitoare”, ca CRM să rețină regula.",
          ],
        },
        {
          title: "Cum corectați o decizie greșită",
          steps: [
            "Deschideți linia din fila „Decise” și apăsați „Anulează”.",
            "Scrieți motivul și confirmați. Plata clientului se anulează, iar actele lui redevin deschise.",
            "Linia revine în coadă: decideți-o din nou.",
          ],
        },
      ],
      statuses: [
        { label: "Nepotrivit", text: "Linia nu are nicio sugestie și nicio decizie." },
        {
          label: "De Verificat",
          text: "CRM sugerează un client sau o categorie; trebuie confirmat.",
        },
        { label: "Potrivit", text: "Încasarea este înregistrată ca plată a clientului." },
        { label: "Categorizat", text: "Linia are o categorie de cheltuieli sau venituri." },
        {
          label: "În Așteptare / Se Verifică / Verificat",
          text: "Importul extrasului: fișierul așteaptă verificarea, se verifică sau e verificat și așteaptă importul.",
        },
        {
          label: "Se Importă / Importat",
          text: "Liniile noi se adaugă sau au fost adăugate în coadă.",
        },
        {
          label: "Eșuat",
          text: "Fișierul nu a fost acceptat și nu s-a importat nimic. Motivul este scris pe pagina importului; corectați și încărcați din nou.",
        },
      ],
      mistakes: [
        {
          problem: "„Extrasul este pentru un cont care nu e în Conturi Bancare”.",
          fix: "Rugați administratorul să adauge contul nostru în „Conturi Bancare” și încărcați fișierul din nou.",
        },
        {
          problem: "„Acest fișier a fost deja încărcat”.",
          fix: "Același fișier a doua oară nu adaugă nimic. Pentru zile noi exportați un extras nou.",
        },
        {
          problem: "Lipsește butonul „Potrivește cu un Client”.",
          fix: "Butonul apare doar la încasări și doar cu drept de potrivire și de plăți. În listă sunt doar clienții care au avut deja acte.",
        },
      ],
    },
    en: {
      title: "Bank: Statements and Matching",
      captions: [
        "The “To Review” queue: statement lines for which the CRM found a client wait for a decision.",
        "A bank line: the bank's facts, the CRM's suggestions with their buttons, and the decision history.",
        "Bank Statements: uploading the XML file and the recent imports.",
      ],
      purpose:
        "This is where money from FinComBank statements enters the CRM. You upload the XML statement, compare its totals with the bank and import the new lines; then every incoming payment is matched to a client and their statements, and every outgoing payment gets an expense category.",
      access: [
        "The bank windows are seen by those with bank access: Accounting, Management, Administrator and Global Admin.",
        "Accounting, Administrator and Global Admin may upload and import statements.",
        "Accounting and Global Admin may match incoming money to clients, give categories and reverse decisions. Matching to a client also needs the right to record payments.",
        "Everyone else sees the lines read-only, without decision buttons.",
      ],
      screen: [
        {
          label: "To Review / Unmatched / Decided / Debits",
          text: "The queue tabs, with their line counts. “To Review”: incoming money with a suggestion. “Unmatched”: incoming money without one. “Decided”: matched and categorized lines. “Debits”: outgoing payments without a category.",
        },
        {
          label: "Client or Category",
          text: "Who the CRM suggests, or who was chosen, and by which rule: “Exact Invoice Number and Amount”, “Invoice Quoted, Other Amount”, “Known Payer”, “Category Rule” or “By Hand”.",
        },
        {
          label: "Line row",
          text: "Date, counterparty with IBAN, payment purpose, amount in lei and status. Click the row to open it. The newest 200 lines of a tab are shown.",
        },
        {
          label: "Bank Line",
          text: "The bank's facts: amount, date, the counterparty's IBAN and IDNO, document number, our account and the full purpose.",
        },
        {
          label: "Suggestions",
          text: "What the CRM found: the client and how many statements the amount pays (or “As the client's credit”), or a category for a debit. “Confirm” records the decision; “Reject” removes the suggestion, and it is not proposed again.",
        },
        {
          label: "Match to a Client / Give a Category",
          text: "Deciding by hand when there is no suggestion or it is wrong. A client can be chosen only for incoming money.",
        },
        {
          label: "Decisions",
          text: "Every decision on the line: who or what was chosen, by hand or “Automatic”, when, and whether it was reversed. The link opens the client's payment. The “Reverse” button at the top undoes the active decision.",
        },
        {
          label: "Upload a Statement",
          text: "Choose the XML file from FinComBank internet banking (up to 5 MB) and click “Upload and Check”. “How It Works” next to it sums up the steps.",
        },
        {
          label: "Recent Imports",
          text: "Uploaded statements: when, status, account, period, money in and out, and the number of new lines. Click one to open the import.",
        },
      ],
      howTo: [
        {
          title: "How to import a statement",
          steps: [
            "In internet banking, export the account statement as XML for the days you need. Overlapping days are fine.",
            "Open “Bank Statements”, choose the file and click “Upload and Check”.",
            "Wait for the status “Checked” and compare “Totals per Day” with the totals in internet banking.",
            "Click “Import New Lines” and confirm. Lines already imported are skipped.",
          ],
          note: "After the import the CRM looks for the clients itself. A payment that quotes one client's statements and pays exactly their amount is matched automatically, if the person who imported may match and record payments.",
        },
        {
          title: "How to settle incoming money",
          steps: [
            "Open “To Review” and click a line.",
            "Under “Suggestions”, check the client and how many statements the amount pays.",
            "Click “Confirm” if it is right: the client's payment is recorded and closes their statements. Otherwise click “Reject”.",
            "If no suggestion is right, click “Match to a Client”, pick the client and choose “Oldest open statements first” or “Keep as credit”.",
          ],
        },
        {
          title: "How to give a debit a category",
          steps: [
            "Open the “Debits” tab and click a line.",
            "Confirm the suggested category, or click “Give a Category” and pick one.",
            "Tick “Suggest this category for this counterparty next time” so the CRM keeps the rule.",
          ],
        },
        {
          title: "How to fix a wrong decision",
          steps: [
            "Open the line in the “Decided” tab and click “Reverse”.",
            "Give the reason and confirm. The client's payment is voided and their statements are open again.",
            "The line goes back to the queue: decide it again.",
          ],
        },
      ],
      statuses: [
        { label: "Unmatched", text: "The line has no suggestion and no decision." },
        {
          label: "To Review",
          text: "The CRM suggests a client or a category; it needs confirming.",
        },
        { label: "Matched", text: "The incoming money is recorded as the client's payment." },
        { label: "Categorized", text: "The line has an expense or income category." },
        {
          label: "Queued / Checking / Checked",
          text: "A statement import: the file waits for the check, is being checked, or is checked and waits for the import.",
        },
        {
          label: "Importing / Imported",
          text: "The new lines are being added, or were added, to the queue.",
        },
        {
          label: "Failed",
          text: "The file was refused and nothing was imported. The reason is on the import's page; fix it and upload the file again.",
        },
      ],
      mistakes: [
        {
          problem: "“The statement is for an account that is not in Bank Accounts”.",
          fix: "Ask an administrator to add our account under “Bank Accounts”, then upload the file again.",
        },
        {
          problem: "“This file was already uploaded”.",
          fix: "The same file a second time adds nothing. For new days, export a new statement.",
        },
        {
          problem: "There is no “Match to a Client” button.",
          fix: "It shows only on incoming money and only with the rights to match and record payments. The list holds only clients that already had statements.",
        },
      ],
    },
  },
};
