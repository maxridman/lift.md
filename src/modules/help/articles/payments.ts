import type { HelpArticle } from "../engine/article";

/** Billing > Payments: money received and the statements it pays (ADR-100). */
export const payments: HelpArticle = {
  id: "payments",
  section: "finance",
  routes: ["/billing/payments", "/billing/payments/[id]"],
  permissions: ["billing.read"],
  related: ["receivables", "bank", "billing-periods"],
  screenshots: ["list", "record"],
  guides: [
    {
      id: "record-payment",
      howTo: 0,
      permissions: ["billing.payment.write"],
      steps: [
        { textStep: 0, page: "/billing/payments", target: "payments.record" },
        { textStep: 1, page: "/billing/payments", target: "record-payment.clientId" },
        { textStep: 1, page: "/billing/payments", target: "record-payment.receivedOn" },
        { textStep: 1, page: "/billing/payments", target: "record-payment.amountBani" },
        { textStep: 2, page: "/billing/payments", target: "record-payment.allocate" },
        { textStep: 2, page: "/billing/payments", target: "record-payment.submit" },
      ],
    },
    {
      id: "apply-payment",
      howTo: 1,
      permissions: ["billing.payment.write"],
      steps: [
        { textStep: 0, page: "/billing/payments", target: "table.billing-payments" },
        { textStep: 1, page: "/billing/payments/[id]", target: "payments.allocate" },
        { textStep: 1, page: "/billing/payments/[id]", target: "payments.allocate-yes" },
      ],
    },
    {
      id: "reverse-payment",
      howTo: 2,
      permissions: ["billing.payment.write"],
      steps: [
        { textStep: 0, page: "/billing/payments", target: "table.billing-payments" },
        { textStep: 0, page: "/billing/payments/[id]", target: "payments.reverse" },
        { textStep: 0, page: "/billing/payments/[id]", target: "payments.reverse-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Платежи",
      captions: [
        "Список платежей, новые сверху, и кнопка «Записать платёж».",
        "Форма «Записать платёж»: клиент, сумма, за что и как распределить.",
      ],
      purpose:
        "Здесь записываются деньги, полученные от клиентов, и видно, какие акты и задолженности они оплатили. Платежи, сопоставленные в окне «Банк», тоже появляются здесь. Суммы показаны в леях.",
      access: [
        "Окно видят бухгалтерия, руководство и главный администратор.",
        "Записывать, распределять, снимать и аннулировать платежи может бухгалтерия (и главный администратор). Остальные только смотрят.",
      ],
      screen: [
        {
          label: "Записать платёж",
          text: "Открывает форму нового платежа, например из банковской выписки.",
        },
        {
          label: "Список платежей",
          text: "Дата поступления, клиент, сумма, нераспределённый остаток, способ оплаты, основание и статус. Нажмите на строку, чтобы открыть платёж: его оплаченные акты и кнопки «Распределить на старые акты», «Отменить» и «Аннулировать платёж».",
        },
        {
          label: "Клиент",
          text: "Кто заплатил. В списке только клиенты, у которых есть утверждённый акт или задолженность.",
        },
        {
          label: "Сумма",
          text: "Сколько пришло, в леях. Рядом дата поступления, способ оплаты (банковский перевод, наличные, взаимозачёт, другое) и основание: номер платёжного поручения или назначение платежа.",
        },
        {
          label: "За что",
          text: "Тип задолженности. Если выбран тип, платёж погашает только открытые позиции этого типа; «Любая открытая позиция» погашает любые.",
        },
        {
          label: "Распределение",
          text: "«Самые старые неоплаченные акты» сразу оплачивает позиции клиента, начиная с самого раннего срока. «Позже» оставляет всю сумму нераспределённой. Что не распределилось, остаётся авансом клиента.",
        },
      ],
      howTo: [
        {
          title: "Как записать платёж из выписки",
          steps: [
            "Нажмите «Записать платёж».",
            "Выберите клиента, укажите дату поступления, сумму, способ оплаты и основание.",
            "Оставьте «Самые старые неоплаченные акты» в «Распределение» и сохраните.",
            "Откройте платёж: в «Оплаченные акты» видно, что он оплатил, а в «Не распределено» остаток.",
          ],
          note: "Двойное нажатие не запишет платёж дважды.",
        },
        {
          title: "Как распределить остаток платежа",
          steps: [
            "Откройте платёж с нераспределённой суммой.",
            "Нажмите «Распределить на старые акты» и подтвердите: остаток оплатит неоплаченные акты клиента, начиная с самого раннего срока.",
          ],
          note: "Кнопка видна, только если у клиента есть неоплаченные позиции.",
        },
        {
          title: "Как исправить ошибочный платёж",
          steps: [
            "Не тот акт: в строке оплаченного акта нажмите «Отменить». Сумма вернётся в платёж как нераспределённая.",
            "Платёж записан по ошибке: нажмите «Аннулировать платёж» и укажите причину. Его оплаты снимаются, а платёж остаётся в истории как аннулированный.",
          ],
          note: "Платёж из банковской выписки аннулируют в окне «Банк», отменив сопоставление строки.",
        },
      ],
      statuses: [
        { label: "Записан", text: "Платёж действует." },
        { label: "Аннулирован", text: "Платёж отменён с причиной; его оплаты сняты." },
        { label: "Применено", text: "Часть платежа оплачивает этот акт или задолженность." },
        { label: "Отменено", text: "Оплата снята, сумма вернулась в платёж." },
      ],
      mistakes: [
        {
          problem: "Клиента нет в поле «Клиент».",
          fix: "У клиента ещё нет утверждённого акта или задолженности. Утвердите акт или добавьте задолженность в окне «Задолженность».",
        },
        {
          problem: "Нет кнопки «Аннулировать платёж».",
          fix: "Платёж пришёл из банковской выписки. Отмените сопоставление в окне «Банк».",
        },
      ],
    },
    ro: {
      title: "Plăți",
      captions: [
        "Lista plăților, cele noi sus, și butonul „Înregistrează plata”.",
        "Formularul „Înregistrează plata”: clientul, suma, pentru ce și cum se aplică.",
      ],
      purpose:
        "Aici se înregistrează banii primiți de la clienți și se vede ce acte și creanțe au achitat. Plățile potrivite în fereastra Bancă apar și ele aici. Sumele sunt în lei.",
      access: [
        "Fereastra o văd contabilitatea, conducerea și Administratorul Global.",
        "Plățile le înregistrează, aplică, retrag și anulează contabilitatea (și Administratorul Global). Ceilalți doar văd.",
      ],
      screen: [
        {
          label: "Înregistrează plata",
          text: "Deschide formularul unei plăți noi, de exemplu din extrasul bancar.",
        },
        {
          label: "Lista plăților",
          text: "Data primirii, client, sumă, rest nealocat, mod de plată, referință și stare. Apăsați rândul pentru a deschide plata: actele achitate și butoanele „Aplică pe actele vechi”, „Retrage” și „Anulează plata”.",
        },
        {
          label: "Client",
          text: "Cine a plătit. În listă sunt doar clienții care au un act aprobat sau o creanță.",
        },
        {
          label: "Suma",
          text: "Cât a venit, în lei. Alături: data primirii, modul de plată (transfer bancar, numerar, compensare, altul) și referința: numărul ordinului de plată sau destinația plății.",
        },
        {
          label: "Pentru",
          text: "Tipul creanței. Cu un tip ales, plata achită doar pozițiile deschise de acel tip; „Orice poziție deschisă” le achită pe oricare.",
        },
        {
          label: "Aplicare",
          text: "„Cele mai vechi acte neachitate” achită imediat pozițiile clientului, începând cu cel mai vechi termen. „Mai târziu” lasă toată suma nealocată. Ce nu se aplică rămâne avansul clientului.",
        },
      ],
      howTo: [
        {
          title: "Cum înregistrați o plată din extras",
          steps: [
            "Apăsați „Înregistrează plata”.",
            "Alegeți clientul, puneți data primirii, suma, modul de plată și referința.",
            "Lăsați „Cele mai vechi acte neachitate” la „Aplicare” și salvați.",
            "Deschideți plata: la „Acte achitate” vedeți ce a achitat, la „Nealocat” restul.",
          ],
          note: "Un dublu clic nu înregistrează plata de două ori.",
        },
        {
          title: "Cum aplicați restul unei plăți",
          steps: [
            "Deschideți plata cu sumă nealocată.",
            "Apăsați „Aplică pe actele vechi” și confirmați: restul achită actele neachitate ale clientului, începând cu cel mai vechi termen.",
          ],
          note: "Butonul apare doar dacă clientul are poziții neachitate.",
        },
        {
          title: "Cum corectați o plată greșită",
          steps: [
            "Actul greșit: pe rândul actului achitat apăsați „Retrage”. Suma revine plății ca nealocată.",
            "Plata e înregistrată din greșeală: apăsați „Anulează plata” și scrieți motivul. Aplicările ei se retrag, iar plata rămâne în istoric ca anulată.",
          ],
          note: "O plată din extrasul bancar se anulează în fereastra Bancă, anulând potrivirea rândului.",
        },
      ],
      statuses: [
        { label: "Înregistrată", text: "Plata este valabilă." },
        { label: "Anulată", text: "Plata a fost anulată cu un motiv; aplicările ei sunt retrase." },
        { label: "Aplicată", text: "O parte din plată achită acest act sau această creanță." },
        { label: "Retrasă", text: "Aplicarea a fost retrasă, suma a revenit plății." },
      ],
      mistakes: [
        {
          problem: "Clientul nu apare la „Client”.",
          fix: "Clientul nu are încă un act aprobat sau o creanță. Aprobați actul sau adăugați creanța în fereastra Creanțe.",
        },
        {
          problem: "Nu există butonul „Anulează plata”.",
          fix: "Plata vine din extrasul bancar. Anulați potrivirea în fereastra Bancă.",
        },
      ],
    },
    en: {
      title: "Payments",
      captions: [
        "The payments list, newest first, and the “Record payment” button.",
        "The “Record payment” form: the client, the amount, what it is against and how to apply it.",
      ],
      purpose:
        "Here money received from clients is recorded, and you see which statements and receivables it paid. Payments matched in the Bank window appear here too. Amounts are in lei.",
      access: [
        "Accounting, Management and the Global Admin see this window.",
        "Accounting (and the Global Admin) records, applies, reverses and voids payments. Everyone else only views.",
      ],
      screen: [
        {
          label: "Record payment",
          text: "Opens the form for a new payment, for example from the bank statement.",
        },
        {
          label: "Payments list",
          text: "Received on, client, amount, unallocated, method, reference and status. Click a row to open the payment: the statements it paid and the buttons “Apply to oldest”, “Reverse” and “Void payment”.",
        },
        {
          label: "Client",
          text: "Who paid. Only clients with an approved statement or a receivable are listed.",
        },
        {
          label: "Amount",
          text: "How much came in, in lei. Next to it: the date received, the method (bank transfer, cash, offset, other) and the reference: the payment order number or payment purpose.",
        },
        {
          label: "Against",
          text: "The receivable type. With a type, the payment pays only open items of that type; “Any open item” pays any of them.",
        },
        {
          label: "Apply to",
          text: "“Oldest unpaid statements” pays the client's items at once, earliest due date first. “Later” leaves the whole amount unallocated. Whatever is not applied stays as the client's credit.",
        },
      ],
      howTo: [
        {
          title: "How to record a payment from the bank statement",
          steps: [
            "Click “Record payment”.",
            "Pick the client, give the date received, the amount, the method and the reference.",
            "Leave “Oldest unpaid statements” in “Apply to” and save.",
            "Open the payment: “Statements paid” shows what it paid, “Unallocated” what is left.",
          ],
          note: "A double click does not record the payment twice.",
        },
        {
          title: "How to apply the rest of a payment",
          steps: [
            "Open a payment with an unallocated amount.",
            "Click “Apply to oldest” and confirm: the rest pays the client's unpaid statements, earliest due date first.",
          ],
          note: "The button shows only when the client has unpaid items.",
        },
        {
          title: "How to fix a wrong payment",
          steps: [
            "Wrong statement: in the paid statement's row click “Reverse”. The amount returns to the payment as unallocated.",
            "Payment recorded by mistake: click “Void payment” and give the reason. Its allocations are taken off, and the payment stays in the history as voided.",
          ],
          note: "A payment from a bank statement line is voided in the Bank window, by reversing the line's match.",
        },
      ],
      statuses: [
        { label: "Recorded", text: "The payment stands." },
        {
          label: "Voided",
          text: "The payment was voided with a reason; its allocations are taken off.",
        },
        { label: "Applied", text: "Part of the payment pays this statement or receivable." },
        {
          label: "Reversed",
          text: "The allocation was taken off; the amount returned to the payment.",
        },
      ],
      mistakes: [
        {
          problem: "The client is not in the “Client” field.",
          fix: "The client has no approved statement or receivable yet. Approve the statement, or add a receivable in the Receivables window.",
        },
        {
          problem: "There is no “Void payment” button.",
          fix: "The payment came from a bank statement. Reverse the match in the Bank window.",
        },
      ],
    },
  },
};
