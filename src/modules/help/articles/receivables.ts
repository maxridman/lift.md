import type { HelpArticle } from "../engine/article";

/** Billing > Receivables: who owes what, open items and due date deferrals (ADR-100). */
export const receivables: HelpArticle = {
  id: "receivables",
  section: "finance",
  routes: ["/billing/receivables"],
  permissions: ["billing.read", "billing.receivables.read"],
  related: ["payments", "billing-periods", "bank", "clients"],
  screenshots: ["receivables", "open-items"],
  guides: [
    {
      id: "add-receivable",
      howTo: 1,
      permissions: ["billing.payment.write"],
      steps: [
        { textStep: 0, page: "/billing/receivables", target: "receivables.add" },
        { textStep: 1, page: "/billing/receivables", target: "add-receivable.clientId" },
        { textStep: 1, page: "/billing/receivables", target: "add-receivable.typeId" },
        { textStep: 1, page: "/billing/receivables", target: "add-receivable.description" },
        { textStep: 1, page: "/billing/receivables", target: "add-receivable.amountBani" },
        { textStep: 1, page: "/billing/receivables", target: "add-receivable.dueDate" },
        { textStep: 2, page: "/billing/receivables", target: "add-receivable.submit" },
      ],
    },
    {
      id: "defer-payment",
      howTo: 2,
      permissions: ["billing.deferral.write"],
      steps: [
        { textStep: 0, page: "/billing/receivables", target: "receivables.defer" },
        { textStep: 1, page: "/billing/receivables", target: "request-deferral.toDue" },
        { textStep: 1, page: "/billing/receivables", target: "request-deferral.reason" },
        { textStep: 1, page: "/billing/receivables", target: "request-deferral.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Задолженность",
      captions: [
        "Задолженность по клиентам: кнопки вверху, общие суммы и список клиентов.",
        "Ниже на той же странице: открытые позиции, каждая отдельной строкой.",
      ],
      purpose:
        "Здесь видно, сколько должен каждый клиент на сегодня и сколько из этого просрочено. Ниже перечислены все неоплаченные акты и задолженности вне актов, с отсрочками сроков оплаты. Суммы показаны в леях.",
      access: [
        "Полностью окно видят бухгалтерия, руководство и главный администратор.",
        "Руководитель обслуживания видит только итоги по клиентам, без открытых позиций и без страниц клиентов.",
        "Добавлять и аннулировать задолженности может бухгалтерия. Просить отсрочку могут бухгалтерия и руководство, одобряет или отклоняет её бухгалтерия.",
        "«Напомнить должникам» доступно бухгалтерии и руководству, «Скачать XLSX» тем, у кого есть право выгрузки.",
      ],
      screen: [
        {
          label: "Напомнить должникам",
          text: "Отправляет напоминание по SMS или e-mail по шаблону каждому клиенту с просроченным долгом. Кнопка неактивна, если просроченных долгов нет.",
        },
        { label: "Скачать XLSX", text: "Таблица задолженности по клиентам в Excel." },
        {
          label: "Всего к оплате / Всего просрочено",
          text: "Сколько должны все клиенты вместе и сколько из этого уже просрочено.",
        },
        {
          label: "Список клиентов",
          text: "По строке на клиента: статус, к оплате, просрочено, самый ранний просроченный срок, неоплаченные акты и аванс. Поиск клиента и фильтр «Статус». Нажмите на строку, чтобы открыть акты и платежи клиента и «Отправить напоминание» только ему.",
        },
        {
          label: "Добавить задолженность",
          text: "Деньги, которые клиент должен вне актов, например аренда офиса или согласованный платёж: клиент, тип, описание, сумма, дата выставления и срок.",
        },
        {
          label: "Открытые Позиции",
          text: "Каждый неоплаченный акт и задолженность отдельной строкой: клиент, тип, отдел, когда выставлено, срок (с отметкой «Просрочено» или «Отсрочено, было …») и сколько осталось оплатить. Фильтры «Тип», «Отдел» и «Выставлено». Кнопки «Отсрочить» и «Аннулировать» в строке.",
        },
      ],
      howTo: [
        {
          title: "Как найти, кто просрочил оплату",
          steps: [
            "Откройте «Биллинг» > «Задолженность».",
            "В фильтре «Статус» выберите «Просрочено».",
            "Нажмите на клиента: откроются его акты со сроками и суммами оплаты и полученные платежи.",
            "Нажмите «Отправить напоминание», выберите шаблон и способ отправки.",
          ],
          note: "Сообщения уходят контактам клиента для документов, иначе на e-mail и телефон клиента. Каждое сообщение записывается у клиента.",
        },
        {
          title: "Как записать долг вне акта",
          steps: [
            "Под списком клиентов нажмите «Добавить задолженность».",
            "Выберите клиента и тип, опишите долг, укажите сумму, дату выставления и срок.",
            "Сохраните: строка появится в «Открытые Позиции», а сумма в долге клиента.",
          ],
          note: "Ошибочную задолженность аннулируют кнопкой «Аннулировать» с причиной, пока на неё не применён платёж.",
        },
        {
          title: "Как оформить отсрочку оплаты",
          steps: [
            "В «Открытые Позиции» найдите акт или задолженность и нажмите «Отсрочить».",
            "Укажите новый срок (позже текущего), причину и при желании приложите письмо клиента.",
            "Просьба появится в «Отсрочки». Бухгалтер нажимает «Одобрить» (можно с примечанием) или «Отклонить» с причиной.",
          ],
          note: "Срок переносится только после одобрения. По одной позиции одновременно может ждать только одна просьба.",
        },
      ],
      statuses: [
        { label: "Просрочено", text: "У клиента есть долг, срок оплаты которого прошёл." },
        { label: "К Оплате", text: "Клиент должен, но срок ещё не наступил." },
        {
          label: "Аванс",
          text: "Клиент заплатил больше, чем должен: остаток ждёт следующих актов.",
        },
        { label: "Запрошена", text: "Отсрочка ждёт решения." },
        { label: "Одобрена", text: "Срок перенесён на новую дату." },
        { label: "Отклонена", text: "Срок остался прежним." },
      ],
      mistakes: [
        {
          problem: "Клиента нет в списке, хотя акт выставлен.",
          fix: "Здесь только утверждённые акты. Проверьте, утверждён ли акт в окне «Месяцы Биллинга».",
        },
        {
          problem: "Нет кнопки «Аннулировать» у задолженности.",
          fix: "На неё уже применён платёж. Сначала снимите оплату на странице платежа.",
        },
      ],
    },
    ro: {
      title: "Creanțe",
      captions: [
        "Creanțele pe clienți: butoanele de sus, totalurile și lista clienților.",
        "Mai jos pe aceeași pagină: pozițiile deschise, câte un rând fiecare.",
      ],
      purpose:
        "Aici se vede cât datorează azi fiecare client și cât din aceasta este restant. Mai jos sunt toate actele neachitate și creanțele din afara actelor, cu amânările termenelor. Sumele sunt în lei.",
      access: [
        "Toată fereastra o văd contabilitatea, conducerea și Administratorul Global.",
        "Șeful Deservire vede doar totalurile pe clienți, fără pozițiile deschise și fără paginile clienților.",
        "Creanțele le adaugă și le anulează contabilitatea. Amânări pot cere contabilitatea și conducerea; le aprobă sau le respinge contabilitatea.",
        "„Amintește clienților restanți” îl au contabilitatea și conducerea, „Descarcă XLSX” cei cu dreptul de export.",
      ],
      screen: [
        {
          label: "Amintește clienților restanți",
          text: "Trimite un memento prin SMS sau e-mail, după un șablon, fiecărui client cu datorie restantă. Butonul este inactiv dacă nu există restanțe.",
        },
        { label: "Descarcă XLSX", text: "Tabelul creanțelor pe clienți, în Excel." },
        {
          label: "Total de plată / Total restant",
          text: "Cât datorează toți clienții împreună și cât din aceasta este deja restant.",
        },
        {
          label: "Lista clienților",
          text: "Câte un rând pe client: stare, de plată, restant, cel mai vechi termen depășit, acte neachitate și avans. Căutare client și filtrul „Stare”. Apăsați rândul pentru actele și plățile clientului și pentru „Trimite memento” doar lui.",
        },
        {
          label: "Adaugă creanță",
          text: "Bani datorați de client în afara actelor, de exemplu chiria unui oficiu sau o tranșă convenită: client, tip, descriere, sumă, data emiterii și scadența.",
        },
        {
          label: "Poziții Deschise",
          text: "Fiecare act și creanță neachitată pe un rând: client, tip, departament, când a fost emis, scadența (cu „Restant” sau „Amânat, era …”) și cât a rămas de plată. Filtrele „Tip”, „Departament” și „Emis”. Butoanele „Amână” și „Anulează” pe rând.",
        },
      ],
      howTo: [
        {
          title: "Cum vedeți cine a întârziat plata",
          steps: [
            "Deschideți „Facturare” > „Creanțe”.",
            "La filtrul „Stare” alegeți „Restant”.",
            "Apăsați clientul: se deschid actele lui cu scadențe și sume achitate și plățile primite.",
            "Apăsați „Trimite memento”, alegeți șablonul și modul de trimitere.",
          ],
          note: "Mesajele merg la contactele clientului pentru documente, altfel la e-mailul și telefonul clientului. Fiecare mesaj rămâne la client.",
        },
        {
          title: "Cum înregistrați o datorie din afara unui act",
          steps: [
            "Sub lista clienților apăsați „Adaugă creanță”.",
            "Alegeți clientul și tipul, descrieți datoria, puneți suma, data emiterii și scadența.",
            "Salvați: rândul apare în „Poziții Deschise”, iar suma în datoria clientului.",
          ],
          note: "O creanță greșită se anulează cu „Anulează” și un motiv, cât timp nu are plăți aplicate.",
        },
        {
          title: "Cum amânați termenul de plată",
          steps: [
            "În „Poziții Deschise” găsiți actul sau creanța și apăsați „Amână”.",
            "Puneți termenul nou (mai târziu decât cel actual), motivul și, dacă vreți, scrisoarea clientului.",
            "Cererea apare la „Amânări”. Contabilul apasă „Aprobă” (cu o notă, dacă vrea) sau „Respinge” cu un motiv.",
          ],
          note: "Termenul se mută doar după aprobare. Pentru o poziție poate aștepta o singură cerere odată.",
        },
      ],
      statuses: [
        { label: "Restant", text: "Clientul are o datorie cu termenul depășit." },
        { label: "De Plată", text: "Clientul datorează, dar termenul nu a venit încă." },
        {
          label: "Avans",
          text: "Clientul a plătit mai mult decât datorează: restul așteaptă actele următoare.",
        },
        { label: "Solicitată", text: "Amânarea așteaptă decizia." },
        { label: "Aprobată", text: "Termenul s-a mutat la data nouă." },
        { label: "Respinsă", text: "Termenul a rămas același." },
      ],
      mistakes: [
        {
          problem: "Clientul nu e în listă, deși actul a fost emis.",
          fix: "Aici sunt doar actele aprobate. Verificați în „Luni De Facturare” dacă actul este aprobat.",
        },
        {
          problem: "Creanța nu are butonul „Anulează”.",
          fix: "Are deja o plată aplicată. Retrageți întâi plata de pe pagina plății.",
        },
      ],
    },
    en: {
      title: "Receivables",
      captions: [
        "Receivables per client: the buttons at the top, the totals and the clients list.",
        "Lower on the same page: the open items, one row each.",
      ],
      purpose:
        "Here you see what each client owes today and how much of it is overdue. Below are all unpaid statements and receivables outside statements, with their due date deferrals. Amounts are in lei.",
      access: [
        "Accounting, Management and the Global Admin see the whole window.",
        "The Head Of Servicing sees only the per-client totals, without the open items and without the client pages.",
        "Accounting adds and voids receivables. Accounting and Management may request a deferral; Accounting approves or rejects it.",
        "“Remind overdue clients” is for Accounting and Management, “Download XLSX” for those with the export right.",
      ],
      screen: [
        {
          label: "Remind overdue clients",
          text: "Sends a reminder by SMS or email, from a template, to each client with an overdue debt. The button is greyed out when nothing is overdue.",
        },
        { label: "Download XLSX", text: "The receivables per client as an Excel file." },
        {
          label: "Total outstanding / Total overdue",
          text: "What all clients owe together, and how much of it is already overdue.",
        },
        {
          label: "Clients list",
          text: "One row per client: status, outstanding, overdue, oldest overdue since, unpaid statements and credit. Client search and the “Status” filter. Click a row to see the client's statements and payments and to “Send reminder” to that client only.",
        },
        {
          label: "Add receivable",
          text: "Money a client owes that no statement bills, such as an office rent or an agreed instalment: client, type, description, amount, issue date and due date.",
        },
        {
          label: "Open Items",
          text: "Every unpaid statement and receivable on its own row: client, type, department, issued, due (with “Overdue” or “Deferred, was …”) and what is left to pay. The “Type”, “Department” and “Issued” filters. “Defer” and “Void” buttons in the row.",
        },
      ],
      howTo: [
        {
          title: "How to find who is late paying",
          steps: [
            "Open Billing > Receivables.",
            "In the “Status” filter choose “Overdue”.",
            "Click the client: their statements with due dates and paid amounts, and the payments received, open.",
            "Click “Send reminder”, pick the template and how to send it.",
          ],
          note: "Messages go to the client's contacts marked to receive documents, or else to the client's own email and phone. Each message is logged on the client.",
        },
        {
          title: "How to record a debt outside a statement",
          steps: [
            "Under the clients list click “Add receivable”.",
            "Pick the client and the type, describe the debt, give the amount, issue date and due date.",
            "Save: the row appears in “Open Items” and the amount in the client's debt.",
          ],
          note: "A receivable added by mistake is voided with “Void” and a reason, as long as no payment is applied to it.",
        },
        {
          title: "How to defer a due date",
          steps: [
            "In “Open Items” find the statement or receivable and click “Defer”.",
            "Give the new due date (later than the current one), the reason and, if you have it, the client's letter.",
            "The request appears under “Deferrals”. The accountant clicks “Approve” (optionally with a note) or “Reject” with a reason.",
          ],
          note: "The due date moves only once approved. Only one request per item can wait at a time.",
        },
      ],
      statuses: [
        { label: "Overdue", text: "The client has a debt past its due date." },
        { label: "Open", text: "The client owes money, but it is not due yet." },
        {
          label: "Credit",
          text: "The client paid more than it owes: the rest waits for the next statements.",
        },
        { label: "Requested", text: "The deferral waits for a decision." },
        { label: "Approved", text: "The due date moved to the new date." },
        { label: "Rejected", text: "The due date stays as it was." },
      ],
      mistakes: [
        {
          problem: "A client is missing although a statement was made.",
          fix: "Only approved statements count here. Check in Billing Months that the statement is approved.",
        },
        {
          problem: "A receivable has no “Void” button.",
          fix: "A payment is already applied to it. Take the payment off on the payment's page first.",
        },
      ],
    },
  },
};
