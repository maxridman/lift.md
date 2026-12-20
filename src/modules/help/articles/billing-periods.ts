import type { HelpArticle } from "../engine/article";

/** Billing > Billing Months: statements of works, approval, invoices and e-Factura (ADR-100). */
export const billingPeriods: HelpArticle = {
  id: "billing-periods",
  section: "finance",
  routes: [
    "/billing/periods",
    "/billing",
    "/billing/periods/[month]",
    "/billing/statements/[id]",
    "/billing/clients/[id]",
  ],
  permissions: ["billing.read"],
  related: ["elevator-board", "stops", "parts", "receivables", "payments", "contracts"],
  screenshots: ["month", "review", "statement"],
  text: {
    ru: {
      title: "Месяцы Биллинга",
      captions: [
        "Месяц биллинга: кнопки вверху, итоги месяца и список «Перед утверждением».",
        "Ниже на той же странице: акты месяца, счета-фактуры и отправленные письма.",
        "Акт выполненных работ: кнопки, сводка и строки акта.",
      ],
      purpose:
        "Здесь бухгалтерия каждый месяц формирует акты выполненных работ по договорам обслуживания, проверяет их, утверждает и отправляет счета в e-Factura. Акт считается по тарифам лифтов, подтверждённым простоям и одобренным запчастям. Суммы показаны в леях.",
      access: [
        "Окно видят бухгалтерия, руководство и главный администратор.",
        "Формировать, утверждать, исправлять акты, добавлять строки вручную, выставлять счета, отправлять их в e-Factura и клиентам по e-mail и закрывать месяц может бухгалтерия.",
        "Руководство только смотрит и скачивает файлы, а также может снова открыть закрытый месяц.",
        "Главный администратор может всё.",
      ],
      screen: [
        {
          label: "Сформировать заново, Утвердить, Закрыть месяц",
          text: "Кнопки месяца. «Сформировать акты» (или «Сформировать заново») пересчитывает черновики, «Утвердить N черновиков» утверждает готовые, «Закрыть месяц» закрывает месяц. Рядом «Все PDF (ZIP)» и «Скачать строки (XLSX)». У закрытого месяца вместо них «Открыть месяц».",
        },
        {
          label: "Акты, Черновики, Утверждены, Итого за месяц",
          text: "Сколько актов в месяце, сколько из них ещё черновики, сколько утверждено и общая сумма месяца.",
        },
        {
          label: "Перед утверждением",
          text: "Что нужно решить до утверждения. «Блокирует» мешает утвердить (простои на подтверждение, запчасти на одобрение или без цены, строки без правила НДС), «Проверить» стоит посмотреть, «OK» в порядке. Нажмите на строку, чтобы открыть нужное окно.",
        },
        {
          label: "Список актов",
          text: "Акт каждого договора: клиент, договор, статус, лифты, дни простоя (синим, с суммой, снятой за простой), запчасти, итого, разница с прошлым месяцем и предупреждения. Поиск по клиенту или договору и фильтр «Показать». Отметьте строки и нажмите «Сформировать для выбранных», чтобы пересчитать только их. Нажмите на строку, чтобы открыть акт.",
        },
        {
          label: "Счета-фактуры",
          text: "Счета месяца по клиентам: статус, состояние в e-Factura, сумма и проблемы (например, нет IDNO клиента). Кнопки «Выставить N счетов», «Отправить в e-Factura», «Скачать XML» и «Отметить выгруженными».",
        },
        {
          label: "Отправленные письма",
          text: "Какие документы ушли клиентам по e-mail и когда. «Отправить клиентам» отправляет счета месяца с актами в PDF.",
        },
        {
          label: "Скачать PDF, Утвердить, Добавить строку, Исправить",
          text: "Кнопки акта. «Утвердить» утверждает этот черновик, «Добавить строку» добавляет работу, которую система не считает, «Исправить» начинает исправление утверждённого акта.",
        },
        {
          label: "Сводка",
          text: "Клиент, договор, номер (присваивается при утверждении), версия, суммы без НДС, НДС и итого, дата выставления и срок оплаты.",
        },
        {
          label: "Строки акта",
          text: "Абонентская плата по каждому лифту (оплаченные дни из дней месяца и дни простоя), затем запчасти и строки, добавленные вручную. Ниже список версий акта.",
        },
      ],
      howTo: [
        {
          title: "Как сформировать и утвердить акты месяца",
          steps: [
            "Откройте «Биллинг» > «Месяцы Биллинга» и нажмите на закончившийся месяц (у несформированного есть кнопка «Сформировать»).",
            "Проверьте «Перед утверждением»: всё, что «Блокирует», решите в окнах простоев и запчастей.",
            "Нажмите «Сформировать акты». После изменений в обслуживании нажмите «Сформировать заново»: черновики без изменений остаются как были.",
            "Проверьте акты: фильтр «Показать» > «С Предупреждениями» и «Изменились К Прошлому Месяцу».",
            "Нажмите «Утвердить N черновиков» и подтвердите. Акты получат номера, дату выставления (последний день месяца) и срок оплаты по договору; PDF делается при утверждении.",
          ],
          note: "Черновики с изменёнными данными или с предупреждением «Нет Правила НДС» или «Нет Тарифа» не утверждаются; сформируйте месяц заново или исправьте причину.",
        },
        {
          title: "Как выставить счета и отправить их в e-Factura",
          steps: [
            "Под актами, в «Счета-фактуры», нажмите «Выставить N счетов».",
            "Нажмите «Отправить в e-Factura»: счета загружаются как неподписанные черновики, подпись ставится в e-Factura.",
            "Если учётная запись e-Factura не подключена, нажмите «Скачать XML», загрузите файл в e-Factura вручную и нажмите «Отметить выгруженными».",
            "По желанию нажмите «Отправить клиентам» в «Отправленные письма», чтобы отправить документы по e-mail.",
          ],
        },
        {
          title: "Как исправить утверждённый акт",
          steps: [
            "Откройте акт и нажмите «Исправить», укажите причину.",
            "Появится новая версия-черновик по сегодняшним данным. Номер акта и платежи сохраняются.",
            "При необходимости нажмите «Добавить строку» (лифт, описание, количество, цена, причина).",
            "Утвердите черновик: он заменит прежнюю версию.",
          ],
          note: "В закрытом месяце исправить акт нельзя: сначала руководство открывает месяц снова.",
        },
        {
          title: "Как закрыть месяц",
          steps: [
            "Убедитесь, что черновиков нет, а все счета отправлены в e-Factura или отмечены выгруженными.",
            "Нажмите «Закрыть месяц» и подтвердите. После этого обслуживание, тарифы и покрытие за этот месяц не меняются.",
          ],
          note: "Страница клиента с его актами и платежами открывается из окна «Задолженность».",
        },
      ],
      statuses: [
        { label: "Не сформирован", text: "Акты месяца ещё не формировали." },
        { label: "На Проверке", text: "Акты сформированы, их проверяют и утверждают." },
        { label: "Закрыт", text: "Месяц закрыт, в нём ничего не меняется." },
        { label: "Черновик", text: "Акт рассчитан, но не утверждён; его можно пересчитать." },
        { label: "Утверждён", text: "Акт получил номер и больше не меняется." },
        {
          label: "Загружен В E-Factura / Экспортирован",
          text: "Счёт акта отправлен в e-Factura или выгружен XML-файлом.",
        },
        { label: "Заменён", text: "Прежняя версия, которую заменило исправление." },
        {
          label: "Аннулирован",
          text: "Черновик больше не нужен: договор не выставляется в этом месяце.",
        },
      ],
      mistakes: [
        {
          problem: "Нет кнопки «Утвердить N черновиков».",
          fix: "Сначала добавьте данные компании (ссылка «Добавить данные компании» в предупреждении): они печатаются на каждом акте.",
        },
        {
          problem: "Кнопка «Закрыть месяц» не нажимается.",
          fix: "Остались черновики, акты с изменёнными данными или счета, не отправленные в e-Factura и не выгруженные.",
        },
        {
          problem: "У утверждённого акта отметка «Данные Изменились».",
          fix: "После утверждения изменился простой, запчасть или тариф. Откройте акт и сделайте исправление.",
        },
      ],
    },
    ro: {
      title: "Luni De Facturare",
      captions: [
        "Luna de facturare: butoanele de sus, totalurile lunii și lista „Înainte de aprobare”.",
        "Mai jos pe aceeași pagină: actele lunii, facturile și e-mailurile trimise.",
        "Actul de lucrări: butoanele, rezumatul și rândurile actului.",
      ],
      purpose:
        "Aici contabilitatea generează în fiecare lună actele de lucrări pentru contractele de deservire, le verifică, le aprobă și trimite facturile în e-Factura. Actul se calculează din tarifele ascensoarelor, opririle confirmate și piesele aprobate. Sumele sunt în lei.",
      access: [
        "Fereastra o văd contabilitatea, conducerea și Administratorul Global.",
        "Contabilitatea generează, aprobă și corectează actele, adaugă rânduri manuale, emite facturile, le trimite în e-Factura și clienților prin e-mail și închide luna.",
        "Conducerea doar vede și descarcă fișierele și poate redeschide o lună închisă.",
        "Administratorul Global poate face totul.",
      ],
      screen: [
        {
          label: "Generează din nou, Aprobă, Închide luna",
          text: "Butoanele lunii. „Generează actele” (sau „Generează din nou”) recalculează ciornele, „Aprobă N ciorne” aprobă ciornele gata, „Închide luna” închide luna. Alături: „Toate PDF-urile (ZIP)” și „Descarcă rândurile (XLSX)”. La o lună închisă apare „Redeschide luna”.",
        },
        {
          label: "Acte, Ciorne, Aprobate, Totalul lunii",
          text: "Câte acte are luna, câte sunt încă ciorne, câte sunt aprobate și suma totală a lunii.",
        },
        {
          label: "Înainte de aprobare",
          text: "Ce trebuie rezolvat înainte de aprobare. „Blochează” oprește aprobarea (opriri de confirmat, piese de aprobat sau fără preț, rânduri fără regulă TVA), „Verifică” merită privit, „OK” e în regulă. Apăsați rândul pentru a deschide fereastra potrivită.",
        },
        {
          label: "Lista actelor",
          text: "Actul fiecărui contract: client, contract, stare, ascensoare, zile de oprire (cu albastru, cu suma scăzută pentru oprire), piese, total, diferența față de luna trecută și avertismente. Căutare după client sau contract și filtrul „Arată”. Bifați rânduri și apăsați „Generează pentru selectați” ca să le recalculați doar pe ele. Apăsați rândul pentru a deschide actul.",
        },
        {
          label: "Facturi",
          text: "Facturile lunii pe clienți: stare, starea în e-Factura, suma și problemele (de exemplu lipsește IDNO client). Butoanele „Emite N facturi”, „Trimite în e-Factura”, „Descarcă XML” și „Marchează exportate”.",
        },
        {
          label: "E-mailuri trimise",
          text: "Ce documente au plecat la clienți prin e-mail și când. „Trimite clienților” trimite facturile lunii cu actele PDF.",
        },
        {
          label: "Descarcă PDF, Aprobă, Adaugă rând, Corectează",
          text: "Butoanele actului. „Aprobă” aprobă această ciornă, „Adaugă rând” adaugă o lucrare pe care sistemul nu o calculează, „Corectează” începe corecția unui act aprobat.",
        },
        {
          label: "Rezumat",
          text: "Client, contract, număr (se atribuie la aprobare), versiune, sumele fără TVA, TVA și total, data emiterii și scadența.",
        },
        {
          label: "Rândurile actului",
          text: "Abonamentul fiecărui ascensor (zilele facturate din zilele lunii și zilele de oprire), apoi piesele și rândurile manuale. Dedesubt, lista versiunilor actului.",
        },
      ],
      howTo: [
        {
          title: "Cum generați și aprobați actele lunii",
          steps: [
            "Deschideți „Facturare” > „Luni De Facturare” și apăsați luna încheiată (o lună negenerată are butonul „Generează”).",
            "Verificați „Înainte de aprobare”: tot ce „Blochează” rezolvați în ferestrele de opriri și piese.",
            "Apăsați „Generează actele”. După schimbări în deservire apăsați „Generează din nou”: ciornele neschimbate rămân la fel.",
            "Verificați actele: filtrul „Arată” > „Cu Avertismente” și „Schimbate Față De Luna Trecută”.",
            "Apăsați „Aprobă N ciorne” și confirmați. Actele primesc numere, data emiterii (ultima zi a lunii) și scadența din contract; PDF-ul se face la aprobare.",
          ],
          note: "Ciornele cu date schimbate sau cu avertismentul „Fără Regulă TVA” ori „Fără Tarif” nu se aprobă; generați luna din nou sau rezolvați cauza.",
        },
        {
          title: "Cum emiteți facturile și le trimiteți în e-Factura",
          steps: [
            "Sub acte, la „Facturi”, apăsați „Emite N facturi”.",
            "Apăsați „Trimite în e-Factura”: facturile se încarcă drept ciorne nesemnate, le semnați în e-Factura.",
            "Dacă contul e-Factura nu este conectat, apăsați „Descarcă XML”, importați fișierul manual în e-Factura și apăsați „Marchează exportate”.",
            "Dacă vreți, apăsați „Trimite clienților” la „E-mailuri trimise” ca să trimiteți documentele prin e-mail.",
          ],
        },
        {
          title: "Cum corectați un act aprobat",
          steps: [
            "Deschideți actul, apăsați „Corectează” și scrieți motivul.",
            "Apare o versiune nouă (ciornă) din datele de azi. Numărul actului și plățile rămân.",
            "La nevoie apăsați „Adaugă rând” (ascensor, descriere, cantitate, preț, motiv).",
            "Aprobați ciorna: ea înlocuiește versiunea de până acum.",
          ],
          note: "Într-o lună închisă actul nu se poate corecta: întâi conducerea redeschide luna.",
        },
        {
          title: "Cum închideți luna",
          steps: [
            "Verificați că nu au rămas ciorne și că toate facturile sunt trimise în e-Factura sau marcate exportate.",
            "Apăsați „Închide luna” și confirmați. După aceasta deservirea, tarifele și acoperirea din această lună nu se mai schimbă.",
          ],
          note: "Pagina clientului, cu actele și plățile lui, se deschide din fereastra „Creanțe”.",
        },
      ],
      statuses: [
        { label: "Negenerată", text: "Actele lunii nu au fost încă generate." },
        { label: "În Verificare", text: "Actele sunt generate, se verifică și se aprobă." },
        { label: "Închisă", text: "Luna este închisă, nimic din ea nu se mai schimbă." },
        { label: "Ciornă", text: "Actul este calculat, dar neaprobat; se poate recalcula." },
        { label: "Aprobat", text: "Actul are număr și nu se mai schimbă." },
        {
          label: "Încărcat În E-Factura / Exportat",
          text: "Factura actului este trimisă în e-Factura sau exportată ca fișier XML.",
        },
        { label: "Înlocuit", text: "Versiune veche, înlocuită de o corecție." },
        {
          label: "Anulat",
          text: "Ciorna nu mai trebuie: contractul nu se facturează în această lună.",
        },
      ],
      mistakes: [
        {
          problem: "Nu există butonul „Aprobă N ciorne”.",
          fix: "Adăugați întâi datele companiei (linkul „Adaugă datele companiei” din avertisment): ele se tipăresc pe fiecare act.",
        },
        {
          problem: "Butonul „Închide luna” nu se apasă.",
          fix: "Au rămas ciorne, acte cu date schimbate sau facturi netrimise în e-Factura și neexportate.",
        },
        {
          problem: "Un act aprobat are eticheta „Date Schimbate”.",
          fix: "După aprobare s-a schimbat o oprire, o piesă sau un tarif. Deschideți actul și faceți o corecție.",
        },
      ],
    },
    en: {
      title: "Billing Months",
      captions: [
        "A billing month: the buttons at the top, the month's totals and the “Before approval” list.",
        "Lower on the same page: the month's statements, the invoices and the sent mail.",
        "A statement of works: its buttons, the summary and the statement lines.",
      ],
      purpose:
        "Here Accounting generates the monthly statements of works for the maintenance contracts, reviews them, approves them and sends the invoices to e-Factura. A statement is computed from the elevators' fees, the confirmed stops and the approved spare parts. Amounts are in lei.",
      access: [
        "Accounting, Management and the Global Admin see this window.",
        "Accounting generates, approves and corrects statements, adds manual lines, issues invoices, sends them to e-Factura and to clients by email, and closes the month.",
        "Management only views and downloads the files, and may reopen a closed month.",
        "The Global Admin can do everything.",
      ],
      screen: [
        {
          label: "Generate again, Approve, Close month",
          text: "The month's buttons. “Generate statements” (or “Generate again”) recomputes the drafts, “Approve N drafts” approves the ready ones, “Close month” closes the month. Next to them: “All PDFs (ZIP)” and “Download lines (XLSX)”. A closed month shows “Reopen month” instead.",
        },
        {
          label: "Statements, Drafts, Approved, Month total",
          text: "How many statements the month has, how many are still drafts, how many are approved, and the month's total.",
        },
        {
          label: "Before approval",
          text: "What must be settled before approval. “Blocks” stops approval (stops waiting for confirmation, parts waiting for approval or without a price, lines without a VAT rule), “Check” is worth a look, “OK” is fine. Click a line to open the window that settles it.",
        },
        {
          label: "Statements list",
          text: "One statement per contract: client, contract, status, elevators, idle days (in blue, with the amount taken off for the stop), parts, total, change vs last month and warnings. Search by client or contract and the “Show” filter. Tick rows and click “Generate for selected” to recompute only those. Click a row to open the statement.",
        },
        {
          label: "Invoices",
          text: "The month's invoices per client: status, e-Factura state, total and problems (for example “Client IDNO missing”). Buttons “Issue N invoices”, “Send to e-Factura”, “Download XML” and “Mark exported”.",
        },
        {
          label: "Sent Mail",
          text: "Which documents went to clients by email, and when. “Send to Clients” emails the month's invoices with the statement PDFs.",
        },
        {
          label: "Download PDF, Approve, Add line, Correct",
          text: "The statement's buttons. “Approve” approves this draft, “Add line” adds work the system does not compute, “Correct” starts a correction of an approved statement.",
        },
        {
          label: "Summary",
          text: "Client, contract, number (given on approval), version, net, VAT and total, issue date and due date.",
        },
        {
          label: "Statement lines",
          text: "The service fee of each elevator (billed days out of the month's days, and idle days), then spare parts and manual lines. Below them, the statement's versions.",
        },
      ],
      howTo: [
        {
          title: "How to generate and approve a month's statements",
          steps: [
            "Open Billing > Billing Months and click the month that ended (a month not generated yet has a “Generate” button).",
            "Check “Before approval”: settle everything marked “Blocks” in the stops and parts windows.",
            "Click “Generate statements”. After servicing changes click “Generate again”: drafts whose inputs did not change stay as they are.",
            "Review the statements: the “Show” filter > “With Warnings” and “Changed Vs Last Month”.",
            "Click “Approve N drafts” and confirm. The statements get numbers, the issue date (the month's last day) and the due date from the contract's payment terms; the PDF is made on approval.",
          ],
          note: "Drafts with changed inputs or with a “No VAT Rule” or “No Fee” warning are not approved; generate the month again or fix the cause.",
        },
        {
          title: "How to issue the invoices and send them to e-Factura",
          steps: [
            "Under the statements, in “Invoices”, click “Issue N invoices”.",
            "Click “Send to e-Factura”: the invoices are uploaded as unsigned drafts, and you sign them in e-Factura.",
            "If the e-Factura account is not connected, click “Download XML”, import the file into e-Factura by hand and click “Mark exported”.",
            "If you wish, click “Send to Clients” in “Sent Mail” to email the documents.",
          ],
        },
        {
          title: "How to correct an approved statement",
          steps: [
            "Open the statement, click “Correct” and give the reason.",
            "A new draft version is computed from today's data. The statement keeps its number and its payments.",
            "If needed, click “Add line” (elevator, description, quantity, unit price, reason).",
            "Approve the draft: it replaces the previous version.",
          ],
          note: "A statement in a closed month can't be corrected: Management reopens the month first.",
        },
        {
          title: "How to close a month",
          steps: [
            "Make sure no drafts are left and every invoice was sent to e-Factura or marked exported.",
            "Click “Close month” and confirm. From then on servicing records, fees and coverage dated in that month can't change.",
          ],
          note: "A client's page with their statements and payments opens from the Receivables window.",
        },
      ],
      statuses: [
        { label: "Not Generated", text: "The month's statements were not generated yet." },
        {
          label: "In Review",
          text: "The statements are generated and are being reviewed and approved.",
        },
        { label: "Closed", text: "The month is closed; nothing in it changes." },
        {
          label: "Draft",
          text: "The statement is computed but not approved; it can be recomputed.",
        },
        { label: "Approved", text: "The statement has its number and no longer changes." },
        {
          label: "Uploaded To E-Factura / Exported",
          text: "The statement's invoice was sent to e-Factura or exported as an XML file.",
        },
        { label: "Superseded", text: "An earlier version that a correction replaced." },
        {
          label: "Cancelled",
          text: "The draft is no longer needed: the contract does not bill this month.",
        },
      ],
      mistakes: [
        {
          problem: "There is no “Approve N drafts” button.",
          fix: "Add the company details first (the “Add company details” link in the warning): they are printed on every statement.",
        },
        {
          problem: "“Close month” can't be clicked.",
          fix: "Drafts, statements with changed inputs, or invoices not sent to e-Factura and not exported are left.",
        },
        {
          problem: "An approved statement shows “Inputs Changed”.",
          fix: "A stop, a part or a fee changed after approval. Open the statement and make a correction.",
        },
      ],
    },
  },
};
