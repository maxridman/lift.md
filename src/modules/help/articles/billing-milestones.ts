import type { HelpArticle } from "../engine/article";

/** Finance > Payment Milestones of installation contracts, issued by accounting (ADR-059, ADR-061). */
export const billingMilestones: HelpArticle = {
  id: "billing-milestones",
  section: "finance",
  routes: ["/billing/milestones"],
  permissions: ["sales.contract.read"],
  related: ["sales-contracts", "billing-periods", "receivables", "payments", "billing-settings"],
  screenshots: ["list", "issue"],
  guides: [
    {
      id: "issue-milestone",
      howTo: 0,
      permissions: ["billing.statement.approve", "billing.statement.generate"],
      steps: [
        { textStep: 0, page: "/billing/milestones", target: "milestones.tab.due" },
        {
          textStep: 1,
          page: "/billing/milestones",
          target: "table.sales-milestones-due",
          look: true,
        },
        { textStep: 2, page: "/billing/milestones", target: "milestones.issue" },
        { textStep: 2, page: "/billing/milestones", target: "milestones.issue-yes" },
      ],
    },
    {
      id: "milestone-paid",
      howTo: 1,
      permissions: ["billing.read"],
      steps: [
        { textStep: 0, page: "/billing/milestones", target: "milestones.tab.invoiced" },
        {
          textStep: 1,
          page: "/billing/milestones",
          target: "table.sales-milestones-invoiced",
          look: true,
        },
      ],
    },
  ],
  text: {
    ru: {
      title: "Этапы Оплаты",
      captions: [
        "Этапы Оплаты, вкладка «К оплате»: этап, клиент, договор, срок, сумма, статус и кнопка «Выставить Акт».",
        "Подтверждение перед выставлением акта и счёта по этапу.",
      ],
      purpose:
        "Здесь видно, что клиенты должны по договорам монтажа: при подписании, после этапа проекта или к дате. Когда этап наступает, бухгалтерия одной кнопкой выставляет по нему акт выполненных работ и счёт e-Factura.",
      access: [
        "Видят все, у кого есть доступ к договорам продажи: Бухгалтерия, Руководство, Продажи, Юрист, Администратор и Главный Администратор.",
        "Выставлять акт по этапу могут Бухгалтерия и Главный Администратор.",
        "Ссылку на выставленный акт видят только те, у кого есть доступ к разделу «Биллинг».",
      ],
      screen: [
        {
          label: "К оплате / Предстоящие / Выставлены / Все",
          text: "Вкладки. «К оплате» — наступившие этапы без акта, «Предстоящие» — ещё не наступившие, «Выставлены» — этапы с актом, «Все» — всё вместе. По умолчанию открывается «К оплате».",
        },
        {
          label: "Строка этапа",
          text: "Название этапа и клиент. Каждый договор монтажа делится на такие этапы оплаты.",
        },
        {
          label: "Договор",
          text: "Номер договора в реестре и номер предложения. Нажмите, чтобы открыть договор продажи.",
        },
        {
          label: "Срок",
          text: "Когда этап наступает: при подписании, после этапа проекта или к дате. Рядом, в «К оплате с», — с какого дня он наступил.",
        },
        {
          label: "Статус",
          text: "«К оплате» или «Предстоит», пока акта нет. После выставления — оплата по акту: Не Оплачен, Оплачен Частично или Оплачен.",
        },
        {
          label: "Выставить Акт",
          text: "В колонке «Акт» у наступившего этапа зарегистрированного договора. Если договор ещё не зарегистрирован, там написано «Ждёт регистрации договора юристами». После выставления здесь номер акта.",
        },
        {
          label: "Окно подтверждения",
          text: "Показывает сумму. После «Выставить» сегодня создаются утверждённый акт и счёт e-Factura с номером, изменить их уже нельзя. НДС выделяется из суммы по типу здания.",
        },
      ],
      howTo: [
        {
          title: "Как выставить акт по наступившему этапу",
          steps: [
            "Откройте «Этапы Оплаты», вкладка «К оплате».",
            "Найдите этап и проверьте клиента, договор и сумму.",
            "Нажмите «Выставить Акт» и в окне подтверждения — «Выставить».",
            "Номер акта появится в колонке «Акт», а этап перейдёт во вкладку «Выставлены».",
          ],
          note: "Двойной клик не создаст два акта: по одному этапу акт выставляется только один раз.",
        },
        {
          title: "Как проверить, оплачен ли этап",
          steps: [
            "Откройте вкладку «Выставлены».",
            "Смотрите «Статус»: Не Оплачен, Оплачен Частично или Оплачен. Нажмите номер акта, чтобы открыть его.",
          ],
        },
      ],
      statuses: [
        {
          label: "Предстоит",
          text: "Этап ещё не наступил: договор не подписан, этап проекта не завершён или дата не пришла.",
        },
        { label: "К оплате", text: "Этап наступил, акт можно выставить." },
        { label: "Не Оплачен", text: "Акт выставлен, денег пока нет." },
        { label: "Оплачен Частично", text: "Клиент заплатил часть суммы акта." },
        { label: "Оплачен", text: "Акт оплачен полностью." },
      ],
      mistakes: [
        {
          problem: "Вместо кнопки написано «Ждёт регистрации договора юристами».",
          fix: "Акт можно выставить только по договору, который юристы зарегистрировали в реестре. Попросите их зарегистрировать договор.",
        },
        {
          problem: "Акт не выставляется: ошибка о данных компании или НДС.",
          fix: "Нужны заполненные «Данные Компании» и правило НДС для монтажных работ по типу здания. Если с момента предложения ставка НДС изменилась, этап выставить нельзя: обратитесь к руководству.",
        },
        {
          problem: "Акт не выставляется в закрытом месяце.",
          fix: "Закрытый месяц биллинга менять нельзя. Месяц может переоткрыть руководство.",
        },
      ],
    },
    ro: {
      title: "Etape de Plată",
      captions: [
        "Etape de Plată, fila Scadente: etapa, clientul, contractul, scadența, suma, starea și butonul Emite Actul.",
        "Confirmarea înainte de emiterea actului și a facturii pentru etapă.",
      ],
      purpose:
        "Aici vedeți ce datorează clienții pe contractele de instalare: la semnare, după o etapă a proiectului sau la o dată. Când o etapă devine scadentă, contabilitatea emite pentru ea, cu un singur buton, actul de recepție și factura e-Factura.",
      access: [
        "O văd toți cei care au acces la contractele de vânzare: Contabilitate, Conducere, Vânzări, Juridic, Administrator și Administrator Global.",
        "Actul pentru o etapă îl pot emite Contabilitatea și Administratorul Global.",
        "Legătura spre actul emis o văd doar cei care au acces la secțiunea Facturare.",
      ],
      screen: [
        {
          label: "Scadente / Urmează / Facturate / Toate",
          text: "Filele. Scadente sunt etapele ajunse la termen fără act, Urmează cele care nu au ajuns încă, Facturate cele cu act, Toate pe toate. Implicit se deschide Scadente.",
        },
        {
          label: "Rândul etapei",
          text: "Denumirea etapei și clientul. Fiecare contract de instalare se împarte în astfel de etape de plată.",
        },
        {
          label: "Contract",
          text: "Numărul contractului din registru și numărul ofertei. Apăsați pentru a deschide contractul de vânzare.",
        },
        {
          label: "Scadență",
          text: "Când devine scadentă etapa: la semnare, după o etapă a proiectului sau la o dată. Alături, la „Scadent din”, din ce zi a devenit scadentă.",
        },
        {
          label: "Stare",
          text: "Scadentă sau Urmează, cât timp nu există act. După emitere, plata actului: Neachitat, Achitat Parțial sau Achitat.",
        },
        {
          label: "Emite Actul",
          text: "În coloana Act, la o etapă scadentă a unui contract înregistrat. Dacă contractul nu e încă înregistrat, acolo scrie „Așteaptă înregistrarea contractului de către Juridic”. După emitere aici apare numărul actului.",
        },
        {
          label: "Fereastra de confirmare",
          text: "Arată suma. După „Emite” se creează azi un act aprobat și o factură e-Factura cu număr, care nu se mai pot modifica. TVA se extrage din sumă după tipul clădirii.",
        },
      ],
      howTo: [
        {
          title: "Cum emiteți actul pentru o etapă scadentă",
          steps: [
            "Deschideți „Etape de Plată”, fila Scadente.",
            "Găsiți etapa și verificați clientul, contractul și suma.",
            "Apăsați „Emite Actul”, iar în fereastra de confirmare „Emite”.",
            "Numărul actului apare în coloana Act, iar etapa trece în fila Facturate.",
          ],
          note: "Un dublu clic nu creează două acte: pentru o etapă actul se emite o singură dată.",
        },
        {
          title: "Cum verificați dacă o etapă e achitată",
          steps: [
            "Deschideți fila Facturate.",
            "Uitați-vă la Stare: Neachitat, Achitat Parțial sau Achitat. Apăsați numărul actului ca să-l deschideți.",
          ],
        },
      ],
      statuses: [
        {
          label: "Urmează",
          text: "Etapa nu a ajuns la termen: contractul nu e semnat, etapa proiectului nu e gata sau data nu a venit.",
        },
        { label: "Scadentă", text: "Etapa a ajuns la termen, actul se poate emite." },
        { label: "Neachitat", text: "Actul este emis, banii încă nu au venit." },
        { label: "Achitat Parțial", text: "Clientul a plătit o parte din suma actului." },
        { label: "Achitat", text: "Actul este achitat integral." },
      ],
      mistakes: [
        {
          problem: "În loc de buton scrie „Așteaptă înregistrarea contractului de către Juridic”.",
          fix: "Actul se emite doar pentru un contract pe care juriștii l-au înregistrat în registru. Rugați-i să înregistreze contractul.",
        },
        {
          problem: "Actul nu se emite: eroare despre datele companiei sau TVA.",
          fix: "Trebuie completate „Datele Companiei” și o regulă TVA pentru lucrări de montaj pe tipul clădirii. Dacă cota TVA s-a schimbat de la ofertă, etapa nu se poate emite: adresați-vă conducerii.",
        },
        {
          problem: "Actul nu se emite într-o lună închisă.",
          fix: "O lună de facturare închisă nu se modifică. Conducerea poate redeschide luna.",
        },
      ],
    },
    en: {
      title: "Payment Milestones",
      captions: [
        "Payment Milestones, the Due tab: milestone, client, contract, due rule, amount, status and the Issue Statement button.",
        "The confirmation before a milestone's statement and invoice are issued.",
      ],
      purpose:
        "This window shows what clients owe on installation contracts: on signing, after a project stage or on a date. When a milestone falls due, accounting issues its statement of works and e-Factura invoice with one button.",
      access: [
        "Everyone with access to sales contracts sees it: Accounting, Management, Sales, Legal, the Administrator and the Global Admin.",
        "Accounting and the Global Admin may issue a milestone's statement.",
        "Only people with access to the Billing section see the link to an issued statement.",
      ],
      screen: [
        {
          label: "Due / Upcoming / Invoiced / All",
          text: "Tabs. Due holds milestones that fell due and have no statement, Upcoming those not due yet, Invoiced those with a statement, All everything. Due opens by default.",
        },
        {
          label: "Milestone row",
          text: "The milestone's name and the client. Every installation contract is split into such payment milestones.",
        },
        {
          label: "Contract",
          text: "The register contract number and the offer number. Press it to open the sales contract.",
        },
        {
          label: "Due",
          text: "When the milestone falls due: on signing, after a project stage or on a date. Next to it, Due Since shows the day it fell due.",
        },
        {
          label: "Status",
          text: "Due or Upcoming while there is no statement. Once issued, the statement's payment: Unpaid, Partly Paid or Paid.",
        },
        {
          label: "Issue Statement",
          text: "In the Statement column, on a due milestone of a registered contract. If the contract isn't registered yet, it reads “Waits for Legal to register the contract”. Once issued, the statement number shows here.",
        },
        {
          label: "Confirmation window",
          text: "Shows the amount. After “Issue”, an approved statement of works and an e-Factura invoice are made today, numbered and frozen. VAT is split out of the amount by the building type.",
        },
      ],
      howTo: [
        {
          title: "How to issue the statement for a due milestone",
          steps: [
            "Open Payment Milestones, Due tab.",
            "Find the milestone and check the client, contract and amount.",
            "Press “Issue Statement”, then “Issue” in the confirmation.",
            "The statement number appears in the Statement column and the milestone moves to the Invoiced tab.",
          ],
          note: "A double click doesn't make two statements: each milestone is issued only once.",
        },
        {
          title: "How to check whether a milestone is paid",
          steps: [
            "Open the Invoiced tab.",
            "Look at Status: Unpaid, Partly Paid or Paid. Press the statement number to open it.",
          ],
        },
      ],
      statuses: [
        {
          label: "Upcoming",
          text: "Not due yet: the contract isn't signed, the project stage isn't done or the date hasn't come.",
        },
        { label: "Due", text: "The milestone fell due; its statement can be issued." },
        { label: "Unpaid", text: "The statement is issued; no money yet." },
        { label: "Partly Paid", text: "The client paid part of the statement." },
        { label: "Paid", text: "The statement is paid in full." },
      ],
      mistakes: [
        {
          problem: "Instead of the button it says “Waits for Legal to register the contract”.",
          fix: "A statement can be issued only for a contract Legal has registered in the register. Ask them to register it.",
        },
        {
          problem: "The statement won't issue: an error about company details or VAT.",
          fix: "Company Details must be filled in and an installation-work VAT rule must exist for the building type. If the VAT rate changed since the offer, the milestone can't be issued: ask management.",
        },
        {
          problem: "The statement won't issue in a closed month.",
          fix: "A closed billing month can't change. Management can reopen the month.",
        },
      ],
    },
  },
};
