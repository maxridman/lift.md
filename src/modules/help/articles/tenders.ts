import type { HelpArticle } from "../engine/article";

/** Procurement > Tenders: MTender suggestions, decisions and our participation (ADR-095). */
export const tenders: HelpArticle = {
  id: "tenders",
  section: "projects",
  routes: ["/procurement/tenders", "/procurement/tenders/[id]"],
  permissions: ["tenders.read"],
  related: ["tender-settings", "suppliers", "sales"],
  screenshots: ["list", "tender", "participation"],
  guides: [
    {
      id: "decide-tender",
      howTo: 0,
      permissions: ["tenders.decide"],
      steps: [
        { textStep: 0, page: "/procurement/tenders", target: "tenders.tab.suggestions" },
        { textStep: 0, page: "/procurement/tenders", target: "table.tenders-suggestions" },
        { textStep: 2, page: "/procurement/tenders/[id]", target: "tenders.participate" },
        { textStep: 2, page: "/procurement/tenders/[id]", target: "tender-participate.submit" },
      ],
    },
    {
      id: "fill-participation",
      howTo: 1,
      permissions: ["tenders.bid"],
      steps: [
        { textStep: 0, page: "/procurement/tenders", target: "tenders.tab.participating" },
        { textStep: 0, page: "/procurement/tenders", target: "table.tenders-participating" },
        { textStep: 0, page: "/procurement/tenders/[id]", target: "tenders.fill-in" },
        {
          textStep: 1,
          page: "/procurement/tenders/[id]",
          target: "tender-participation.leadUserId",
        },
        { textStep: 1, page: "/procurement/tenders/[id]", target: "tender-participation.platform" },
        { textStep: 2, page: "/procurement/tenders/[id]", target: "tender-participation.status" },
        { textStep: 2, page: "/procurement/tenders/[id]", target: "tender-participation.submit" },
      ],
    },
    {
      id: "undo-tender-decision",
      howTo: 2,
      permissions: ["tenders.decide"],
      steps: [
        { textStep: 0, page: "/procurement/tenders", target: "tenders.tab.declined" },
        { textStep: 0, page: "/procurement/tenders", target: "table.tenders-declined" },
        { textStep: 1, page: "/procurement/tenders/[id]", target: "tenders.undo" },
        { textStep: 1, page: "/procurement/tenders/[id]", target: "tenders.undo-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Тендеры",
      captions: [
        "Вкладка «Участвуем»: настройки, вкладки, поиск, строка тендера и ссылка на MTender.",
        "Страница тендера: заголовок, кнопки решения и участия, подробности.",
        "Ниже на странице тендера: «Наше участие».",
      ],
      purpose:
        "CRM раз в сутки читает MTender и показывает государственные тендеры на лифты, эскалаторы, траволаторы и подъёмные платформы. Отдел закупок решает, участвуем ли мы, и записывает здесь всё о своей заявке: ответственного, площадку, цены и гарантию.",
      access: [
        "Видят Администратор, Руководство, Продажи, Закупки и Главный Администратор.",
        "Решать «Участвуем» или «Отклонить» и заполнять участие могут Закупки.",
        "Настройки поиска меняет Администратор (кнопка «Настройки тендеров»).",
      ],
      screen: [
        {
          label: "Настройки тендеров",
          text: "Открывает настройки поиска. Видна только тем, кто может их менять.",
        },
        {
          label: "Предложения / Участвуем / Отклонённые / Закрытые",
          text: "Вкладки с числом тендеров. «Предложения» — открытые тендеры без решения, «Закрытые» — с истёкшим сроком и завершённые заявки.",
        },
        {
          label: "Поиск",
          text: "Ищет по части названия или заказчика, а также по полному ID в MTender.",
        },
        {
          label: "Строка тендера",
          text: "Тендер, заказчик, населённый пункт, ожидаемая стоимость, срок подачи (и сколько дней осталось), CPV и статус. На «Участвуем» есть ответственный, на «Отклонённые» — причина. Нажмите, чтобы открыть тендер.",
        },
        { label: "MTender", text: "Открывает тендер на сайте MTender в новой вкладке." },
        {
          label: "Заголовок тендера",
          text: "Название, статус решения или заявки и заказчик.",
        },
        {
          label: "Кнопки тендера",
          text: "«Открыть в MTender», «Участвуем» и «Отклонить» у предложенного тендера, «Вернуть в предложения» и «Заполнить участие», когда мы участвуем.",
        },
        {
          label: "Подробности",
          text: "Заказчик и его IDNO, место, стоимость, срок подачи, вопросы до, дата публикации, процедура, статус в MTender и почему CRM предложила тендер. Ниже — лоты, позиции, документы и присуждения.",
        },
        {
          label: "Наше участие",
          text: "Статус заявки, ответственный, площадка, дата подачи, гарантия заявки, банк и срок гарантии, наши цены по лотам, вопросы заказчику и заметки.",
        },
      ],
      howTo: [
        {
          title: "Как решить по новому тендеру",
          steps: [
            "Откройте вкладку «Предложения» и нажмите на тендер.",
            "Проверьте подробности и документы, при необходимости откройте его в MTender.",
            "Нажмите «Участвуем» (можно с заметкой) или «Отклонить» и выберите причину.",
          ],
          note: "О новых предложениях закупки получают уведомление после ежедневного чтения MTender.",
        },
        {
          title: "Как заполнить участие",
          steps: [
            "Откройте тендер на вкладке «Участвуем» и нажмите «Заполнить участие».",
            "Укажите ответственного, площадку, через которую подаёте, цены по лотам (с НДС или без) и гарантию заявки.",
            "После подачи поставьте статус «Подана» и дату подачи.",
            "Когда итог известен, поставьте «Выиграли», «Проиграли» или «Отозвана»: тендер перейдёт в «Закрытые».",
          ],
          note: "Ответственный получает напоминания за 3 дня, за 1 день и в день срока подачи, а также уведомление, если тендер изменился в MTender.",
        },
        {
          title: "Как отменить решение",
          steps: [
            "Откройте отклонённый тендер или тендер, где заявка ещё готовится.",
            "Нажмите «Вернуть в предложения» и подтвердите. Неподанное участие сохранится.",
          ],
        },
      ],
      statuses: [
        { label: "Предложен", text: "CRM нашла тендер, решения ещё нет." },
        { label: "Участвуем", text: "Решили участвовать." },
        { label: "Отклонён", text: "Решили не участвовать, указана причина." },
        { label: "Готовим", text: "Заявка готовится." },
        { label: "Подана", text: "Заявка подана через площадку." },
        { label: "Выиграли / Проиграли / Отозвана", text: "Итог заявки, тендер в «Закрытые»." },
      ],
      mistakes: [
        {
          problem: "Тендер пропал из «Предложений».",
          fix: "Срок подачи прошёл: тендер в «Закрытые».",
        },
        {
          problem: "Нет кнопки «Вернуть в предложения».",
          fix: "Заявка уже подана. После подачи решение не отменяется, меняйте статус заявки в «Заполнить участие».",
        },
      ],
    },
    ro: {
      title: "Licitații",
      captions: [
        "Fila Participăm: setările, filele, căutarea, rândul licitației și linkul spre MTender.",
        "Pagina licitației: antetul, butoanele de decizie și participare, detaliile.",
        "Mai jos pe pagina licitației: Participarea noastră.",
      ],
      purpose:
        "CRM-ul citește MTender o dată pe zi și arată licitațiile publice pentru ascensoare, scări rulante, trotuare rulante și platforme de ridicare. Achizițiile decid dacă participăm și notează aici totul despre oferta noastră: responsabilul, platforma, prețurile și garanția.",
      access: [
        "O văd Administrator, Conducere, Vânzări, Achiziții și Administrator Global.",
        "Achizițiile decid „Participăm” sau „Refuză” și completează participarea.",
        "Setările căutării le schimbă Administratorul (butonul „Setări licitații”).",
      ],
      screen: [
        {
          label: "Setări licitații",
          text: "Deschide setările căutării. Apare doar celor care le pot schimba.",
        },
        {
          label: "Sugestii / Participăm / Refuzate / Închise",
          text: "File cu numărul licitațiilor. „Sugestii” sunt licitațiile deschise fără decizie, „Închise” cele expirate și ofertele încheiate.",
        },
        {
          label: "Căutare",
          text: "Caută după o parte din titlu sau din numele autorității, ori după ID-ul MTender complet.",
        },
        {
          label: "Rândul licitației",
          text: "Licitația, autoritatea, localitatea, valoarea estimată, termenul de depunere (și câte zile au rămas), CPV și statutul. Pe Participăm apare responsabilul, pe Refuzate motivul. Apăsați pentru a o deschide.",
        },
        { label: "MTender", text: "Deschide licitația pe site-ul MTender într-o filă nouă." },
        {
          label: "Antetul licitației",
          text: "Titlul, statutul deciziei sau al ofertei și autoritatea contractantă.",
        },
        {
          label: "Butoanele licitației",
          text: "„Deschide în MTender”, „Participăm” și „Refuză” la o licitație sugerată, „Înapoi la sugestii” și „Completează participarea” când participăm.",
        },
        {
          label: "Detalii",
          text: "Autoritatea și IDNO-ul ei, localitatea, valoarea, termenul de depunere, clarificări până la, data publicării, procedura, statutul în MTender și de ce CRM-ul a sugerat-o. Mai jos: loturi, poziții, documente și atribuiri.",
        },
        {
          label: "Participarea noastră",
          text: "Statutul ofertei, responsabilul, platforma, data depunerii, garanția ofertei, banca și valabilitatea garanției, prețurile noastre pe loturi, întrebările către autoritate și notele.",
        },
      ],
      howTo: [
        {
          title: "Cum decideți pentru o licitație nouă",
          steps: [
            "Deschideți fila „Sugestii” și apăsați pe licitație.",
            "Verificați detaliile și documentele, la nevoie deschideți-o în MTender.",
            "Apăsați „Participăm” (cu o notă, dacă doriți) sau „Refuză” și alegeți motivul.",
          ],
          note: "Despre sugestiile noi achizițiile primesc o notificare după citirea zilnică a MTender.",
        },
        {
          title: "Cum completați participarea",
          steps: [
            "Deschideți licitația de pe fila „Participăm” și apăsați „Completează participarea”.",
            "Indicați responsabilul, platforma prin care depuneți, prețurile pe loturi (cu sau fără TVA) și garanția ofertei.",
            "După depunere puneți statutul „Depusă” și data depunerii.",
            "Când rezultatul e cunoscut, puneți „Câștigată”, „Pierdută” sau „Retrasă”: licitația trece la „Închise”.",
          ],
          note: "Responsabilul primește mementouri cu 3 zile, cu o zi înainte și în ziua termenului, precum și o notificare dacă licitația s-a schimbat în MTender.",
        },
        {
          title: "Cum anulați o decizie",
          steps: [
            "Deschideți o licitație refuzată sau una la care oferta e încă în pregătire.",
            "Apăsați „Înapoi la sugestii” și confirmați. Participarea nedepusă se păstrează.",
          ],
        },
      ],
      statuses: [
        { label: "Sugerată", text: "CRM-ul a găsit licitația, decizia lipsește." },
        { label: "Participăm", text: "Am decis să participăm." },
        { label: "Refuzată", text: "Am decis să nu participăm, cu motiv." },
        { label: "În pregătire", text: "Oferta se pregătește." },
        { label: "Depusă", text: "Oferta a fost depusă printr-o platformă." },
        {
          label: "Câștigată / Pierdută / Retrasă",
          text: "Rezultatul ofertei; licitația trece la Închise.",
        },
      ],
      mistakes: [
        {
          problem: "Licitația a dispărut din „Sugestii”.",
          fix: "Termenul de depunere a trecut: e pe fila „Închise”.",
        },
        {
          problem: "Lipsește butonul „Înapoi la sugestii”.",
          fix: "Oferta e deja depusă. După depunere decizia nu se anulează; schimbați statutul în „Completează participarea”.",
        },
      ],
    },
    en: {
      title: "Tenders",
      captions: [
        "The Participating tab: the settings, the tabs, the search, a tender row and its MTender link.",
        "A tender's page: the header, the decision and participation buttons, the details.",
        "Further down a tender's page: Our Participation.",
      ],
      purpose:
        "Once a day the CRM reads MTender and lists public tenders for elevators, escalators, travelators and lifting platforms. Procurement decides whether we join, and records everything about our bid here: the lead, the platform, the prices and the guarantee.",
      access: [
        "Administrator, Management, Sales, Procurement and the Global Admin see it.",
        "Procurement chooses Participate or Decline and fills in the participation.",
        "The Administrator changes the search settings (the Tender Settings button).",
      ],
      screen: [
        {
          label: "Tender Settings",
          text: "Opens the search settings. Only people who may change them see it.",
        },
        {
          label: "Suggestions / Participating / Declined / Closed",
          text: "Tabs with their counts. Suggestions are open tenders without a decision; Closed holds expired tenders and finished bids.",
        },
        {
          label: "Search",
          text: "Finds a tender by part of its title or buyer, or by its full MTender ID.",
        },
        {
          label: "Tender row",
          text: "Tender, buyer, locality, estimated value, bid deadline (with the days left), CPV and status. Participating adds the lead, Declined the reason. Click it to open the tender.",
        },
        { label: "MTender", text: "Opens the tender on the MTender site in a new tab." },
        {
          label: "Tender header",
          text: "Title, the decision or bid status, and the buyer.",
        },
        {
          label: "Tender buttons",
          text: "“Open on MTender”; “Participate” and “Decline” on a suggested tender; “Back to Suggestions” and “Fill In Participation” once we take part.",
        },
        {
          label: "Details",
          text: "Buyer and its IDNO, locality, value, bid deadline, questions until, publication date, procedure, status on MTender and why the CRM suggested it. Below: lots, items, documents and awards.",
        },
        {
          label: "Our Participation",
          text: "Bid status, lead, platform, submission date, bid guarantee with its bank and validity, our prices per lot, questions to the buyer and notes.",
        },
      ],
      howTo: [
        {
          title: "How to decide on a new tender",
          steps: [
            "Open the Suggestions tab and click the tender.",
            "Check the details and documents; open it on MTender if needed.",
            "Click “Participate” (with a note if you like), or “Decline” and pick the reason.",
          ],
          note: "Procurement is notified of new suggestions after the daily read of MTender.",
        },
        {
          title: "How to fill in the participation",
          steps: [
            "Open the tender on the Participating tab and click “Fill In Participation”.",
            "Give the lead, the platform you bid through, the prices per lot (with or without VAT) and the bid guarantee.",
            "Once submitted, set the status to Submitted with the submission date.",
            "When the result is known, set Won, Lost or Withdrawn: the tender moves to Closed.",
          ],
          note: "The lead is reminded 3 days and 1 day before the bid deadline and on the day itself, and is told when the tender changes on MTender.",
        },
        {
          title: "How to undo a decision",
          steps: [
            "Open a declined tender, or one whose bid is still being prepared.",
            "Click “Back to Suggestions” and confirm. An unsubmitted participation is kept.",
          ],
        },
      ],
      statuses: [
        { label: "Suggested", text: "The CRM found the tender; no decision yet." },
        { label: "Participating", text: "We decided to take part." },
        { label: "Declined", text: "We decided not to take part, with a reason." },
        { label: "Preparing", text: "The bid is being prepared." },
        { label: "Submitted", text: "The bid was filed through a platform." },
        { label: "Won / Lost / Withdrawn", text: "The bid's result; the tender moves to Closed." },
      ],
      mistakes: [
        {
          problem: "A tender vanished from Suggestions.",
          fix: "Its bid deadline passed: it is on the Closed tab.",
        },
        {
          problem: "There is no “Back to Suggestions” button.",
          fix: "The bid is already submitted. A decision can't be undone after that; change the bid status in “Fill In Participation”.",
        },
      ],
    },
  },
};
