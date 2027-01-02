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
  related: [
    "act-edits",
    "elevator-board",
    "stops",
    "parts",
    "receivables",
    "payments",
    "contracts",
  ],
  screenshots: ["month", "review", "statement"],
  guides: [
    {
      id: "generate-statements",
      howTo: 0,
      permissions: ["billing.statement.generate"],
      steps: [
        { textStep: 0, page: "/billing/periods", target: "table.billing-periods" },
        { textStep: 1, page: "/billing/periods/[month]", target: "billing.checklist" },
        { textStep: 2, page: "/billing/periods/[month]", target: "billing.generate" },
      ],
    },
    {
      id: "approve-statements",
      howTo: 1,
      permissions: ["billing.statement.approve", "billing.statement.generate"],
      steps: [
        { textStep: 0, page: "/billing/periods", target: "table.billing-periods" },
        {
          textStep: 1,
          page: "/billing/periods/[month]",
          target: "table.billing-review",
          look: true,
        },
        { textStep: 2, page: "/billing/periods/[month]", target: "billing.approve" },
        { textStep: 2, page: "/billing/periods/[month]", target: "billing.approve-yes" },
      ],
    },
    {
      id: "change-amount",
      howTo: 3,
      permissions: [
        "billing.statement.manual_line",
        "billing.statement.generate",
        "register.billed.direct",
      ],
      steps: [
        { textStep: 0, page: "/billing/periods", target: "table.billing-periods" },
        { textStep: 0, page: "/billing/periods/[month]", target: "table.billing-review" },
        { textStep: 0, page: "/billing/statements/[id]", target: "billing.change-amount" },
        { textStep: 1, page: "/billing/statements/[id]", target: "line-amount.scope" },
        { textStep: 2, page: "/billing/statements/[id]", target: "line-amount.amountBani" },
        { textStep: 2, page: "/billing/statements/[id]", target: "line-amount.reason" },
        { textStep: 2, page: "/billing/statements/[id]", target: "line-amount.submit" },
      ],
    },
    {
      id: "issue-invoices",
      howTo: 2,
      permissions: ["billing.statement.approve", "billing.efactura.upload"],
      steps: [
        { textStep: 0, page: "/billing/periods", target: "table.billing-periods" },
        { textStep: 0, page: "/billing/periods/[month]", target: "invoices.issue" },
        { textStep: 0, page: "/billing/periods/[month]", target: "invoices.yes" },
        { textStep: 1, page: "/billing/periods/[month]", target: "invoices.send" },
        { textStep: 1, page: "/billing/periods/[month]", target: "invoices.yes" },
      ],
    },
    {
      id: "delete-drafts",
      howTo: 4,
      permissions: ["billing.statement.generate"],
      steps: [
        { textStep: 0, page: "/billing/periods", target: "table.billing-periods" },
        { textStep: 0, page: "/billing/periods/[month]", target: "drafts.delete" },
        { textStep: 1, page: "/billing/periods/[month]", target: "drafts.delete-yes" },
      ],
    },
    {
      id: "correct-statement",
      howTo: 5,
      permissions: ["billing.statement.correct"],
      steps: [
        { textStep: 0, page: "/billing/periods", target: "table.billing-periods" },
        { textStep: 0, page: "/billing/periods/[month]", target: "table.billing-review" },
        { textStep: 0, page: "/billing/statements/[id]", target: "statement.correct" },
        { textStep: 0, page: "/billing/statements/[id]", target: "statement.correct-yes" },
      ],
    },
    {
      id: "close-month",
      howTo: 6,
      permissions: ["billing.period.close"],
      steps: [
        { textStep: 0, page: "/billing/periods", target: "table.billing-periods" },
        { textStep: 0, page: "/billing/periods/[month]", target: "billing.checklist" },
        { textStep: 1, page: "/billing/periods/[month]", target: "period.close" },
        { textStep: 1, page: "/billing/periods/[month]", target: "period.close-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Месяцы Биллинга",
      captions: [
        "Месяц биллинга: кнопки вверху, итоги месяца и список «Перед утверждением».",
        "Ниже на той же странице: акты месяца, счета-фактуры и отправленные письма.",
        "Акт выполненных работ: кнопки, сводка и строки акта.",
      ],
      purpose:
        "Здесь бухгалтерия формирует акты выполненных работ по договорам обслуживания (каждый месяц или раз в квартал, как указано в договоре), проверяет их, утверждает и отправляет счета в e-Factura. Акт считается по тарифам лифтов, подтверждённым простоям и одобренным запчастям. Суммы показаны в леях.",
      access: [
        "Окно видят бухгалтерия, руководство и главный администратор.",
        "Формировать, утверждать, исправлять акты, добавлять строки вручную, выставлять счета, отправлять их в e-Factura и клиентам по e-mail и закрывать месяц может бухгалтерия.",
        "Руководство только смотрит и скачивает файлы, а также может снова открыть закрытый месяц.",
        "Главный администратор может всё.",
      ],
      screen: [
        {
          label: "Сформировать заново, Утвердить, Закрыть месяц",
          text: "Кнопки месяца. «Сформировать акты» (или «Сформировать заново») пересчитывает черновики, «Утвердить N черновиков» утверждает готовые, «Удалить черновики» удаляет черновики месяца, «Закрыть месяц» закрывает месяц. Рядом «Все PDF (ZIP)» и «Скачать строки (XLSX)». У закрытого месяца вместо кнопок формирования, утверждения и закрытия есть «Открыть месяц»; «Все PDF (ZIP)» и «Скачать строки (XLSX)» остаются.",
        },
        {
          label: "Акты, Черновики, Утверждены, Итого за месяц",
          text: "Сколько актов в месяце, сколько из них ещё черновики, сколько утверждено и общая сумма месяца.",
        },
        {
          label: "Перед утверждением",
          text: "Что нужно решить до утверждения. «Блокирует» мешает утвердить (простои на подтверждение, запчасти на одобрение или без цены, черновики, которые нужно сформировать заново, строки без правила НДС). «Проверить» стоит посмотреть (простои без даты окончания, лифты без договора, лифты без тарифа, утверждённые акты с изменёнными данными). Черновик с лифтом без тарифа («Нет Тарифа») при утверждении всё равно не утверждается. «OK» в порядке. «Позже» называет договоры, по которым акт квартальный, и месяц, с которым он будет. Нажмите на строку, чтобы открыть нужное окно.",
        },
        {
          label: "Список актов",
          text: "По одному акту на каждый адрес договора: клиент (и адрес, если у договора несколько актов), договор, статус, лифты, дни простоя (синим, с суммой, снятой за простой), запчасти, итого, разница с прошлым актом и предупреждения. «Квартальный» отмечает акт за три месяца; он сравнивается с прошлым кварталом. Поиск по клиенту, договору или адресу и фильтр «Показать». Отметьте строки и нажмите «Сформировать для выбранных», чтобы пересчитать только их, или «Удалить выбранные черновики». Нажмите на строку, чтобы открыть акт.",
        },
        {
          label: "Счета-фактуры",
          text: "Счета месяца: у клиента один счёт на все его акты. Статус, состояние в e-Factura, сумма и проблемы (например, нет IDNO клиента). Кнопки «Выставить N счетов», «Отправить в e-Factura», «Скачать XML» и «Отметить выгруженными».",
        },
        {
          label: "Отправленные письма",
          text: "Какие документы ушли клиентам по e-mail и когда. «Отправить клиентам» отправляет счета месяца с актами в PDF. Клиент пропускается, если его счёта ещё нет в e-Factura, PDF ещё готовится, нет адреса e-mail или счёт уже отправлен. Поэтому повторное нажатие не отправляет письма второй раз: снова уходят только письма, которые не удалось отправить.",
        },
        {
          label:
            "Скачать PDF, Утвердить, Добавить строку, Удалить черновик, Разделить по адресам, Исправить",
          text: "Кнопки акта. «Утвердить» утверждает этот черновик, «Добавить строку» добавляет работу, которую система не считает: черновик сразу пересчитывается, а утверждённый акт получает отметку «Данные Изменились» и требует исправления. В акте этапа оплаты и в закрытом месяце строку добавить нельзя. «Удалить черновик» удаляет только этот черновик. «Исправить» начинает исправление утверждённого акта. «Разделить по адресам» есть только у утверждённого акта сразу на несколько адресов, какие делались раньше: вместо него появляется по одному утверждённому акту на адрес с новыми номерами, а сумма и счёт клиента не меняются. Кнопка не сработает, если счёт уже отправлен, по акту есть оплата или отсрочка либо месяц закрыт.",
        },
        {
          label: "Сводка",
          text: "Клиент, договор, номер (присваивается при утверждении), версия, суммы без НДС, НДС и итого, дата выставления и срок оплаты.",
        },
        {
          label: "Строки акта",
          text: "Абонентская плата по каждому лифту (оплаченные дни из дней месяца и дни простоя), затем запчасти и строки, добавленные вручную. Бухгалтерия правит черновики в окне «Правка Актов» (кнопка «Править акт»), и правки согласует Руководитель Обслуживания. Карандаш у цены меняет сумму сразу и есть только у Главного Администратора; у суммы, заданной вручную, есть отметка «Вручную», сумма по расчёту и стрелка, которая её возвращает. В квартальном акте под лифтом показан каждый из трёх месяцев, а сумма, заданная вручную, действует за весь квартал. Ниже список версий акта.",
        },
      ],
      howTo: [
        {
          title: "Как сформировать акты месяца",
          steps: [
            "Откройте «Биллинг» > «Месяцы Биллинга» и нажмите на закончившийся месяц (у несформированного есть кнопка «Сформировать»).",
            "Проверьте «Перед утверждением»: всё, что «Блокирует», решите в окнах простоев и запчастей.",
            "Нажмите «Сформировать акты». После изменений в обслуживании нажмите «Сформировать заново»: черновики без изменений остаются как были.",
          ],
        },
        {
          title: "Как утвердить акты месяца",
          steps: [
            "Откройте «Биллинг» > «Месяцы Биллинга» и нажмите на месяц со сформированными актами.",
            "Проверьте акты: фильтр «Показать» > «С Предупреждениями» и «Изменились К Прошлому Периоду».",
            "Нажмите «Утвердить N черновиков» и подтвердите. Акты получат номера, дату выставления (последний день месяца) и срок оплаты по договору; PDF делается при утверждении.",
          ],
          note: "Черновики, которые нужно сформировать заново, черновики с изменёнными данными и черновики с предупреждением «Нет Правила НДС» или «Нет Тарифа» не утверждаются; сформируйте месяц заново или исправьте причину.",
        },
        {
          title: "Как выставить счета и отправить их в e-Factura",
          steps: [
            "Под актами, в «Счета-фактуры», нажмите «Выставить N счетов».",
            "Нажмите «Отправить в e-Factura»: счета загружаются как неподписанные черновики, подпись ставится в e-Factura.",
            "Если учётная запись e-Factura не подключена, нажмите «Скачать XML», загрузите файл в e-Factura вручную и нажмите «Отметить выгруженными».",
            "По желанию нажмите «Отправить клиентам» в «Отправленные письма», чтобы отправить документы по e-mail. Клиенты, которых пока нельзя отправить, показаны с причиной; уже отправленные пропускаются.",
          ],
        },
        {
          title: "Как изменить сумму в черновике",
          steps: [
            "Откройте акт и нажмите карандаш у цены лифта.",
            "Выберите, на сколько действует сумма. «Только этот месяц» меняет одну строку этого акта: договор остаётся прежним, а простои эту сумму больше не уменьшают. «С этого месяца и дальше» меняет ежемесячную оплату лифта в договоре.",
            "Введите сумму без НДС и причину, сохраните. Итоги пересчитаются сразу.",
          ],
          note: "Так, сразу и без согласования, меняет сумму только Главный Администратор. Бухгалтерия открывает акт, нажимает «Править акт» и отправляет правку на согласование. В утверждённом акте сначала нажмите «Исправить». Сумму «Только этот месяц» повторное формирование не стирает; вернуть расчёт можно стрелкой у цены.",
        },
        {
          title: "Как удалить черновики",
          steps: [
            "Откройте месяц и нажмите «Удалить черновики». Чтобы удалить только некоторые, отметьте их в списке и нажмите «Удалить выбранные черновики».",
            "Укажите причину и подтвердите.",
          ],
          note: "Утверждённые акты не удаляются. Когда черновиков и утверждённых актов не осталось, месяц снова «Не Сформирован». Ручные строки и суммы, заданные вручную, вернутся при новом формировании. Суммы, заданные вручную в удалённом исправлении, не сохраняются.",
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
            "Убедитесь, что не осталось черновиков актов, актов с изменёнными данными или на повторное формирование, что все счета выставлены («Выставить N счетов») и отправлены в e-Factura или отмечены выгруженными. Акт, последнюю версию которого e-Factura отклонила, сначала исправьте. По каждому договору, которому в этом месяце положен акт, акт должен быть, а простои и запчасти квартальных договоров за месяц решены.",
            "Нажмите «Закрыть месяц» и подтвердите. После этого обслуживание, тарифы и покрытие за этот месяц не меняются.",
          ],
          note: "Страница клиента с его актами и платежами открывается из окна «Задолженность».",
        },
      ],
      statuses: [
        {
          label: "Не сформирован",
          text: "Акты месяца ещё не формировали, или все черновики удалили.",
        },
        {
          label: "Открыт",
          text: "Месяц открыт, но акты по договорам обслуживания в нём ещё не сформированы.",
        },
        { label: "На Проверке", text: "Акты сформированы, их проверяют и утверждают." },
        { label: "Закрыт", text: "Месяц закрыт, в нём ничего не меняется." },
        { label: "Черновик", text: "Акт рассчитан, но не утверждён; его можно пересчитать." },
        { label: "Утверждён", text: "Акт получил номер и больше не меняется." },
        {
          label: "Загружен В E-Factura / Экспортирован",
          text: "Счёт акта отправлен в e-Factura или выгружен XML-файлом.",
        },
        { label: "Подписан", text: "Счёт акта подписан в e-Factura; акт считается отправленным." },
        {
          label: "Доставлен",
          text: "Счёт акта доставлен покупателю; как и «Подписан», акт считается отправленным.",
        },
        {
          label: "Отклонён",
          text: "e-Factura отклонила счёт (покупатель отказался или счёт аннулирован в e-Factura). Исправьте акт: пока последняя версия отклонена, месяц не закрывается.",
        },
        { label: "Заменён", text: "Прежняя версия, которую заменило исправление." },
        {
          label: "Аннулирован",
          text: "Черновик удалили, или договор не выставляется в этом месяце.",
        },
      ],
      mistakes: [
        {
          problem: "Нет кнопки «Утвердить N черновиков».",
          fix: "Сначала добавьте данные компании (ссылка «Добавить данные компании» в предупреждении): они печатаются на каждом акте.",
        },
        {
          problem: "Кнопка «Закрыть месяц» не нажимается.",
          fix: "Остались черновики актов, акты с изменёнными данными или на повторное формирование, невыставленные счета, счета, не отправленные в e-Factura и не выгруженные, акт, который отклонила e-Factura (его нужно исправить), или договор, по которому в этом месяце нужен акт, а его нет (сформируйте месяц), либо не решён простой или запчасть квартального договора.",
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
        "Aici contabilitatea generează actele de lucrări pentru contractele de deservire (în fiecare lună sau o dată pe trimestru, după contract), le verifică, le aprobă și trimite facturile în e-Factura. Actul se calculează din tarifele ascensoarelor, opririle confirmate și piesele aprobate. Sumele sunt în lei.",
      access: [
        "Fereastra o văd contabilitatea, conducerea și Administratorul Global.",
        "Contabilitatea generează, aprobă și corectează actele, adaugă rânduri manuale, emite facturile, le trimite în e-Factura și clienților prin e-mail și închide luna.",
        "Conducerea doar vede și descarcă fișierele și poate redeschide o lună închisă.",
        "Administratorul Global poate face totul.",
      ],
      screen: [
        {
          label: "Generează din nou, Aprobă, Închide luna",
          text: "Butoanele lunii. „Generează actele” (sau „Generează din nou”) recalculează ciornele, „Aprobă N ciorne” aprobă ciornele gata, „Șterge ciornele” șterge ciornele lunii, „Închide luna” închide luna. Alături: „Toate PDF-urile (ZIP)” și „Descarcă rândurile (XLSX)”. La o lună închisă, în locul butoanelor de generare, aprobare și închidere apare „Redeschide luna”; „Toate PDF-urile (ZIP)” și „Descarcă rândurile (XLSX)” rămân.",
        },
        {
          label: "Acte, Ciorne, Aprobate, Totalul lunii",
          text: "Câte acte are luna, câte sunt încă ciorne, câte sunt aprobate și suma totală a lunii.",
        },
        {
          label: "Înainte de aprobare",
          text: "Ce trebuie rezolvat înainte de aprobare. „Blochează” oprește aprobarea (opriri de confirmat, piese de aprobat sau fără preț, ciorne de generat din nou, rânduri fără regulă TVA). „Verifică” merită privit (opriri fără dată de sfârșit, ascensoare fără contract, ascensoare fără tarif, acte aprobate cu date schimbate). O ciornă cu un ascensor fără tarif („Fără Tarif”) tot nu se aprobă. „OK” e în regulă. „Mai târziu” numește contractele cu act trimestrial și luna cu care se face. Apăsați rândul pentru a deschide fereastra potrivită.",
        },
        {
          label: "Lista actelor",
          text: "Câte un act pentru fiecare adresă a contractului: client (și adresa, dacă contractul are mai multe acte), contract, stare, ascensoare, zile de oprire (cu albastru, cu suma scăzută pentru oprire), piese, total, diferența față de actul precedent și avertismente. „Trimestrial” arată un act pentru trei luni; el se compară cu trimestrul precedent. Căutare după client, contract sau adresă și filtrul „Arată”. Bifați rânduri și apăsați „Generează pentru selectați” ca să le recalculați doar pe ele sau „Șterge ciornele selectate”. Apăsați rândul pentru a deschide actul.",
        },
        {
          label: "Facturi",
          text: "Facturile lunii pe clienți: stare, starea în e-Factura, suma și problemele (de exemplu lipsește IDNO client). Butoanele „Emite N facturi”, „Trimite în e-Factura”, „Descarcă XML” și „Marchează exportate”.",
        },
        {
          label: "E-mailuri trimise",
          text: "Ce documente au plecat la clienți prin e-mail și când. „Trimite clienților” trimite facturile lunii cu actele PDF. Un client este sărit dacă factura lui nu e încă în e-Factura, PDF-ul e în pregătire, nu are adresă de e-mail sau factura a fost trimisă deja. De aceea o nouă apăsare nu trimite e-mailurile a doua oară: pleacă din nou doar cele care nu au putut fi trimise.",
        },
        {
          label: "Descarcă PDF, Aprobă, Adaugă rând, Șterge ciorna, Împarte pe adrese, Corectează",
          text: "Butoanele actului. „Aprobă” aprobă această ciornă, „Adaugă rând” adaugă o lucrare pe care sistemul nu o calculează: ciorna se recalculează imediat, iar un act aprobat primește eticheta „Date Schimbate” și are nevoie de o corecție. La un act de etapă de plată și într-o lună închisă nu se pot adăuga rânduri. „Șterge ciorna” șterge doar această ciornă. „Corectează” începe corecția unui act aprobat. „Împarte pe adrese” apare doar la un act aprobat pentru mai multe adrese, cum se făceau înainte: în locul lui apare câte un act aprobat pentru fiecare adresă, cu numere noi, iar suma și factura clientului nu se schimbă. Butonul nu funcționează dacă factura a fost deja trimisă, actul are o plată sau o amânare ori luna este închisă.",
        },
        {
          label: "Rezumat",
          text: "Client, contract, număr (se atribuie la aprobare), versiune, sumele fără TVA, TVA și total, data emiterii și scadența.",
        },
        {
          label: "Rândurile actului",
          text: "Abonamentul fiecărui ascensor (zilele facturate din zilele lunii și zilele de oprire), apoi piesele și rândurile manuale. Contabilitatea corectează ciornele în „Corectarea Actelor” (butonul „Corectează actul”), iar corectările le aprobă Șeful Deservirii. Creionul de lângă preț schimbă suma imediat și îl are doar Administratorul Global; o sumă pusă manual are eticheta „Manual”, suma calculată și o săgeată care o readuce. Într-un act trimestrial, sub ascensor apare fiecare dintre cele trei luni, iar suma pusă manual este pentru tot trimestrul. Dedesubt, lista versiunilor actului.",
        },
      ],
      howTo: [
        {
          title: "Cum generați actele lunii",
          steps: [
            "Deschideți „Facturare” > „Luni De Facturare” și apăsați luna încheiată (o lună negenerată are butonul „Generează”).",
            "Verificați „Înainte de aprobare”: tot ce „Blochează” rezolvați în ferestrele de opriri și piese.",
            "Apăsați „Generează actele”. După schimbări în deservire apăsați „Generează din nou”: ciornele neschimbate rămân la fel.",
          ],
        },
        {
          title: "Cum aprobați actele lunii",
          steps: [
            "Deschideți „Facturare” > „Luni De Facturare” și apăsați luna cu acte generate.",
            "Verificați actele: filtrul „Arată” > „Cu Avertismente” și „Schimbate Față De Perioada Trecută”.",
            "Apăsați „Aprobă N ciorne” și confirmați. Actele primesc numere, data emiterii (ultima zi a lunii) și scadența din contract; PDF-ul se face la aprobare.",
          ],
          note: "Ciornele de generat din nou, ciornele cu date schimbate și ciornele cu avertismentul „Fără Regulă TVA” ori „Fără Tarif” nu se aprobă; generați luna din nou sau rezolvați cauza.",
        },
        {
          title: "Cum emiteți facturile și le trimiteți în e-Factura",
          steps: [
            "Sub acte, la „Facturi”, apăsați „Emite N facturi”.",
            "Apăsați „Trimite în e-Factura”: facturile se încarcă drept ciorne nesemnate, le semnați în e-Factura.",
            "Dacă contul e-Factura nu este conectat, apăsați „Descarcă XML”, importați fișierul manual în e-Factura și apăsați „Marchează exportate”.",
            "Dacă vreți, apăsați „Trimite clienților” la „E-mailuri trimise” ca să trimiteți documentele prin e-mail. Clienții care nu pot primi încă apar cu motivul; cei trimiși deja sunt săriți.",
          ],
        },
        {
          title: "Cum schimbați suma într-o ciornă",
          steps: [
            "Deschideți actul și apăsați creionul de lângă prețul ascensorului.",
            "Alegeți cât timp se aplică suma. „Doar luna aceasta” schimbă un singur rând din acest act: contractul rămâne la fel, iar opririle nu mai reduc suma. „Din luna aceasta înainte” schimbă plata lunară a ascensorului din contract.",
            "Scrieți suma fără TVA și motivul, apoi salvați. Totalurile se recalculează imediat.",
          ],
          note: "Așa, imediat și fără aprobare, schimbă suma doar Administratorul Global. Contabilitatea deschide actul, apasă „Corectează actul” și trimite corectarea spre aprobare. La un act aprobat apăsați întâi „Corectează”. Generarea din nou nu șterge suma „Doar luna aceasta”; săgeata de lângă preț readuce suma calculată.",
        },
        {
          title: "Cum ștergeți ciornele",
          steps: [
            "Deschideți luna și apăsați „Șterge ciornele”. Ca să ștergeți doar unele, bifați-le în listă și apăsați „Șterge ciornele selectate”.",
            "Scrieți motivul și confirmați.",
          ],
          note: "Actele aprobate nu se șterg. Când nu mai rămâne nicio ciornă și niciun act aprobat, luna este din nou „Negenerată”. Rândurile manuale și sumele puse manual revin la o nouă generare. O corecție ștearsă pierde sumele puse manual în ea.",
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
            "Verificați că nu au rămas ciorne de acte, acte cu date schimbate sau de generat din nou, că toate facturile sunt emise („Emite N facturi”) și trimise în e-Factura sau marcate exportate. Un act a cărui ultimă versiune a fost respinsă de e-Factura trebuie întâi corectat. Fiecare contract căruia i se cuvine act în această lună trebuie să îl aibă, iar opririle și piesele lunii la contractele trimestriale trebuie decise.",
            "Apăsați „Închide luna” și confirmați. După aceasta deservirea, tarifele și acoperirea din această lună nu se mai schimbă.",
          ],
          note: "Pagina clientului, cu actele și plățile lui, se deschide din fereastra „Creanțe”.",
        },
      ],
      statuses: [
        {
          label: "Negenerată",
          text: "Actele lunii nu au fost încă generate sau toate ciornele au fost șterse.",
        },
        {
          label: "Deschisă",
          text: "Luna este deschisă, dar actele contractelor de deservire nu au fost încă generate.",
        },
        { label: "În Verificare", text: "Actele sunt generate, se verifică și se aprobă." },
        { label: "Închisă", text: "Luna este închisă, nimic din ea nu se mai schimbă." },
        { label: "Ciornă", text: "Actul este calculat, dar neaprobat; se poate recalcula." },
        { label: "Aprobat", text: "Actul are număr și nu se mai schimbă." },
        {
          label: "Încărcat În E-Factura / Exportat",
          text: "Factura actului este trimisă în e-Factura sau exportată ca fișier XML.",
        },
        {
          label: "Semnat",
          text: "Factura actului este semnată în e-Factura; actul contează ca trimis.",
        },
        {
          label: "Livrat",
          text: "Factura actului a ajuns la cumpărător; ca și „Semnat”, actul contează ca trimis.",
        },
        {
          label: "Respins",
          text: "e-Factura a respins factura (cumpărătorul a refuzat-o sau a fost anulată în e-Factura). Corectați actul: cât timp ultima versiune e respinsă, luna nu se închide.",
        },
        { label: "Înlocuit", text: "Versiune veche, înlocuită de o corecție." },
        {
          label: "Anulat",
          text: "Ciorna a fost ștearsă sau contractul nu se facturează în această lună.",
        },
      ],
      mistakes: [
        {
          problem: "Nu există butonul „Aprobă N ciorne”.",
          fix: "Adăugați întâi datele companiei (linkul „Adaugă datele companiei” din avertisment): ele se tipăresc pe fiecare act.",
        },
        {
          problem: "Butonul „Închide luna” nu se apasă.",
          fix: "Au rămas ciorne de acte, acte cu date schimbate sau de generat din nou, facturi neemise, facturi netrimise în e-Factura și neexportate, un act respins de e-Factura (trebuie corectat) sau un contract care trebuie să aibă act în această lună și nu are (generați luna), sau o oprire ori o piesă nedecisă la un contract trimestrial.",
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
        "Here Accounting generates the statements of works for the maintenance contracts (every month, or once a quarter where the contract says so), reviews them, approves them and sends the invoices to e-Factura. A statement is computed from the elevators' fees, the confirmed stops and the approved spare parts. Amounts are in lei.",
      access: [
        "Accounting, Management and the Global Admin see this window.",
        "Accounting generates, approves and corrects statements, adds manual lines, issues invoices, sends them to e-Factura and to clients by email, and closes the month.",
        "Management only views and downloads the files, and may reopen a closed month.",
        "The Global Admin can do everything.",
      ],
      screen: [
        {
          label: "Generate again, Approve, Close month",
          text: "The month's buttons. “Generate statements” (or “Generate again”) recomputes the drafts, “Approve N drafts” approves the ready ones, “Delete drafts” deletes the month's drafts, “Close month” closes the month. Next to them: “All PDFs (ZIP)” and “Download lines (XLSX)”. A closed month shows “Reopen month” instead of the generate, approve and close buttons; “All PDFs (ZIP)” and “Download lines (XLSX)” stay.",
        },
        {
          label: "Statements, Drafts, Approved, Month total",
          text: "How many statements the month has, how many are still drafts, how many are approved, and the month's total.",
        },
        {
          label: "Before approval",
          text: "What must be settled before approval. “Blocks” stops approval (stops waiting for confirmation, parts waiting for approval or without a price, drafts to generate again, lines without a VAT rule). “Check” is worth a look (stops without an end date, elevators without a contract, elevators without a fee, approved statements whose inputs changed). A draft with an elevator without a fee (“No Fee”) is still refused on approval. “OK” is fine. “Later” names the contracts that get a quarterly statement, and with which month. Click a line to open the window that settles it.",
        },
        {
          label: "Statements list",
          text: "One statement per address of a contract: client (and the address, when the contract has several statements), contract, status, elevators, idle days (in blue, with the amount taken off for the stop), parts, total, change vs the previous statement and warnings. “Quarterly” marks a statement for three months; it is compared with the quarter before. Search by client, contract or address and the “Show” filter. Tick rows and click “Generate for selected” to recompute only those, or “Delete selected drafts”. Click a row to open the statement.",
        },
        {
          label: "Invoices",
          text: "The month's invoices per client: status, e-Factura state, total and problems (for example “Client IDNO missing”). Buttons “Issue N invoices”, “Send to e-Factura”, “Download XML” and “Mark exported”.",
        },
        {
          label: "Sent Mail",
          text: "Which documents went to clients by email, and when. “Send to Clients” emails the month's invoices with the statement PDFs. A client is skipped when the invoice is not in e-Factura yet, the PDF is still being prepared, there is no email address, or it was already emailed. So clicking again does not email anyone twice: only emails that failed go again.",
        },
        {
          label: "Download PDF, Approve, Add line, Delete draft, Split by address, Correct",
          text: "The statement's buttons. “Approve” approves this draft, “Add line” adds work the system does not compute: a draft is recomputed at once, and an approved statement shows “Inputs Changed” and needs a correction. Lines can't be added to a payment milestone statement or in a closed month. “Delete draft” deletes only this draft. “Correct” starts a correction of an approved statement. “Split by address” appears only on an approved statement that covers several addresses, as they were made before: one approved statement per address replaces it, with new numbers, and the amount and the client's invoice don't change. It is refused when the invoice was already sent, the statement has a payment or a deferral, or the month is closed.",
        },
        {
          label: "Summary",
          text: "Client, contract, number (given on approval), version, net, VAT and total, issue date and due date.",
        },
        {
          label: "Statement lines",
          text: "The service fee of each elevator (billed days out of the month's days, and idle days), then spare parts and manual lines. Accounting edits drafts under Edit Statements (the “Edit statement” button) and the Head Of Servicing approves the edits. The pencil next to a price changes the amount at once and only the Global Admin has it; an amount set by hand shows a “Manual” badge, the computed amount and an arrow that brings it back. On a quarterly statement each of the three months is listed under the elevator, and an amount set by hand is for the whole quarter. Below them, the statement's versions.",
        },
      ],
      howTo: [
        {
          title: "How to generate a month's statements",
          steps: [
            "Open Billing > Billing Months and click the month that ended (a month not generated yet has a “Generate” button).",
            "Check “Before approval”: settle everything marked “Blocks” in the stops and parts windows.",
            "Click “Generate statements”. After servicing changes click “Generate again”: drafts whose inputs did not change stay as they are.",
          ],
        },
        {
          title: "How to approve a month's statements",
          steps: [
            "Open Billing > Billing Months and click a month whose statements are generated.",
            "Review the statements: the “Show” filter > “With Warnings” and “Changed Vs Previous”.",
            "Click “Approve N drafts” and confirm. The statements get numbers, the issue date (the month's last day) and the due date from the contract's payment terms; the PDF is made on approval.",
          ],
          note: "Drafts to generate again, drafts with changed inputs and drafts with a “No VAT Rule” or “No Fee” warning are not approved; generate the month again or fix the cause.",
        },
        {
          title: "How to issue the invoices and send them to e-Factura",
          steps: [
            "Under the statements, in “Invoices”, click “Issue N invoices”.",
            "Click “Send to e-Factura”: the invoices are uploaded as unsigned drafts, and you sign them in e-Factura.",
            "If the e-Factura account is not connected, click “Download XML”, import the file into e-Factura by hand and click “Mark exported”.",
            "If you wish, click “Send to Clients” in “Sent Mail” to email the documents. Clients that can't be emailed yet are listed with the reason; those already emailed are skipped.",
          ],
        },
        {
          title: "How to change an amount on a draft",
          steps: [
            "Open the statement and click the pencil by the elevator's price.",
            "Choose how long the amount applies. “This month only” changes one line of this statement: the contract stays the same, and stopped days no longer reduce the amount. “From this month on” changes the elevator's monthly fee in the contract.",
            "Type the amount before VAT and the reason, then save. The totals are recomputed at once.",
          ],
          note: "Only the Global Admin changes an amount this way, at once and without approval. Accounting opens the statement, presses “Edit statement” and sends the edit for approval. On an approved statement, click “Correct” first. Generating again keeps a “This month only” amount; the arrow by the price brings the computed one back.",
        },
        {
          title: "How to delete drafts",
          steps: [
            "Open the month and click “Delete drafts”. To delete only some, tick them in the list and click “Delete selected drafts”.",
            "Type the reason and confirm.",
          ],
          note: "Approved statements are never deleted. When no draft or approved statement is left, the month is “Not Generated” again. Manual lines and amounts set by hand come back when you generate it again. A deleted correction loses the amounts set by hand in it.",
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
            "Make sure no draft statements, statements with changed inputs or drafts to generate again are left, and that every invoice was issued (“Issue N invoices”) and sent to e-Factura or marked exported. A statement whose latest version e-Factura rejected must be corrected first. Every contract that is due this month must have its statement, and the month's stops and parts of quarterly contracts must be decided.",
            "Click “Close month” and confirm. From then on servicing records, fees and coverage dated in that month can't change.",
          ],
          note: "A client's page with their statements and payments opens from the Receivables window.",
        },
      ],
      statuses: [
        {
          label: "Not Generated",
          text: "The month's statements were not generated yet, or all drafts were deleted.",
        },
        {
          label: "Open",
          text: "The month is open, but the maintenance contracts' statements were not generated in it yet.",
        },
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
        {
          label: "Signed",
          text: "The statement's invoice is signed in e-Factura; it counts as sent.",
        },
        {
          label: "Delivered",
          text: "The statement's invoice reached the buyer; like “Signed”, it counts as sent.",
        },
        {
          label: "Rejected",
          text: "e-Factura rejected the invoice (the buyer refused it or it was cancelled in e-Factura). Correct the statement: while its latest version is rejected, the month can't close.",
        },
        { label: "Superseded", text: "An earlier version that a correction replaced." },
        {
          label: "Cancelled",
          text: "The draft was deleted, or the contract does not bill this month.",
        },
      ],
      mistakes: [
        {
          problem: "There is no “Approve N drafts” button.",
          fix: "Add the company details first (the “Add company details” link in the warning): they are printed on every statement.",
        },
        {
          problem: "“Close month” can't be clicked.",
          fix: "Draft statements, statements with changed inputs or to generate again, invoices not issued yet, invoices not sent to e-Factura and not exported, a statement e-Factura rejected (it needs a correction) a contract that should have a statement this month and has none (generate the month), or a stop or part of a quarterly contract still to decide are left.",
        },
        {
          problem: "An approved statement shows “Inputs Changed”.",
          fix: "A stop, a part or a fee changed after approval. Open the statement and make a correction.",
        },
      ],
    },
  },
};
