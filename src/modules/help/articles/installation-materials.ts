import type { HelpArticle } from "../engine/article";

/** Installation > Material Requests: purchase requests for projects only (CRM revision 2 PR G). */
export const installationMaterials: HelpArticle = {
  id: "installation-materials",
  section: "projects",
  routes: ["/installation/materials"],
  permissions: ["procurement.read"],
  related: ["purchase-requests", "projects", "installation-queries"],
  screenshots: ["list", "request"],
  text: {
    ru: {
      title: "Заявки На Материалы",
      captions: [
        "Заявки на материалы на вкладке «Заказанные»: проект, позиции, поставщик, кто запросил и статус.",
        "Страница заявки: подробности и позиции с тем, что уже получено.",
      ],
      purpose:
        "Здесь только заявки на закупку для проектов: что нужно бригаде монтажа и когда это прибудет. Это те же заявки, что в «Заявки На Закупку», без заявок сервиса и офиса.",
      access: [
        "Окно видят Начальник монтажа, Монтаж, Руководитель Проектов, Закупки, Руководство, Бухгалтерия, Руководитель Обслуживания, Администратор и Главный Администратор.",
        "Новую заявку здесь не создают: материалы для проекта запрашивают на странице проекта кнопкой «Запросить Материалы».",
        "Отмечать заказ у поставщика, принимать товар и отменять любую заявку могут Закупки, Администратор и Главный Администратор, на странице заявки.",
      ],
      screen: [
        {
          label: "Заявки На Материалы",
          text: "Заголовок окна. В списке только заявки, созданные для проектов.",
        },
        {
          label: "Новые / Заказанные / Полученные / Отменённые",
          text: "Вкладки по статусу. «Заказанные» показывает и частично полученные заявки.",
        },
        {
          label: "Строка заявки",
          text: "Номер, Для (Проект и его номер), Позиции, Поставщик, Запросил, Нужно К и Статус. Нажмите, чтобы открыть заявку.",
        },
        {
          label: "Подробности",
          text: "На странице заявки: для какого проекта, кто запросил, закупщик, даты заявки и «Нужно К», поставщик, номер заказа, даты заказа и ожидаемой поставки, заметка.",
        },
        {
          label: "Позиции",
          text: "Каждая позиция с кодом, заказанным количеством и тем, сколько уже получено.",
        },
      ],
      howTo: [
        {
          title: "Как запросить материалы для проекта",
          steps: [
            "Откройте проект и на вкладке «Задачи», под доской, в карточке «Заявки На Закупку» нажмите «Запросить Материалы».",
            "Добавьте позиции, укажите, к какому дню они нужны, и отправьте.",
            "Заявка появится здесь на вкладке «Новые».",
          ],
          note: "Сюда же попадает запчасть, о которой монтажник написал в Telegram, когда её подтверждают в «Запросы монтажа».",
        },
        {
          title: "Как узнать, когда придёт товар",
          steps: [
            "Откройте вкладку «Заказанные».",
            "Нажмите на заявку: в «Подробности» видны поставщик и ожидаемая дата, в «Позиции» видно, что уже получено.",
            "Когда товар принят, тот, кто запросил, получает уведомление.",
          ],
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
          problem: "Нет кнопки «Новая Заявка».",
          fix: "В этом окне её нет. Запросите материалы на странице проекта или создайте офисную заявку в «Снабжение» → «Заявки На Закупку».",
        },
        {
          problem: "Заявки на запчасти для лифтов нет в списке.",
          fix: "Здесь только заявки для проектов. Заявки сервиса и офиса смотрите в «Заявки На Закупку».",
        },
      ],
    },
    ro: {
      title: "Cereri De Materiale",
      captions: [
        "Cererile de materiale pe fila „Comandate”: proiectul, pozițiile, furnizorul, cine a cerut și starea.",
        "Pagina unei cereri: detaliile și pozițiile, cu ce s-a recepționat deja.",
      ],
      purpose:
        "Aici sunt doar cererile de achiziție pentru proiecte: ce are nevoie echipa de montaj și când sosește. Sunt aceleași cereri ca în Cereri De Achiziție, fără cele ale deservirii și ale oficiului.",
      access: [
        "Fereastra o văd Șef Montaj, Montaj, Manager De Proiect, Achiziții, Conducere, Contabilitate, Șef Deservire, Administrator și Administrator Global.",
        "Aici nu se creează cereri noi: materialele pentru un proiect se cer pe pagina proiectului, cu butonul „Cere Materiale”.",
        "Comanda la furnizor, recepția bunurilor și anularea oricărei cereri le fac Achiziții, Administrator și Administrator Global, pe pagina cererii.",
      ],
      screen: [
        {
          label: "Cereri De Materiale",
          text: "Titlul ferestrei. În listă sunt doar cererile făcute pentru proiecte.",
        },
        {
          label: "Noi / Comandate / Recepționate / Anulate",
          text: "File pe stări. „Comandate” arată și cererile recepționate parțial.",
        },
        {
          label: "Rândul cererii",
          text: "Număr, Pentru (Proiect și numărul lui), Poziții, Furnizor, Solicitat De, Necesar Până La și Stare. Apăsați pentru a deschide cererea.",
        },
        {
          label: "Detalii",
          text: "Pe pagina cererii: pentru ce proiect, cine a cerut, cumpărătorul, data cererii și „Necesar Până La”, furnizorul, referința comenzii, datele comenzii și ale livrării așteptate, nota.",
        },
        {
          label: "Poziții",
          text: "Fiecare poziție cu codul, cantitatea comandată și cât s-a recepționat deja.",
        },
      ],
      howTo: [
        {
          title: "Cum cereți materiale pentru un proiect",
          steps: [
            "Deschideți proiectul și, pe fila „Sarcini”, sub panou, în cardul „Cereri De Achiziție”, apăsați „Cere Materiale”.",
            "Adăugați pozițiile, indicați până când sunt necesare și trimiteți.",
            "Cererea apare aici, pe fila „Noi”.",
          ],
          note: "Tot aici ajunge piesa despre care montatorul a scris în Telegram, după ce e confirmată în Cereri Instalare.",
        },
        {
          title: "Cum aflați când sosesc bunurile",
          steps: [
            "Deschideți fila „Comandate”.",
            "Apăsați pe cerere: în „Detalii” se văd furnizorul și data așteptată, în „Poziții” se vede ce s-a recepționat.",
            "Când bunurile sunt recepționate, cel care a cerut primește o notificare.",
          ],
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
          problem: "Nu există butonul „Cerere Nouă”.",
          fix: "În această fereastră nu este. Cereți materiale pe pagina proiectului sau faceți o cerere de oficiu în Aprovizionare → Cereri De Achiziție.",
        },
        {
          problem: "O cerere de piese pentru un ascensor nu e în listă.",
          fix: "Aici sunt doar cererile pentru proiecte. Cererile deservirii și ale oficiului sunt în Cereri De Achiziție.",
        },
      ],
    },
    en: {
      title: "Material Requests",
      captions: [
        "Material requests on the Ordered tab: the project, items, supplier, who asked and the status.",
        "A request's page: the details and the items with what has been received.",
      ],
      purpose:
        "Only the purchase requests for projects: what the installation team needs and when it arrives. They are the same requests as in Purchase Requests, without the servicing and office ones.",
      access: [
        "The Head Of Installation, Installation, Project Managers, Procurement, Management, Accounting, the Head Of Servicing, Administrators and the Global Admin see it.",
        "No new request is made here: materials for a project are asked for on the project's page with “Request Materials”.",
        "Marking a request ordered, receiving goods and cancelling any request: Procurement, Administrator and Global Admin, on the request's page.",
      ],
      screen: [
        {
          label: "Material Requests",
          text: "The window's title. The list holds only requests made for projects.",
        },
        {
          label: "New / Ordered / Received / Cancelled",
          text: "Tabs by status. Ordered also shows the partly received requests.",
        },
        {
          label: "Request row",
          text: "Number, For (Project and its number), Items, Supplier, Requested By, Needed By and Status. Click to open the request.",
        },
        {
          label: "Details",
          text: "On the request's page: the project, who asked, the buyer, Requested On and Needed By, the supplier, the order reference, Ordered On and Expected On, and the note.",
        },
        {
          label: "Items",
          text: "Each item with its code, the quantity ordered and how much has been received.",
        },
      ],
      howTo: [
        {
          title: "How to ask for materials for a project",
          steps: [
            "Open the project and, on the Tasks tab below the board, in the Purchase Requests card, click “Request Materials”.",
            "Add the items, set when they are needed and send.",
            "The request shows here on the New tab.",
          ],
          note: "A part an installer wrote about in Telegram lands here too, once it is confirmed in Installation Queries.",
        },
        {
          title: "How to see when the goods arrive",
          steps: [
            "Open the Ordered tab.",
            "Click the request: Details shows the supplier and the expected day, Items shows what has been received.",
            "When the goods are received, whoever asked gets a notification.",
          ],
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
          problem: "There is no New Request button.",
          fix: "This window has none. Ask for materials on the project's page, or make an office request in Procurement > Purchase Requests.",
        },
        {
          problem: "A request for elevator spare parts is missing.",
          fix: "Only project requests are listed here. Servicing and office requests are in Purchase Requests.",
        },
      ],
    },
  },
};
