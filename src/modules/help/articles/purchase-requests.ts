import type { HelpArticle } from "../engine/article";

/** Procurement > Purchase Requests: what to buy, ordering and receiving goods (M4 phase 7, ADR-058). */
export const purchaseRequests: HelpArticle = {
  id: "purchase-requests",
  section: "projects",
  routes: ["/procurement/requests", "/procurement/requests/[id]"],
  permissions: ["procurement.read"],
  related: ["projects", "parts", "tasks"],
  screenshots: ["list", "request", "new"],
  guides: [
    {
      id: "new-purchase-request",
      howTo: 0,
      permissions: ["procurement.request.create"],
      steps: [
        { textStep: 0, page: "/procurement/requests", target: "requests.new" },
        { textStep: 1, page: "/procurement/requests", target: "purchase-request.lines" },
        { textStep: 2, page: "/procurement/requests", target: "purchase-request.neededBy" },
        { textStep: 3, page: "/procurement/requests", target: "purchase-request.submit" },
      ],
    },
    {
      id: "order-purchase",
      howTo: 1,
      permissions: ["procurement.manage"],
      steps: [
        { textStep: 0, page: "/procurement/requests", target: "requests.tab.new" },
        { textStep: 0, page: "/procurement/requests", target: "table.procurement-requests-new" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "requests.order" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "request-order.supplierId" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "request-order.orderReference" },
        { textStep: 2, page: "/procurement/requests/[id]", target: "request-order.submit" },
      ],
    },
    {
      id: "receive-goods",
      howTo: 2,
      permissions: ["procurement.manage"],
      steps: [
        { textStep: 0, page: "/procurement/requests", target: "requests.tab.ordered" },
        {
          textStep: 0,
          page: "/procurement/requests",
          target: "table.procurement-requests-ordered",
        },
        { textStep: 0, page: "/procurement/requests/[id]", target: "requests.receive" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "request-receive.lines" },
        { textStep: 2, page: "/procurement/requests/[id]", target: "request-receive.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Заявки На Закупку",
      captions: [
        "Заявки на закупку на вкладке «Заказанные»: для чего, позиции, поставщик, кто запросил и статус.",
        "Страница заявки: кнопки снабжения сверху, подробности и список позиций с полученным количеством.",
        "Форма «Новая Заявка»: позиции, срок, закупщик и примечание.",
      ],
      purpose:
        "Здесь собираются все материалы и запчасти, которые нужно купить: для этапов проектов, для обслуживания лифтов и для офиса. Снабжение отмечает заказ у поставщика и приём товара, а тот, кто запросил, видит, когда товар пришёл.",
      access: [
        "Видят снабжение, руководство, бухгалтерия, руководитель обслуживания, руководители проектов, монтаж, начальник монтажа и администраторы.",
        "Создавать заявки могут все из них, кроме бухгалтерии.",
        "Отмечать заказ, принимать товар, менять закупщика и отменять любую заявку могут Закупки, Администратор и Главный Администратор.",
        "Автор может сам отменить свою заявку, пока она «Новая».",
      ],
      screen: [
        {
          label: "Новая Заявка",
          text: "Открывает форму заявки для офиса. Материалы для проекта запрашивают на странице проекта, кнопкой «Запросить Материалы».",
        },
        {
          label: "Новые / Заказанные / Полученные / Отменённые",
          text: "Вкладки по статусу. В «Заказанных» видны и частично полученные заявки.",
        },
        {
          label: "Строка заявки",
          text: "Номер, «Для» (Проект, Сервис с лифтом или Офис), позиции, поставщик, кто запросил, «Нужно К» и статус. Нажмите, чтобы открыть заявку.",
        },
        {
          label: "Отметить Заказанной / Принять Товар",
          text: "Кнопки снабжения вверху страницы заявки. Рядом «Сменить Закупщика» и «Отменить Заявку», когда они доступны.",
        },
        {
          label: "Подробности",
          text: "Для чего заявка, кто запросил, закупщик, даты запроса, «Нужно К», поставщик, номер заказа, «Заказано» и «Ожидается», а также примечание, ссылка на товар и причина отмены.",
        },
        {
          label: "Позиции",
          text: "Каждая позиция с кодом, заказанным количеством и сколько уже получено.",
        },
        {
          label: "Форма заявки",
          text: "Позиции (наименование, код, количество, единица; «Добавить Позицию» для следующей), «Нужно К», «Закупщик» и «Примечание».",
        },
      ],
      howTo: [
        {
          title: "Как запросить покупку",
          steps: [
            "Нажмите «Новая Заявка».",
            "Добавьте позиции: наименование, при желании код, количество и единицу.",
            "Укажите, к какому дню нужно, и при желании выберите закупщика: он получит задачу в «Обзор > Задачи».",
            "Отправьте. Когда товар примут, вы получите уведомление.",
          ],
        },
        {
          title: "Как отметить заказ у поставщика",
          steps: [
            "Откройте заявку на вкладке «Новые».",
            "Нажмите «Отметить Заказанной», выберите поставщика, впишите номер заказа и ожидаемую дату.",
            "Подтвердите. После этого позиции изменить нельзя.",
          ],
        },
        {
          title: "Как принять товар",
          steps: [
            "Откройте заявку на вкладке «Заказанные» и нажмите «Принять Товар».",
            "У каждой позиции введите, сколько пришло сейчас; для позиций, которые не пришли, оставьте 0.",
            "Сохраните. Если пришло не всё, заявка станет «Получена Частично» и ждёт остатка.",
          ],
          note: "Получить больше заказанного нельзя. Когда пришло всё, заявка становится «Получена», а задача закупщика закрывается.",
        },
      ],
      statuses: [
        { label: "Новая", text: "Заявка отправлена, у поставщика ещё не заказана." },
        { label: "Заказана", text: "Заказ сделан, товар ожидается." },
        { label: "Получена Частично", text: "Часть товара пришла, остаток ещё ждут." },
        { label: "Получена", text: "Все позиции получены полностью." },
        { label: "Отменена", text: "Заявка отменена; причину видит тот, кто запросил." },
      ],
      mistakes: [
        {
          problem: "Нет кнопки «Отменить Заявку».",
          fix: "Заявку можно отменить только пока она «Новая» или «Заказана», а автор может отменить только свою «Новую». Если часть товара уже пришла, отмена невозможна.",
        },
        {
          problem: "Нужно поменять позиции в заказанной заявке.",
          fix: "После заказа позиции не меняются. Отмените заявку с причиной и создайте новую.",
        },
      ],
    },
    ro: {
      title: "Cereri De Achiziție",
      captions: [
        "Cererile de achiziție în fila „Comandate”: pentru ce, poziții, furnizor, cine a cerut și starea.",
        "Pagina cererii: butoanele aprovizionării sus, detaliile și lista pozițiilor cu cantitatea recepționată.",
        "Formularul „Cerere Nouă”: pozițiile, termenul, cumpărătorul și nota.",
      ],
      purpose:
        "Aici se adună toate materialele și piesele de cumpărat: pentru etapele proiectelor, pentru deservirea ascensoarelor și pentru oficiu. Aprovizionarea marchează comanda la furnizor și recepția bunurilor, iar cel care a cerut vede când au sosit.",
      access: [
        "Văd achizițiile, conducerea, contabilitatea, șeful de deservire, managerii de proiect, montajul, șeful de montaj și administratorii.",
        "Pot crea cereri toți aceștia, în afară de contabilitate.",
        "Marchează comanda, recepționează bunurile, schimbă cumpărătorul și anulează orice cerere: Achiziții, Administrator și Administrator Global.",
        "Autorul își poate anula singur cererea cât timp e „Nouă”.",
      ],
      screen: [
        {
          label: "Cerere Nouă",
          text: "Deschide formularul unei cereri pentru oficiu. Materialele pentru un proiect se cer pe pagina proiectului, cu butonul „Cere Materiale”.",
        },
        {
          label: "Noi / Comandate / Recepționate / Anulate",
          text: "File după stare. În „Comandate” se văd și cererile recepționate parțial.",
        },
        {
          label: "Rândul cererii",
          text: "Numărul, „Pentru” (Proiect, Deservire cu ascensorul sau Oficiu), pozițiile, furnizorul, cine a cerut, „Necesar Până La” și starea. Apăsați ca să deschideți cererea.",
        },
        {
          label: "Marchează Comandat / Recepționează Bunuri",
          text: "Butoanele aprovizionării sus pe pagina cererii. Alături sunt „Schimbă Cumpărătorul” și „Anulează Cererea”, când se pot folosi.",
        },
        {
          label: "Detalii",
          text: "Pentru ce e cererea, cine a cerut, cumpărătorul, data cererii, „Necesar Până La”, furnizorul, referința comenzii, „Comandat Pe” și „Așteptat Pe”, plus nota, linkul spre produs și motivul anulării.",
        },
        {
          label: "Poziții",
          text: "Fiecare poziție cu codul, cantitatea comandată și cât s-a recepționat deja.",
        },
        {
          label: "Formularul cererii",
          text: "Pozițiile (denumire, cod, cantitate, unitate; „Adaugă Poziție” pentru următoarea), „Necesar Până La”, „Cumpărător” și „Notă”.",
        },
      ],
      howTo: [
        {
          title: "Cum cereți o achiziție",
          steps: [
            "Apăsați „Cerere Nouă”.",
            "Adăugați pozițiile: denumirea, la dorință codul, cantitatea și unitatea.",
            "Indicați până când e nevoie și, la dorință, alegeți cumpărătorul: el primește o sarcină în „Prezentare > Sarcini”.",
            "Trimiteți. Când bunurile sunt recepționate, primiți o notificare.",
          ],
        },
        {
          title: "Cum marcați comanda la furnizor",
          steps: [
            "Deschideți cererea din fila „Noi”.",
            "Apăsați „Marchează Comandat”, alegeți furnizorul, scrieți referința comenzii și data așteptată.",
            "Confirmați. După aceasta pozițiile nu se mai pot schimba.",
          ],
        },
        {
          title: "Cum recepționați bunurile",
          steps: [
            "Deschideți cererea din fila „Comandate” și apăsați „Recepționează Bunuri”.",
            "La fiecare poziție introduceți cât a sosit acum; pentru cele care nu au venit lăsați 0.",
            "Salvați. Dacă n-a sosit tot, cererea devine „Recepționată Parțial” și așteaptă restul.",
          ],
          note: "Nu se poate recepționa mai mult decât s-a comandat. Când a sosit tot, cererea devine „Recepționată”, iar sarcina cumpărătorului se închide.",
        },
      ],
      statuses: [
        { label: "Nouă", text: "Cererea e trimisă, dar încă nu e comandată la furnizor." },
        { label: "Comandată", text: "Comanda e făcută, bunurile sunt așteptate." },
        { label: "Recepționată Parțial", text: "O parte a sosit, restul e încă așteptat." },
        { label: "Recepționată", text: "Toate pozițiile au fost recepționate integral." },
        { label: "Anulată", text: "Cererea e anulată; motivul îl vede cel care a cerut." },
      ],
      mistakes: [
        {
          problem: "Lipsește butonul „Anulează Cererea”.",
          fix: "O cerere se poate anula doar cât e „Nouă” sau „Comandată”, iar autorul își poate anula doar cererea sa „Nouă”. Dacă a sosit deja ceva, anularea nu mai e posibilă.",
        },
        {
          problem: "Trebuie schimbate pozițiile unei cereri comandate.",
          fix: "După comandă pozițiile nu se schimbă. Anulați cererea cu un motiv și creați una nouă.",
        },
      ],
    },
    en: {
      title: "Purchase Requests",
      captions: [
        "Purchase requests on the Ordered tab: what for, items, supplier, who asked and the status.",
        "A request's page: Procurement's buttons at the top, the details and the items with what has been received.",
        "The New Request form: items, needed-by day, buyer and note.",
      ],
      purpose:
        "Here are all the materials and spare parts to buy: for project stages, for elevator servicing and for the office. Procurement records the order with the supplier and the goods received, and whoever asked sees when the goods arrived.",
      access: [
        "Procurement, Management, Accounting, the Head Of Servicing, Project Managers, Installation, the Head Of Installation and administrators see it.",
        "All of them except Accounting may create requests.",
        "Marking a request ordered, receiving goods, changing the buyer and cancelling any request: Procurement, Administrator and Global Admin.",
        "The person who asked may cancel their own request while it is New.",
      ],
      screen: [
        {
          label: "New Request",
          text: "Opens the form for an office request. Materials for a project are asked for on the project's page, with Request Materials.",
        },
        {
          label: "New / Ordered / Received / Cancelled",
          text: "Tabs by status. Ordered also shows the partly received requests.",
        },
        {
          label: "Request row",
          text: "Number, For (a Project, Servicing with the elevator, or Office), Items, Supplier, Requested By, Needed By and Status. Click to open the request.",
        },
        {
          label: "Mark Ordered / Receive Goods",
          text: "Procurement's buttons at the top of a request. Next to them, Change Buyer and Cancel Request when they apply.",
        },
        {
          label: "Details",
          text: "What the request is for, who asked, the buyer, Requested On, Needed By, the supplier, the order reference, Ordered On and Expected On, plus the note, the link to the item and the cancel reason.",
        },
        {
          label: "Items",
          text: "Each item with its code, the quantity ordered and how much has been received.",
        },
        {
          label: "Request form",
          text: "The items (name, code, quantity, unit; Add Item for another), Needed By, Buyer and Note.",
        },
      ],
      howTo: [
        {
          title: "How to ask for a purchase",
          steps: [
            "Click “New Request”.",
            "Add the items: the name, optionally the code, the quantity and the unit.",
            "Set when it is needed and optionally pick the buyer: they get a task in Overview > Tasks.",
            "Send. When the goods are received, you get a notification.",
          ],
        },
        {
          title: "How to record the order with the supplier",
          steps: [
            "Open the request from the New tab.",
            "Click “Mark Ordered”, pick the supplier, type the order reference and the expected day.",
            "Confirm. After this the items can't change.",
          ],
        },
        {
          title: "How to receive goods",
          steps: [
            "Open the request from the Ordered tab and click “Receive Goods”.",
            "For each item, enter what arrived now; leave 0 for items that did not come.",
            "Save. If not everything came, the request becomes Partly Received and waits for the rest.",
          ],
          note: "You can't receive more than was ordered. When everything has arrived the request becomes Received and the buyer's task closes.",
        },
      ],
      statuses: [
        { label: "New", text: "The request is sent but not yet ordered from a supplier." },
        { label: "Ordered", text: "The order is placed and the goods are expected." },
        { label: "Partly Received", text: "Some goods arrived; the rest is still expected." },
        { label: "Received", text: "Every item has been received in full." },
        { label: "Cancelled", text: "The request is cancelled; whoever asked sees the reason." },
      ],
      mistakes: [
        {
          problem: "There is no Cancel Request button.",
          fix: "A request can be cancelled only while it is New or Ordered, and the person who asked may cancel only their own New request. Once some goods have arrived it can't be cancelled.",
        },
        {
          problem: "The items of an ordered request need to change.",
          fix: "Items can't change after ordering. Cancel the request with a reason and create a new one.",
        },
      ],
    },
  },
};
