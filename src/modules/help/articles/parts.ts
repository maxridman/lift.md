import type { HelpArticle } from "../engine/article";

/** Servicing > Parts To Approve: parts requested from the field, approval and pricing (ADR-100). */
export const parts: HelpArticle = {
  id: "parts",
  section: "servicing",
  routes: ["/servicing/parts"],
  permissions: ["servicing.read"],
  related: ["purchase-requests", "servicing-queries", "billing-periods", "phone"],
  screenshots: ["queue"],
  guides: [
    {
      id: "approve-part",
      howTo: 0,
      permissions: ["servicing.parts.approve"],
      steps: [
        { textStep: 0, page: "/servicing/parts", target: "parts.queue" },
        { textStep: 1, page: "/servicing/parts", target: "parts.approve" },
        { textStep: 2, page: "/servicing/parts", target: "approve-part.unitPriceBani" },
        {
          textStep: 3,
          page: "/servicing/parts",
          target: "approve-part.orderThroughProcurement",
          optional: true,
        },
        { textStep: 4, page: "/servicing/parts", target: "approve-part.submit" },
      ],
    },
    {
      id: "reject-part",
      howTo: 1,
      permissions: ["servicing.parts.approve"],
      steps: [
        { textStep: 0, page: "/servicing/parts", target: "parts.reject" },
        { textStep: 1, page: "/servicing/parts", target: "parts.reject-yes" },
      ],
    },
    {
      id: "set-part-price",
      howTo: 2,
      permissions: ["billing.statement.generate"],
      steps: [
        { textStep: 1, page: "/servicing/parts", target: "parts.set-price" },
        { textStep: 1, page: "/servicing/parts", target: "price-part.unitPriceBani" },
        { textStep: 1, page: "/servicing/parts", target: "price-part.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Запчасти На Одобрение",
      captions: [
        "Список запчастей, которые запросили техники, с кнопками «Одобрить» и «Отклонить».",
      ],
      purpose:
        "Здесь собираются запчасти, которые техники запросили с телефона или через Telegram. Руководитель обслуживания одобряет или отклоняет каждую, при необходимости сразу отправляет её в снабжение на закупку. Одобренная платная запчасть попадает в акт за месяц установки. На запчасти начисляется НДС 20 % в любом здании, жилом и коммерческом.",
      access: [
        "Видят все, у кого есть доступ к разделу «Обслуживание»: руководитель обслуживания, техники, бухгалтерия, руководство, монтаж и главный администратор.",
        "Одобрять и отклонять запчасти могут только руководитель обслуживания и главный администратор. Остальные видят окно только для чтения.",
        "Отправить запчасть в снабжение при одобрении может тот, у кого есть право создавать заявки на закупку (руководитель обслуживания, главный администратор).",
        "Цену запчасти, одобренной без цены, указывает бухгалтерия (кто формирует акты) в блоке «Ожидают Цену».",
      ],
      screen: [
        {
          label: "Запчасти на одобрение",
          text: "Заголовок окна. Под ним напоминание: одобренные платные запчасти попадут в акт за месяц установки, а если он уже закрыт, в акт за текущий месяц.",
        },
        {
          label: "Строка запчасти",
          text: "Код лифта (ссылка на карточку в Реестре), адрес и клиент; название запчасти, её код, количество и дата установки; цена за единицу или «Цены пока нет»; метка «Не выставляется» для запчасти, которую клиенту не выставляют (гарантия, входит в абонплату); и когда её запросили. Самые старые сверху.",
        },
        {
          label: "Одобрить / Отклонить",
          text: "«Одобрить» открывает форму одобрения с ценой и заказом через снабжение. «Отклонить» просит причину: запрос техника остаётся в истории как отклонённый.",
        },
      ],
      howTo: [
        {
          title: "Как одобрить запчасть",
          steps: [
            "Откройте «Обслуживание» → «Запчасти На Одобрение» и найдите запчасть.",
            "Нажмите «Одобрить».",
            "Укажите «Цена за единицу (без НДС)» в леях. Если цена ещё неизвестна, оставьте поле пустым: бухгалтер укажет её до закрытия месяца.",
            "Если запчасть нужно купить, оставьте отмеченным «Заказать Через Снабжение», выберите «Закупщик», при желании добавьте «Ссылка на товар» и «Дополнительные фото или файлы».",
            "Сохраните. Запчасть уходит из списка; при заказе в снабжении появляется заявка на закупку.",
          ],
          note: "Платная запчасть с ценой выставляется в месяце установки, а если он уже закрыт, то в текущем месяце.",
        },
        {
          title: "Как отклонить запрос",
          steps: [
            "Нажмите «Отклонить» в строке запчасти.",
            "Напишите причину (например, «уже заказана») и подтвердите.",
          ],
        },
        {
          title: "Как бухгалтер указывает цену",
          steps: [
            "Откройте окно и спуститесь к блоку «Ожидают Цену»: там одобренные платные запчасти без цены с меткой «Нужна цена».",
            "Нажмите «Указать цену», введите цену за единицу без НДС и сохраните.",
          ],
          note: "Цену указывают один раз. Изменить её потом можно только исправлением акта.",
        },
      ],
      statuses: [
        {
          label: "Цены пока нет",
          text: "Техник не указал цену. Её можно ввести при одобрении или позже.",
        },
        {
          label: "Не выставляется",
          text: "Запчасть ставится бесплатно для клиента и в акт не попадает.",
        },
        {
          label: "Нужна цена",
          text: "В блоке «Ожидают Цену»: запчасть одобрена, но без цены её нельзя выставить клиенту.",
        },
      ],
      mistakes: [
        {
          problem:
            "Нет кнопок «Одобрить» и «Отклонить», а вверху написано, что вы только видите запчасти.",
          fix: "Одобряют запчасти только руководитель обслуживания и главный администратор.",
        },
        {
          problem: "В форме одобрения нет «Заказать Через Снабжение».",
          fix: "У вас нет права создавать заявки на закупку. Одобрите запчасть, а заказ попросите оформить снабжение.",
        },
        {
          problem: "Сообщение «Деталь уже утверждена или отклонена».",
          fix: "Её уже обработал кто-то другой. Обновите страницу.",
        },
      ],
    },
    ro: {
      title: "Piese De Aprobat",
      captions: ["Lista pieselor cerute de tehnicieni, cu butoanele „Aprobă” și „Respinge”."],
      purpose:
        "Aici se adună piesele cerute de tehnicieni de pe telefon sau prin Telegram. Șeful deservirii aprobă sau respinge fiecare piesă și, la nevoie, o trimite direct la aprovizionare pentru cumpărare. O piesă aprobată care se facturează intră în actul lunii în care a fost instalată. Piesele au TVA 20 % în orice clădire, rezidențială sau comercială.",
      access: [
        "O văd toți cei care au acces la secțiunea Deservire: șeful deservirii, tehnicienii, contabilitatea, conducerea, montajul și Administratorul Global.",
        "Aprobarea și respingerea pieselor sunt doar pentru șeful deservirii și Administratorul Global. Ceilalți văd fereastra doar pentru citire.",
        "Trimiterea piesei la aprovizionare la aprobare o poate face cine are dreptul să creeze cereri de achiziție (șeful deservirii, Administratorul Global).",
        "Prețul unei piese aprobate fără preț îl stabilește contabilitatea (cine generează actele), în blocul „Așteaptă Preț”.",
      ],
      screen: [
        {
          label: "Piese de aprobat",
          text: "Titlul ferestrei. Sub el, amintirea: piesele aprobate facturabile intră în actul lunii în care au fost instalate sau, dacă luna e deja închisă, în actul lunii curente.",
        },
        {
          label: "Rândul piesei",
          text: "Codul ascensorului (link spre fișa din Registru), adresa și clientul; numele piesei, codul ei, cantitatea și data instalării; prețul unitar sau „Fără preț încă”; eticheta „Nu se facturează” pentru o piesă care nu se facturează clientului (garanție, inclusă în abonament); și când a fost cerută. Cele mai vechi sus.",
        },
        {
          label: "Aprobă / Respinge",
          text: "„Aprobă” deschide formularul de aprobare, cu prețul și comanda prin aprovizionare. „Respinge” cere un motiv: cererea tehnicianului rămâne în istoric ca respinsă.",
        },
      ],
      howTo: [
        {
          title: "Cum aprobați o piesă",
          steps: [
            "Deschideți Deservire → Piese De Aprobat și găsiți piesa.",
            "Apăsați „Aprobă”.",
            "Completați „Preț unitar (fără TVA)” în lei. Dacă prețul nu se știe încă, lăsați câmpul gol: contabilul îl stabilește înainte de închiderea lunii.",
            "Dacă piesa trebuie cumpărată, lăsați bifat „Comandă Prin Aprovizionare”, alegeți „Cumpărător” și, dacă vreți, adăugați „Link spre produs” și „Fotografii sau fișiere suplimentare”.",
            "Salvați. Piesa iese din listă; la comandă apare o cerere de achiziție la aprovizionare.",
          ],
          note: "O piesă facturabilă cu preț se facturează în luna instalării sau, dacă aceasta e deja închisă, în luna curentă.",
        },
        {
          title: "Cum respingeți o cerere",
          steps: [
            "Apăsați „Respinge” în rândul piesei.",
            "Scrieți motivul (de exemplu, „deja comandată”) și confirmați.",
          ],
        },
        {
          title: "Cum stabilește contabilul prețul",
          steps: [
            "Deschideți fereastra și coborâți la blocul „Așteaptă Preț”: acolo sunt piesele aprobate facturabile fără preț, cu eticheta „Necesită preț”.",
            "Apăsați „Stabilește prețul”, introduceți prețul unitar fără TVA și salvați.",
          ],
          note: "Prețul se stabilește o singură dată. Mai târziu se poate schimba doar printr-o corectare a actului.",
        },
      ],
      statuses: [
        {
          label: "Fără preț încă",
          text: "Tehnicianul nu a dat un preț. Îl puteți introduce la aprobare sau mai târziu.",
        },
        {
          label: "Nu se facturează",
          text: "Piesa se montează gratuit pentru client și nu intră în act.",
        },
        {
          label: "Necesită preț",
          text: "În blocul „Așteaptă Preț”: piesa e aprobată, dar fără preț nu se poate factura clientului.",
        },
      ],
      mistakes: [
        {
          problem:
            "Lipsesc butoanele „Aprobă” și „Respinge”, iar sus scrie că doar puteți vedea piesele.",
          fix: "Piesele le aprobă doar șeful deservirii și Administratorul Global.",
        },
        {
          problem: "În formularul de aprobare lipsește „Comandă Prin Aprovizionare”.",
          fix: "Nu aveți dreptul să creați cereri de achiziție. Aprobați piesa și rugați aprovizionarea să facă comanda.",
        },
        {
          problem: "Mesajul „Piesa a fost deja aprobată sau respinsă”.",
          fix: "A rezolvat-o deja altcineva. Reîncărcați pagina.",
        },
      ],
    },
    en: {
      title: "Parts To Approve",
      captions: [
        "The list of parts technicians requested, with the “Approve” and “Reject” buttons.",
      ],
      purpose:
        "Here are the spare parts technicians requested from the phone or through Telegram. The Head of Servicing approves or rejects each one and, when it has to be bought, sends it straight to procurement. An approved billable part goes on the statement for the month it was installed. Parts carry 20 % VAT in every building, residential or commercial.",
      access: [
        "Everyone with access to Servicing sees it: the Head of Servicing, technicians, Accounting, Management, Installation and the Global Admin.",
        "Only the Head of Servicing and the Global Admin may approve and reject parts. Everyone else sees the window read-only.",
        "Sending the part to procurement on approval needs the right to create purchase requests (the Head of Servicing, the Global Admin).",
        "Accounting (whoever generates statements) sets the price of a part approved without one, in the “Awaiting Price” block.",
      ],
      screen: [
        {
          label: "Parts to approve",
          text: "The window's title. Under it, a reminder: approved billable parts go on the statement for the month they were installed, or the current month's if that one is closed.",
        },
        {
          label: "Part row",
          text: "The elevator code (a link to its Register card), address and client; the part's name, code, quantity and install date; the unit price or “No price yet”; the “Not billed” badge for a part the client doesn't pay for (warranty, covered by the fee); and when it was requested. Oldest first.",
        },
        {
          label: "Approve / Reject",
          text: "“Approve” opens the approval form, with the price and the order through procurement. “Reject” asks for a reason: the technician's request stays in the history as rejected.",
        },
      ],
      howTo: [
        {
          title: "How to approve a part",
          steps: [
            "Open Servicing → Parts To Approve and find the part.",
            "Click “Approve”.",
            "Fill in “Unit price (without VAT)” in lei. If the price isn't known yet, leave it empty: the accountant sets it before the month closes.",
            "If the part has to be bought, keep “Order Through Procurement” ticked, choose the “Buyer”, and add a “Link to the item” and “Extra photos or files” if you want.",
            "Save. The part leaves the list; with an order, a purchase request appears in procurement.",
          ],
          note: "A billable part with a price bills in its install month or, when that month is already closed, in the current month.",
        },
        {
          title: "How to reject a request",
          steps: [
            "Click “Reject” on the part's row.",
            "Write the reason (for example, “already ordered”) and confirm.",
          ],
        },
        {
          title: "How the accountant sets a price",
          steps: [
            "Open the window and scroll to the “Awaiting Price” block: approved billable parts with no price, marked “Price needed”.",
            "Click “Set price”, enter the unit price without VAT and save.",
          ],
          note: "The price is set once. Later it changes only through a statement correction.",
        },
      ],
      statuses: [
        {
          label: "No price yet",
          text: "The technician gave no price. Enter it on approval or later.",
        },
        {
          label: "Not billed",
          text: "The part is free for the client and stays off the statement.",
        },
        {
          label: "Price needed",
          text: "In the “Awaiting Price” block: the part is approved, but without a price it can't be billed.",
        },
      ],
      mistakes: [
        {
          problem:
            "There are no “Approve” and “Reject” buttons, and a note at the top says you can only see the parts.",
          fix: "Only the Head of Servicing and the Global Admin approve parts.",
        },
        {
          problem: "The approval form has no “Order Through Procurement”.",
          fix: "You may not create purchase requests. Approve the part and ask Procurement to place the order.",
        },
        {
          problem: "The message “This part was already approved or rejected”.",
          fix: "Someone else handled it already. Reload the page.",
        },
      ],
    },
  },
};
