import type { HelpArticle } from "../engine/article";

/** Sales > one opportunity: details, elevator specification, files, offers, history (ADR-059, ADR-082). */
export const opportunity: HelpArticle = {
  id: "opportunity",
  section: "sales",
  routes: ["/sales/opportunities/[id]"],
  permissions: ["sales.read"],
  related: ["sales", "sales-approvals", "sales-contracts", "clients"],
  screenshots: ["overview", "files", "offer"],
  guides: [
    {
      id: "qualify-lead",
      howTo: 0,
      permissions: ["sales.write"],
      steps: [
        { textStep: 0, page: "/sales", target: "sales.board" },
        { textStep: 1, page: "/sales/opportunities/[id]", target: "sales.qualify" },
        { textStep: 2, page: "/sales/opportunities/[id]", target: "opportunity-qualify.site" },
        { textStep: 2, page: "/sales/opportunities/[id]", target: "opportunity-qualify.submit" },
      ],
    },
    {
      id: "submit-offer",
      howTo: 1,
      permissions: ["sales.write"],
      steps: [
        { textStep: 0, page: "/sales", target: "sales.board" },
        { textStep: 2, page: "/sales/opportunities/[id]", target: "sales.tab.offers" },
        { textStep: 2, page: "/sales/opportunities/[id]", target: "offers.new", optional: true },
        { textStep: 2, page: "/sales/opportunities/[id]", target: "offers.edit" },
        { textStep: 3, page: "/sales/opportunities/[id]", target: "offer-edit.lines" },
        { textStep: 3, page: "/sales/opportunities/[id]", target: "offer-edit.submit" },
        { textStep: 4, page: "/sales/opportunities/[id]", target: "offers.send" },
        { textStep: 4, page: "/sales/opportunities/[id]", target: "offers.submit-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Сделка",
      captions: [
        "Сделка на этапе «Спецификация»: заголовок, кнопка «Ещё», вкладки, подробности и спецификация лифтов.",
        "Ниже на вкладке «Обзор»: файлы сделки.",
        "Вкладка «Предложения»: предложение на утверждении с кнопками «Утвердить» и «Вернуть».",
      ],
      purpose:
        "Страница одной сделки: для кого она, какие лифты нужны клиенту, файлы, коммерческие предложения и всё, что со сделкой происходило. Отсюда лид квалифицируют, готовят предложение и отправляют его на утверждение.",
      access: [
        "Видят все, у кого есть доступ к продажам (Продажи, Руководство, Администратор, Юрист, Главный Администратор).",
        "Менять сделку, спецификацию, файлы и готовить предложения могут Продажи, Руководство, Администратор и Главный Администратор, пока сделка открыта.",
        "Утверждают и возвращают предложения те, у кого есть право на утверждение: по умолчанию Руководство и Главный Администратор.",
      ],
      screen: [
        {
          label: "Заголовок",
          text: "Номер и название, этап, клиент и здание (или заявитель) и ответственный.",
        },
        {
          label: "Ещё / Квалифицировать / Возобновить",
          text: "«Ещё» открывает «Изменить» и «Отметить Проигранной». «Квалифицировать» есть у лида и у предложения без клиента. У проигранной сделки вместо них кнопка «Возобновить».",
        },
        {
          label: "Обзор / Предложения / История",
          text: "Три вкладки сделки. «История» показывает каждое изменение: кто, когда и что сделал.",
        },
        {
          label: "Подробности",
          text: "Клиент и здание, заявитель, телефон, почта, источник, стадия проекта, стадия здания, ответственный, оценочная сумма и заметки.",
        },
        {
          label: "Спецификация лифтов",
          text: "Что хочет клиент, по блоку на каждый тип лифта: количество, тип, грузоподъёмность, скорость, остановки, шахта, двери. «Добавить лифт» добавляет блок. Для предложения нужен хотя бы один блок.",
        },
        {
          label: "Файлы",
          text: "Документы и фото от клиента. «Добавить Файлы» принимает картинки и PDF.",
        },
        {
          label: "Карточка предложения",
          text: "Номер и версия, статус, строки с ценами, сумма без НДС, НДС и итого. После отправки здесь появляются PDF предложения, а после утверждения — договор продажи и этапы оплаты.",
        },
        {
          label: "Утвердить / Вернуть",
          text: "Решение по отправленному предложению. У черновика на этом месте кнопки «Изменить» и «Отправить на Утверждение».",
        },
      ],
      howTo: [
        {
          title: "Как квалифицировать лид",
          steps: [
            "Откройте сделку: нажмите её карточку в воронке продаж.",
            "Нажмите «Квалифицировать».",
            "Найдите клиента и здание в поле «Клиент и Здание».",
            "Если клиента ещё нет, нажмите «Добавить Нового Клиента»: найдите компанию в государственном реестре, укажите здание и сохраните. Лид квалифицируется в том же шаге.",
          ],
        },
        {
          title: "Как подготовить и отправить предложение",
          steps: [
            "Откройте сделку: нажмите её карточку в воронке продаж.",
            "На вкладке «Обзор» заполните спецификацию лифтов (кнопка «Добавить лифт»).",
            "На вкладке «Предложения» нажмите «Новое Предложение», затем «Изменить».",
            "Добавьте строки: описание, количество, единица и цена без НДС. Укажите срок действия и заметки для печати.",
            "Нажмите «Отправить на Утверждение». Цены и НДС фиксируются, сделка переходит в «Предложение», а утверждающие получают уведомление.",
          ],
          note: "НДС берётся по типу здания: жилые здания без НДС, коммерческие с НДС. Отправленную версию изменить нельзя.",
        },
        {
          title: "Как утвердить или вернуть предложение",
          steps: [
            "Откройте вкладку «Предложения» (или предложение из «Утверждение Предложений»).",
            "Нажмите «Утвердить» и разбейте итог на этапы оплаты (аванс, этап проекта, дата). Сумма этапов должна равняться итогу.",
            "Или нажмите «Вернуть» и напишите, что исправить. Продажи начнут «Следующую Версию» из возвращённой.",
          ],
          note: "После утверждения сделка становится «Выиграна», создаётся договор продажи и проект, а Юрист получает задачу зарегистрировать договор.",
        },
      ],
      statuses: [
        { label: "Черновик", text: "Предложение готовится, его можно менять." },
        { label: "На Утверждении", text: "Отправлено и ждёт решения. Менять нельзя." },
        { label: "Утверждено", text: "Создан договор продажи с этапами оплаты." },
        { label: "Возвращено", text: "Утверждающий попросил исправить. Начните следующую версию." },
        { label: "Заменено", text: "Старая версия, вместо неё сделана новая." },
      ],
      mistakes: [
        {
          problem: "Кнопка «Утвердить» неактивна, видно сообщение о потенциальном клиенте.",
          fix: "Предложение сделано для заявителя без клиента. Сначала нажмите «Квалифицировать» и укажите клиента и здание.",
        },
        {
          problem: "Отправка не проходит: нет спецификации.",
          fix: "Добавьте хотя бы один блок в «Спецификация лифтов» на вкладке «Обзор».",
        },
      ],
    },
    ro: {
      title: "Oportunitatea",
      captions: [
        "O oportunitate în etapa Specificație: antetul, butonul Mai Mult, filele, detaliile și specificația ascensoarelor.",
        "Mai jos pe fila Prezentare: fișierele oportunității.",
        "Fila Oferte: o ofertă în aprobare, cu butoanele Aprobă și Returnează.",
      ],
      purpose:
        "Pagina unei oportunități: pentru cine este, ce ascensoare vrea clientul, fișierele, ofertele comerciale și tot ce s-a întâmplat cu ea. De aici lead-ul se califică, oferta se pregătește și se trimite spre aprobare.",
      access: [
        "O văd toți cei cu acces la vânzări (Vânzări, Conducere, Administrator, Juridic, Administrator Global).",
        "Vânzări, Conducere, Administrator și Administrator Global modifică oportunitatea, specificația, fișierele și pregătesc oferte cât timp oportunitatea e deschisă.",
        "Ofertele le aprobă sau le returnează cei care au dreptul de aprobare: implicit Conducere și Administrator Global.",
      ],
      screen: [
        {
          label: "Antetul",
          text: "Numărul și titlul, etapa, clientul și clădirea (sau solicitantul) și responsabilul.",
        },
        {
          label: "Mai Mult / Califică / Redeschide",
          text: "„Mai Mult” deschide „Editează” și „Marchează Pierdută”. „Califică” apare la un lead și la o ofertă fără client. La o oportunitate pierdută apare în locul lor „Redeschide”.",
        },
        {
          label: "Prezentare / Oferte / Istoric",
          text: "Cele trei file ale oportunității. „Istoric” arată fiecare schimbare: cine, când și ce a făcut.",
        },
        {
          label: "Detalii",
          text: "Clientul și clădirea, solicitantul, telefonul, e-mailul, sursa, etapa proiectului, etapa clădirii, responsabilul, valoarea estimată și notele.",
        },
        {
          label: "Specificația ascensoarelor",
          text: "Ce vrea clientul, câte un bloc pentru fiecare tip de ascensor: cantitate, tip, sarcină, viteză, stații, puț, uși. „Adaugă ascensor” adaugă un bloc. O ofertă are nevoie de cel puțin unul.",
        },
        {
          label: "Fișiere",
          text: "Documente și poze de la client. „Adaugă Fișiere” primește imagini și PDF.",
        },
        {
          label: "Cardul ofertei",
          text: "Numărul și versiunea, starea, liniile cu prețuri, totalul fără TVA, TVA și totalul. După trimitere aici apare PDF-ul ofertei, iar după aprobare contractul de vânzare și etapele de plată.",
        },
        {
          label: "Aprobă / Returnează",
          text: "Decizia pentru oferta trimisă. La o ciornă, în acest loc sunt butoanele „Editează” și „Trimite spre Aprobare”.",
        },
      ],
      howTo: [
        {
          title: "Cum calificați un lead",
          steps: [
            "Deschideți oportunitatea: apăsați cardul ei în pâlnia de vânzări.",
            "Apăsați „Califică”.",
            "Găsiți clientul și clădirea în câmpul „Client și Clădire”.",
            "Dacă nu e încă client, apăsați „Adăugați Client Nou”: găsiți compania în registrul de stat, indicați clădirea și salvați. Lead-ul se califică în același pas.",
          ],
        },
        {
          title: "Cum pregătiți și trimiteți o ofertă",
          steps: [
            "Deschideți oportunitatea: apăsați cardul ei în pâlnia de vânzări.",
            "Pe fila Prezentare completați specificația ascensoarelor (butonul „Adaugă ascensor”).",
            "Pe fila Oferte apăsați „Ofertă Nouă”, apoi „Editează”.",
            "Adăugați liniile: descriere, cantitate, unitate și preț fără TVA. Indicați termenul de valabilitate și notele pentru tipar.",
            "Apăsați „Trimite spre Aprobare”. Prețurile și TVA se fixează, oportunitatea trece în Ofertă, iar cei care aprobă primesc o notificare.",
          ],
          note: "TVA se ia după tipul clădirii: clădirile locative fără TVA, cele comerciale cu TVA. Versiunea trimisă nu se mai poate schimba.",
        },
        {
          title: "Cum aprobați sau returnați o ofertă",
          steps: [
            "Deschideți fila Oferte (sau oferta din Aprobări Oferte).",
            "Apăsați „Aprobă” și împărțiți totalul în etape de plată (avans, etapă de proiect, dată). Suma etapelor trebuie să fie egală cu totalul.",
            "Sau apăsați „Returnează” și scrieți ce trebuie corectat. Vânzările încep „Versiunea Următoare” din cea returnată.",
          ],
          note: "După aprobare oportunitatea devine Câștigată, se creează contractul de vânzare și proiectul, iar Juridic primește sarcina de a înregistra contractul.",
        },
      ],
      statuses: [
        { label: "Ciornă", text: "Oferta se pregătește și poate fi modificată." },
        { label: "În Aprobare", text: "Trimisă, așteaptă decizia. Nu se mai modifică." },
        { label: "Aprobată", text: "S-a creat contractul de vânzare cu etapele de plată." },
        {
          label: "Returnată",
          text: "Cel care aprobă a cerut corecturi. Începeți versiunea următoare.",
        },
        { label: "Înlocuită", text: "O versiune veche, în locul ei s-a făcut una nouă." },
      ],
      mistakes: [
        {
          problem: "Butonul „Aprobă” e inactiv și apare un mesaj despre prospect.",
          fix: "Oferta e pentru un solicitant fără client. Apăsați mai întâi „Califică” și indicați clientul și clădirea.",
        },
        {
          problem: "Trimiterea nu merge: lipsește specificația.",
          fix: "Adăugați cel puțin un bloc în „Specificația ascensoarelor” pe fila Prezentare.",
        },
      ],
    },
    en: {
      title: "Opportunity",
      captions: [
        "An opportunity in Specification: the header, the More button, the tabs, the details and the elevator specification.",
        "Further down the Overview tab: the opportunity's files.",
        "The Offers tab: an offer awaiting approval, with the Approve and Return buttons.",
      ],
      purpose:
        "One opportunity's page: who it is for, which elevators the client wants, the files, the offers and everything that happened to it. Here a lead is qualified, an offer is prepared and sent for approval.",
      access: [
        "Everyone with access to sales sees it (Sales, Management, Administrator, Legal, Global Admin).",
        "Sales, Management, the Administrator and the Global Admin change the opportunity, its specification and files, and prepare offers while it is open.",
        "Offers are approved or returned by those with the right to approve them: by default Management and the Global Admin.",
      ],
      screen: [
        {
          label: "Header",
          text: "Number and title, the stage, the client and building (or the prospect) and the owner.",
        },
        {
          label: "More / Qualify / Reopen",
          text: "“More” holds “Edit” and “Mark Lost”. “Qualify” shows for a lead and for an offer without a client. A lost opportunity shows “Reopen” instead.",
        },
        {
          label: "Overview / Offers / History",
          text: "The opportunity's three tabs. History lists every change: who did what, and when.",
        },
        {
          label: "Details",
          text: "Client and building, prospect, phone, email, source, project stage, building stage, owner, estimated value and notes.",
        },
        {
          label: "Elevator Specification",
          text: "What the client wants, one block per kind of elevator: quantity, type, load, speed, stops, shaft, doors. “Add Elevator” adds a block. An offer needs at least one.",
        },
        {
          label: "Files",
          text: "Documents and photos from the client. “Add Files” takes images and PDFs.",
        },
        {
          label: "Offer card",
          text: "Number and version, status, the priced lines, total without VAT, VAT and total. Once submitted it shows the offer PDF, and once approved the sales contract and its payment milestones.",
        },
        {
          label: "Approve / Return",
          text: "The decision on a submitted offer. A draft shows “Edit” and “Submit for Approval” here instead.",
        },
      ],
      howTo: [
        {
          title: "How to qualify a lead",
          steps: [
            "Open the opportunity: click its card on the sales board.",
            "Click “Qualify”.",
            "Find the client and building in “Client and Building”.",
            "If it is not a client yet, click “Add New Client”: find the company in the state register, give the building and save. The lead is qualified in the same step.",
          ],
        },
        {
          title: "How to prepare and submit an offer",
          steps: [
            "Open the opportunity: click its card on the sales board.",
            "On the Overview tab, fill in the elevator specification (“Add Elevator”).",
            "On the Offers tab, click “New Offer”, then “Edit”.",
            "Add lines: description, quantity, unit and price without VAT. Set the validity date and the notes to print.",
            "Click “Submit for Approval”. Prices and VAT are fixed, the opportunity moves to Offer, and the approvers are notified.",
          ],
          note: "VAT follows the building type: residential buildings are VAT-free, commercial ones pay VAT. A submitted version can't be changed.",
        },
        {
          title: "How to approve or return an offer",
          steps: [
            "Open the Offers tab (or the offer from Offer Approvals).",
            "Click “Approve” and split the total into payment milestones (advance, project stage, date). They must add up to the total.",
            "Or click “Return” and say what to change. Sales then start the “Next Version” from the returned one.",
          ],
          note: "On approval the opportunity becomes Won, a sales contract and a project are made, and Legal gets a task to register the contract.",
        },
      ],
      statuses: [
        { label: "Draft", text: "The offer is being prepared and can change." },
        {
          label: "Awaiting Approval",
          text: "Submitted and waiting for a decision. It can't change.",
        },
        { label: "Approved", text: "A sales contract with payment milestones was made." },
        { label: "Returned", text: "The approver asked for changes. Start the next version." },
        { label: "Superseded", text: "An old version; a newer one replaced it." },
      ],
      mistakes: [
        {
          problem: "“Approve” is greyed out and a note about a prospect shows.",
          fix: "The offer is for a prospect without a client. Click “Qualify” first and give the client and building.",
        },
        {
          problem: "Submitting fails: no specification.",
          fix: "Add at least one block to the Elevator Specification on the Overview tab.",
        },
      ],
    },
  },
};
