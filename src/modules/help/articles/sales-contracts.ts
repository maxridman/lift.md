import type { HelpArticle } from "../engine/article";

/** Sales > Sales Contracts: contracts from approved offers, their registration and milestones (ADR-059, ADR-082). */
export const salesContracts: HelpArticle = {
  id: "sales-contracts",
  section: "sales",
  routes: ["/sales/contracts", "/sales/contracts/[id]"],
  permissions: ["sales.contract.read"],
  related: ["opportunity", "billing-milestones", "projects", "contracts"],
  screenshots: ["list", "contract"],
  guides: [
    {
      id: "register-contract",
      howTo: 0,
      permissions: ["sales.contract.register", "register.contract.write"],
      steps: [
        {
          textStep: 0,
          page: "/sales/contracts",
          target: "sales-contracts.tab.awaiting_registration",
        },
        { textStep: 1, page: "/sales/contracts", target: "sales-contracts.register" },
        { textStep: 2, page: "/sales/contracts", target: "register-contract.kind" },
        { textStep: 2, page: "/sales/contracts", target: "register-contract.number" },
        { textStep: 2, page: "/sales/contracts", target: "register-contract.signedOn" },
        { textStep: 3, page: "/sales/contracts", target: "register-contract.submit" },
      ],
    },
    {
      id: "edit-milestones",
      howTo: 1,
      permissions: ["sales.milestone.write"],
      steps: [
        { textStep: 0, page: "/sales/contracts", target: "sales-contracts.milestones" },
        { textStep: 1, page: "/sales/contracts", target: "edit-milestones.milestones" },
        { textStep: 2, page: "/sales/contracts", target: "edit-milestones.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Договоры Продаж",
      captions: [
        "Вкладка «Зарегистрированы»: договоры продаж, кнопка «Новый Договор Продажи» и «Изменить этапы» в строке.",
        "Страница договора: заголовок, подробности и этапы оплаты.",
      ],
      purpose:
        "Каждое утверждённое предложение становится договором продажи. Здесь Юрист регистрирует его как договор монтажа или поставки, а руководство при необходимости меняет этапы оплаты. Договор, согласованный без предложения, можно ввести вручную.",
      access: [
        "Видят Продажи, Руководство, Бухгалтерия, Администратор, Юрист и Главный Администратор.",
        "Регистрировать договоры и создавать их вручную может Юрист.",
        "Менять этапы оплаты, срок которых ещё не наступил, может Руководство.",
        "Без доступа к продажам вместо названия сделки виден номер предложения.",
      ],
      screen: [
        {
          label: "Новый Договор Продажи",
          text: "Договор по сделке вне предложения: клиент и здание, предмет, тип, номер, дата подписания, срок оплаты, итог и этапы оплаты. Такой договор регистрируется сразу.",
        },
        {
          label: "К регистрации / Зарегистрированы / Отменены",
          text: "Вкладки по статусу договора. Открывается «К регистрации».",
        },
        {
          label: "Строка договора",
          text: "Предложение, предмет, клиент, итог, номер договора в реестре, проект, дата одобрения и статус. Нажмите номер предложения, чтобы открыть договор.",
        },
        {
          label: "Зарегистрировать / Изменить этапы",
          text: "«Зарегистрировать» есть на вкладке «К регистрации» у Юриста. «Изменить этапы» есть у договоров, где остались этапы, которые ещё не наступили и не выставлены.",
        },
        {
          label: "Заголовок договора",
          text: "Номер предложения, предмет и статус. Справа кнопка «Изменить этапы», если их ещё можно менять.",
        },
        {
          label: "Подробности",
          text: "Предмет, клиент, источник (утверждённое предложение или введён вручную), предложение, номер договора, итого и проект.",
        },
        {
          label: "Этапы Оплаты",
          text: "Этап, сумма, срок, статус и акт. Когда срок этапа наступает, бухгалтерия выставляет по нему акт и счёт; ссылка ведёт на акт.",
        },
      ],
      howTo: [
        {
          title: "Как зарегистрировать договор (Юрист)",
          steps: [
            "Откройте вкладку «К регистрации».",
            "Нажмите «Зарегистрировать» в строке договора.",
            "Выберите тип (Монтаж или Поставка), укажите номер договора, дату подписания и срок оплаты в днях.",
            "Сохраните. Договор появится в реестре клиента, а этап «при подписании» сразу станет к оплате.",
          ],
          note: "Договоры монтажа и поставки оплачиваются по этапам и не выставляются ежемесячно.",
        },
        {
          title: "Как изменить этапы оплаты (Руководство)",
          steps: [
            "Нажмите «Изменить этапы» в строке или на странице договора.",
            "Поменяйте название, сумму или дату этапов, которые ещё не наступили и не выставлены. Новая дата должна быть позже сегодняшней.",
            "Сумма всех этапов должна по-прежнему равняться итогу договора. Напишите причину и нажмите «Сохранить этапы».",
          ],
        },
        {
          title: "Как отправить клиенту уведомление об оплате",
          steps: [
            "Когда этап становится к оплате, на странице договора появляется вопрос «Срок оплаты: …».",
            "Выберите шаблон и нажмите «Отправить» или «Не сейчас»: тогда вам поставится задача на завтра.",
          ],
        },
      ],
      statuses: [
        {
          label: "Ждёт Регистрации",
          text: "Предложение утверждено, Юрист ещё не зарегистрировал договор.",
        },
        { label: "Зарегистрирован", text: "Договор есть в реестре, этапы оплаты работают." },
        { label: "Отменён", text: "Договор отменён, менять в нём ничего нельзя." },
        { label: "Предстоит / К оплате", text: "Срок этапа ещё не наступил или уже наступил." },
        {
          label: "Не Оплачен / Оплачен Частично / Оплачен",
          text: "Этап выставлен актом, так видна его оплата.",
        },
      ],
      mistakes: [
        {
          problem: "Вкладка «К регистрации» пустая, хотя предложение утверждено.",
          fix: "Договор уже зарегистрирован: посмотрите вкладку «Зарегистрированы».",
        },
        {
          problem: "Этапы не сохраняются.",
          fix: "Сумма этапов должна равняться итогу договора, а новая дата быть позже сегодняшней. Наступившие и выставленные этапы не меняются.",
        },
      ],
    },
    ro: {
      title: "Contracte de Vânzare",
      captions: [
        "Fila Înregistrate: contractele de vânzare, butonul Contract de Vânzare Nou și „Editează etapele” în rând.",
        "Pagina contractului: antetul, detaliile și etapele de plată.",
      ],
      purpose:
        "Fiecare ofertă aprobată devine un contract de vânzare. Aici Juridic îl înregistrează ca contract de instalare sau de livrare, iar conducerea schimbă la nevoie etapele de plată. Un contract convenit fără ofertă se poate introduce manual.",
      access: [
        "O văd Vânzări, Conducere, Contabilitate, Administrator, Juridic și Administrator Global.",
        "Juridic înregistrează contractele și le creează manual.",
        "Conducerea schimbă etapele de plată care nu sunt încă scadente.",
        "Fără acces la vânzări, în locul titlului oportunității se vede numărul ofertei.",
      ],
      screen: [
        {
          label: "Contract de Vânzare Nou",
          text: "Un contract pentru o înțelegere fără ofertă: client și clădire, obiect, tip, număr, data semnării, termenul de plată, totalul și etapele de plată. Se înregistrează imediat.",
        },
        {
          label: "De Înregistrat / Înregistrate / Anulate",
          text: "File după starea contractului. Se deschide „De Înregistrat”.",
        },
        {
          label: "Rândul contractului",
          text: "Oferta, obiectul, clientul, totalul, numărul contractului din registru, proiectul, data aprobării și starea. Apăsați numărul ofertei pentru a deschide contractul.",
        },
        {
          label: "Înregistrează / Editează etapele",
          text: "„Înregistrează” apare pe fila De Înregistrat pentru Juridic. „Editează etapele” apare la contractele cu etape încă nescadente și nefacturate.",
        },
        {
          label: "Antetul contractului",
          text: "Numărul ofertei, obiectul și starea. În dreapta butonul „Editează etapele”, dacă se mai pot schimba.",
        },
        {
          label: "Detaliile",
          text: "Obiectul, clientul, proveniența (o ofertă aprobată sau introdus manual), oferta, numărul contractului, totalul și proiectul.",
        },
        {
          label: "Etape de Plată",
          text: "Etapa, suma, scadența, starea și actul. Când etapa devine scadentă, contabilitatea emite actul și factura; linkul duce la act.",
        },
      ],
      howTo: [
        {
          title: "Cum înregistrați un contract (Juridic)",
          steps: [
            "Deschideți fila „De Înregistrat”.",
            "Apăsați „Înregistrează” în rândul contractului.",
            "Alegeți tipul (Instalare sau Livrare), indicați numărul contractului, data semnării și termenul de plată în zile.",
            "Salvați. Contractul apare în registrul clientului, iar etapa „la semnare” devine imediat scadentă.",
          ],
          note: "Contractele de instalare și livrare se plătesc pe etape și nu se facturează lunar.",
        },
        {
          title: "Cum schimbați etapele de plată (Conducere)",
          steps: [
            "Apăsați „Editează etapele” în rând sau pe pagina contractului.",
            "Schimbați numele, suma sau data etapelor încă nescadente și nefacturate. Data nouă trebuie să fie după ziua de azi.",
            "Suma etapelor trebuie să rămână egală cu totalul contractului. Scrieți motivul și apăsați „Salvează etapele”.",
          ],
        },
        {
          title: "Cum trimiteți clientului o notificare de plată",
          steps: [
            "Când o etapă devine scadentă, pe pagina contractului apare întrebarea „Plată scadentă: …”.",
            "Alegeți șablonul și apăsați „Trimite” sau „Nu acum”: atunci primiți o sarcină pentru mâine.",
          ],
        },
      ],
      statuses: [
        {
          label: "De Înregistrat",
          text: "Oferta e aprobată, Juridic nu a înregistrat încă contractul.",
        },
        { label: "Înregistrat", text: "Contractul e în registru, etapele de plată funcționează." },
        { label: "Anulat", text: "Contractul e anulat, nu se mai schimbă nimic în el." },
        { label: "Urmează / Scadentă", text: "Termenul etapei nu a venit încă sau a venit." },
        {
          label: "Neachitat / Achitat Parțial / Achitat",
          text: "Etapa a fost facturată cu un act; așa se vede plata ei.",
        },
      ],
      mistakes: [
        {
          problem: "Fila „De Înregistrat” e goală, deși oferta e aprobată.",
          fix: "Contractul e deja înregistrat: uitați-vă pe fila „Înregistrate”.",
        },
        {
          problem: "Etapele nu se salvează.",
          fix: "Suma etapelor trebuie să fie totalul contractului, iar data nouă după ziua de azi. Etapele scadente și facturate nu se schimbă.",
        },
      ],
    },
    en: {
      title: "Sales Contracts",
      captions: [
        "The Registered tab: sales contracts, the New Sales Contract button and Edit Milestones in a row.",
        "A contract's page: the header, the details and the payment milestones.",
      ],
      purpose:
        "Every approved offer becomes a sales contract. Here Legal registers it as an installation or supply contract, and management changes its payment milestones when needed. A deal agreed without an offer can be entered by hand.",
      access: [
        "Sales, Management, Accounting, Administrator, Legal and the Global Admin see it.",
        "Legal registers contracts and creates them by hand.",
        "Management changes payment milestones that are not due yet.",
        "Without access to sales, the offer number shows in place of the opportunity's title.",
      ],
      screen: [
        {
          label: "New Sales Contract",
          text: "A contract for a deal outside an offer: client and building, subject, type, number, signing date, payment terms, total and payment milestones. It is registered at once.",
        },
        {
          label: "To Register / Registered / Cancelled",
          text: "Tabs by the contract's status. To Register opens first.",
        },
        {
          label: "Contract row",
          text: "Offer, subject, client, total, register contract number, project, approval date and status. Click the offer number to open the contract.",
        },
        {
          label: "Register / Edit Milestones",
          text: "“Register” shows on the To Register tab for Legal. “Edit Milestones” shows on contracts with milestones not yet due or invoiced.",
        },
        {
          label: "Contract header",
          text: "Offer number, subject and status. On the right, “Edit Milestones” while some can still change.",
        },
        {
          label: "Details",
          text: "Subject, client, made from (an approved offer or entered by hand), offer, contract number, total and project.",
        },
        {
          label: "Payment Milestones",
          text: "Milestone, amount, due, status and statement. When a milestone is due, accounting issues its statement and invoice; the link opens the statement.",
        },
      ],
      howTo: [
        {
          title: "How to register a contract (Legal)",
          steps: [
            "Open the To Register tab.",
            "Click “Register” in the contract's row.",
            "Choose the type (Installation or Supply), and give the contract number, the signing date and the payment terms in days.",
            "Save. The contract appears in the client's register, and the on-signing milestone becomes due at once.",
          ],
          note: "Installation and supply contracts are paid by milestones and never billed monthly.",
        },
        {
          title: "How to change payment milestones (Management)",
          steps: [
            "Click “Edit Milestones” in the row or on the contract's page.",
            "Change the name, amount or date of milestones not yet due or invoiced. A new date must be after today.",
            "The milestones must still add up to the contract total. Give a reason and click “Save Milestones”.",
          ],
        },
        {
          title: "How to send the client a payment notice",
          steps: [
            "When a milestone becomes due, the contract's page asks “Payment due: …”.",
            "Pick a template and click “Send”, or “Not now” to get a task for tomorrow.",
          ],
        },
      ],
      statuses: [
        {
          label: "Awaiting Registration",
          text: "The offer is approved; Legal has not registered the contract yet.",
        },
        { label: "Registered", text: "The contract is in the register and its milestones run." },
        { label: "Cancelled", text: "The contract was cancelled; nothing in it changes any more." },
        { label: "Upcoming / Due", text: "The milestone's time has not come yet, or has come." },
        {
          label: "Unpaid / Partly Paid / Paid",
          text: "The milestone was invoiced with a statement; this shows its payment.",
        },
      ],
      mistakes: [
        {
          problem: "To Register is empty although the offer was approved.",
          fix: "The contract is already registered: look at the Registered tab.",
        },
        {
          problem: "The milestones don't save.",
          fix: "They must add up to the contract total, and a new date must be after today. Due and invoiced milestones can't change.",
        },
      ],
    },
  },
};
