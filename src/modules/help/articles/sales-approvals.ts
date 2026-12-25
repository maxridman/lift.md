import type { HelpArticle } from "../engine/article";

/** Sales > Offer Approvals: offers waiting for a decision (ADR-059). */
export const salesApprovals: HelpArticle = {
  id: "sales-approvals",
  section: "sales",
  routes: ["/sales/approvals"],
  permissions: ["sales.offer.approve"],
  related: ["opportunity", "sales", "sales-contracts"],
  screenshots: ["list", "decision"],
  guides: [
    {
      id: "approve-offer",
      howTo: 0,
      permissions: ["sales.offer.approve"],
      steps: [
        { textStep: 0, page: "/sales/approvals", target: "approvals.list" },
        { textStep: 2, page: "/sales/opportunities/[id]", target: "offers.approve" },
        { textStep: 2, page: "/sales/opportunities/[id]", target: "offer-approve.milestones" },
        { textStep: 3, page: "/sales/opportunities/[id]", target: "offer-approve.submit" },
      ],
    },
    {
      id: "return-offer",
      howTo: 1,
      permissions: ["sales.offer.approve"],
      steps: [
        { textStep: 0, page: "/sales/approvals", target: "approvals.list" },
        { textStep: 1, page: "/sales/opportunities/[id]", target: "offers.return" },
        { textStep: 1, page: "/sales/opportunities/[id]", target: "offers.return-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Утверждение Предложений",
      captions: [
        "Список предложений, ожидающих решения: номер и версия, сделка, кто и когда отправил, итог.",
        "Предложение, открытое из списка: кнопки «Утвердить» и «Вернуть».",
      ],
      purpose:
        "Здесь собраны все коммерческие предложения, которые продажи отправили на утверждение, сначала самые старые. Из списка утверждающий открывает предложение и решает: утвердить его или вернуть на исправление.",
      access: [
        "Окно видят только те, у кого есть право утверждать предложения: по умолчанию Руководство и Главный Администратор. Его можно выдать и отдельному человеку на его странице в «Пользователях».",
        "Остальные сотрудники продаж это окно не видят: они следят за своим предложением на странице сделки.",
      ],
      screen: [
        {
          label: "Список предложений",
          text: "Все предложения со статусом «На Утверждении». Новое отправленное предложение появляется здесь, а утверждающие получают уведомление.",
        },
        {
          label: "Предложение N · vX",
          text: "Номер, версия и название. Нажмите, чтобы открыть вкладку «Предложения» этой сделки.",
        },
        {
          label: "Сделка, время и автор",
          text: "Номер сделки, когда предложение отправлено и кто его отправил.",
        },
        { label: "Итого", text: "Сумма предложения с НДС, в леях." },
        {
          label: "Утвердить",
          text: "Открывает форму этапов оплаты. После утверждения создаются договор продажи и проект.",
        },
        {
          label: "Вернуть",
          text: "Возвращает предложение продажам с вашей заметкой: что исправить.",
        },
      ],
      howTo: [
        {
          title: "Как утвердить предложение",
          steps: [
            "Нажмите на предложение в списке: откроется вкладка «Предложения» сделки.",
            "Проверьте строки, суммы и PDF.",
            "Нажмите «Утвердить» и разбейте итог на этапы оплаты: при подписании, на этапе проекта или к дате. «Осталось распределить» должно стать 0.",
            "Подтвердите. Сделка станет «Выиграна», договор появится в «Договоры Продаж» на регистрацию у Юриста.",
          ],
        },
        {
          title: "Как вернуть предложение на исправление",
          steps: [
            "Откройте предложение из списка.",
            "Нажмите «Вернуть» и напишите, что поменять.",
            "Автор получит уведомление и начнёт следующую версию.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "Кнопка «Утвердить» неактивна.",
          fix: "Предложение сделано для заявителя без клиента. Продажи должны квалифицировать сделку (клиент и здание), после этого утверждение станет доступно.",
        },
        {
          problem: "Утверждение не сохраняется.",
          fix: "Сумма этапов оплаты должна точно равняться итогу предложения. Проверьте «Осталось распределить».",
        },
      ],
    },
    ro: {
      title: "Aprobări Oferte",
      captions: [
        "Lista ofertelor care așteaptă decizia: numărul și versiunea, oportunitatea, cine și când a trimis-o, totalul.",
        "O ofertă deschisă din listă: butoanele Aprobă și Returnează.",
      ],
      purpose:
        "Aici sunt toate ofertele comerciale trimise de vânzări spre aprobare, cele mai vechi primele. Din listă cel care aprobă deschide oferta și decide: o aprobă sau o returnează pentru corecturi.",
      access: [
        "Fereastra o văd doar cei care au dreptul de a aproba oferte: implicit Conducere și Administratorul Global. Dreptul poate fi acordat și unei persoane anume, pe pagina ei din Utilizatori.",
        "Ceilalți din vânzări nu văd această fereastră: își urmăresc oferta pe pagina oportunității.",
      ],
      screen: [
        {
          label: "Lista ofertelor",
          text: "Toate ofertele cu starea În Aprobare. O ofertă nou trimisă apare aici, iar cei care aprobă primesc o notificare.",
        },
        {
          label: "Oferta N · vX",
          text: "Numărul, versiunea și titlul. Apăsați pentru a deschide fila Oferte a oportunității.",
        },
        {
          label: "Oportunitatea, ora și autorul",
          text: "Numărul oportunității, când a fost trimisă oferta și cine a trimis-o.",
        },
        { label: "Total", text: "Suma ofertei cu TVA, în lei." },
        {
          label: "Aprobă",
          text: "Deschide formularul etapelor de plată. După aprobare se creează contractul de vânzare și proiectul.",
        },
        {
          label: "Returnează",
          text: "Trimite oferta înapoi la vânzări cu nota dvs.: ce trebuie corectat.",
        },
      ],
      howTo: [
        {
          title: "Cum aprobați o ofertă",
          steps: [
            "Apăsați pe ofertă în listă: se deschide fila Oferte a oportunității.",
            "Verificați liniile, sumele și PDF-ul.",
            "Apăsați „Aprobă” și împărțiți totalul în etape de plată: la semnare, la o etapă de proiect sau la o dată. „Rămas de planificat” trebuie să ajungă la 0.",
            "Confirmați. Oportunitatea devine Câștigată, iar contractul apare în Contracte de Vânzare pentru înregistrare la Juridic.",
          ],
        },
        {
          title: "Cum returnați o ofertă pentru corecturi",
          steps: [
            "Deschideți oferta din listă.",
            "Apăsați „Returnează” și scrieți ce trebuie schimbat.",
            "Autorul primește o notificare și începe versiunea următoare.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "Butonul „Aprobă” e inactiv.",
          fix: "Oferta e pentru un solicitant fără client. Vânzările trebuie să califice oportunitatea (client și clădire), apoi aprobarea devine posibilă.",
        },
        {
          problem: "Aprobarea nu se salvează.",
          fix: "Suma etapelor de plată trebuie să fie exact totalul ofertei. Verificați „Rămas de planificat”.",
        },
      ],
    },
    en: {
      title: "Offer Approvals",
      captions: [
        "Offers waiting for a decision: number and version, the opportunity, who sent it and when, the total.",
        "An offer opened from the list: the Approve and Return buttons.",
      ],
      purpose:
        "Every offer sales have submitted for approval, oldest first. From here the approver opens an offer and decides: approve it, or return it for changes.",
      access: [
        "Only people with the right to approve offers see this window: by default Management and the Global Admin. It can also be granted to a named person on their page in Users.",
        "Other sales staff don't see it: they follow their offer on the opportunity's page.",
      ],
      screen: [
        {
          label: "Offer list",
          text: "Every offer Awaiting Approval. A newly submitted offer appears here, and the approvers get a notification.",
        },
        {
          label: "Offer N · vX",
          text: "Number, version and title. Click it to open the opportunity's Offers tab.",
        },
        {
          label: "Opportunity, time and author",
          text: "The opportunity's number, when the offer was submitted and by whom.",
        },
        { label: "Total", text: "The offer's total with VAT, in lei." },
        {
          label: "Approve",
          text: "Opens the payment milestones form. Approving makes the sales contract and the project.",
        },
        {
          label: "Return",
          text: "Sends the offer back to sales with your note on what to change.",
        },
      ],
      howTo: [
        {
          title: "How to approve an offer",
          steps: [
            "Click the offer in the list: the opportunity's Offers tab opens.",
            "Check the lines, the amounts and the PDF.",
            "Click “Approve” and split the total into payment milestones: on signing, at a project stage or on a date. “Left to plan” must reach 0.",
            "Confirm. The opportunity becomes Won, and the contract appears in Sales Contracts for Legal to register.",
          ],
        },
        {
          title: "How to return an offer for changes",
          steps: [
            "Open the offer from the list.",
            "Click “Return” and write what to change.",
            "The author is notified and starts the next version.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "“Approve” is greyed out.",
          fix: "The offer is for a prospect without a client. Sales must qualify the opportunity (client and building) first.",
        },
        {
          problem: "The approval does not save.",
          fix: "The milestones must add up exactly to the offer's total. Check “Left to plan”.",
        },
      ],
    },
  },
};
