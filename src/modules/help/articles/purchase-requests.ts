import type { HelpArticle } from "../engine/article";

/** Procurement > Purchase Requests: what to buy, ordering and receiving goods (M4 phase 7, ADR-058). */
export const purchaseRequests: HelpArticle = {
  id: "purchase-requests",
  section: "projects",
  routes: ["/procurement/requests", "/procurement/requests/[id]"],
  permissions: ["procurement.read"],
  related: ["savings", "projects", "parts", "tasks"],
  screenshots: ["list", "request", "new", "quotes", "safety", "search", "write", "answer"],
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
    {
      id: "add-quote",
      howTo: 3,
      permissions: ["procurement.manage", "procurement.quote.read"],
      steps: [
        { textStep: 0, page: "/procurement/requests", target: "requests.tab.new" },
        { textStep: 0, page: "/procurement/requests", target: "table.procurement-requests-new" },
        { textStep: 0, page: "/procurement/requests/[id]", target: "quotes.add" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "purchase-quote.sellerName" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "purchase-quote.fxRate" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "purchase-quote.lines" },
        { textStep: 2, page: "/procurement/requests/[id]", target: "purchase-quote.toBorder" },
        { textStep: 2, page: "/procurement/requests/[id]", target: "purchase-quote.submit" },
      ],
    },
    {
      id: "find-prices",
      howTo: 5,
      permissions: ["procurement.manage", "procurement.quote.read", "procurement.sourcing.use"],
      steps: [
        { textStep: 0, page: "/procurement/requests", target: "requests.tab.new" },
        { textStep: 0, page: "/procurement/requests", target: "table.procurement-requests-new" },
        { textStep: 0, page: "/procurement/requests/[id]", target: "quotes.search" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "part-search.partNumber" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "part-search.submit" },
        { textStep: 2, page: "/procurement/requests/[id]", target: "part-search.results" },
      ],
    },
    {
      id: "write-request",
      howTo: 6,
      permissions: ["procurement.manage", "procurement.quote.read"],
      steps: [
        { textStep: 0, page: "/procurement/requests", target: "requests.tab.new" },
        { textStep: 0, page: "/procurement/requests", target: "table.procurement-requests-new" },
        { textStep: 0, page: "/procurement/requests/[id]", target: "quotes.write" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "supplier-request.language" },
        { textStep: 2, page: "/procurement/requests/[id]", target: "supplier-request.copy" },
      ],
    },
    {
      id: "paste-answer",
      howTo: 7,
      permissions: ["procurement.manage", "procurement.quote.read", "procurement.sourcing.use"],
      steps: [
        { textStep: 0, page: "/procurement/requests", target: "requests.tab.new" },
        { textStep: 0, page: "/procurement/requests", target: "table.procurement-requests-new" },
        { textStep: 0, page: "/procurement/requests/[id]", target: "quotes.paste" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "supplier-answer.answer" },
        { textStep: 1, page: "/procurement/requests/[id]", target: "supplier-answer.submit" },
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
        "Карточка «Предложения и Цены»: цена с доставкой в леях, что ещё неизвестно и какое предложение выбрано.",
        "Карточка «Детали Безопасности»: чем является каждая деталь и есть ли декларация.",
        "Найденное в интернете: точный номер отдельно от замен, цена и ссылка на страницу.",
        "Окно «Написать Запрос»: язык, готовый текст для поставщика и кнопка «Скопировать Текст».",
        "Окно «Вставить Ответ»: сюда вставляют ответ поставщика.",
      ],
      purpose:
        "Здесь собираются все материалы и запчасти, которые нужно купить: для этапов проектов, для обслуживания лифтов и для офиса. Снабжение отмечает заказ у поставщика и приём товара, а тот, кто запросил, видит, когда товар пришёл.",
      access: [
        "Видят снабжение, руководство, бухгалтерия, руководитель обслуживания, руководители проектов, монтаж, начальник монтажа и администраторы.",
        "Создавать заявки могут все из них, кроме бухгалтерии.",
        "Отмечать заказ, принимать товар, менять закупщика и отменять любую заявку могут Закупки, Администратор и Главный Администратор.",
        "Автор может сам отменить свою заявку, пока она «Новая».",
        "«Предложения и Цены» видят Закупки, Бухгалтерия, Руководство и администраторы. Добавляют и выбирают предложения Закупки и администраторы. «Ставки Импорта» меняют Бухгалтерия и администраторы.",
        "Декларации на детали безопасности открывают все, кто видит заявку. Добавляют и убирают их Закупки и администраторы.",
        "«Найти Цены» и «Вставить Ответ» пока есть только у Главного Администратора; право можно дать роли в «Роли». «Написать Запрос» есть у всех, кто добавляет предложения.",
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
        {
          label: "Предложения и Цены",
          text: "Предложения поставщиков по этой заявке: продавец, цена с доставкой в леях (с доставкой, таможней и НДС), цена без НДС, что пока неизвестно и срок. «Расчёт» показывает, из чего складывается цена. После заказа здесь же «Сумма Оплаты». «Покупали Раньше» показывает последние заказы с тем же кодом детали: дату, поставщика и цену за единицу.",
        },
        {
          label: "Детали Безопасности",
          text: "Появляется, когда в заявке есть замок двери, ограничитель скорости, ловители, буфер или другая деталь безопасности. Показывает, что это за деталь и есть ли декларация соответствия ЕС. У каждой позиции можно ответить на вопрос «Деталь Безопасности?».",
        },
        {
          label: "Найдено В Интернете",
          text: "Открывается кнопкой «Найти Цены» или «Открыть» у прошлого поиска. Предложения разделены на «Точный Номер», «Совместимая Или Копия» и «Не Уверены»: цена, как она написана на странице, минимальный заказ, продавец и ссылка. Хранится 30 дней.",
        },
        {
          label: "Написать Запрос",
          text: "Готовое письмо поставщику на английском, китайском или русском: детали с номерами и количеством, вопросы о цене, минимальном заказе, доставке и сроке, а для детали безопасности и о декларации. CRM его не отправляет.",
        },
        {
          label: "Вставить Ответ",
          text: "Ответ поставщика на любом языке превращается в черновик предложения. Телефоны, email и банковские реквизиты из текста убираются.",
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
        {
          title: "Как сравнить предложения поставщиков",
          steps: [
            "Откройте новую заявку и в карточке «Предложения и Цены» нажмите «Добавить Предложение».",
            "Укажите поставщика или продавца, валюту (пустой курс берёт курс Национального банка на выбранный день), затем цену каждой позиции и сколько купить.",
            "Впишите доставку до границы и остальные расходы, которые знаете, и сохраните.",
            "Добавьте остальные предложения, сравните «Цену С Доставкой» и у лучшего нажмите «Выбрать». «Отметить Заказанной» возьмёт поставщика из него.",
          ],
          note: "Пустое поле значит «неизвестно»: цена тогда показана как «от», и предложение не отмечается самым дешёвым. Пошлину и таможенный сбор один раз вписывают в «Ставки Импорта».",
        },
        {
          title: "Как заказать деталь безопасности",
          steps: [
            "Откройте новую заявку и найдите карточку «Детали Безопасности».",
            "У позиции с пометкой «Нужен Ответ» выберите, что это за деталь, или «Не Деталь Безопасности».",
            "Попросите у поставщика декларацию соответствия ЕС и загрузите её кнопкой «Добавить Декларацию».",
            "Когда у всех деталей безопасности есть декларация, нажмите «Отметить Заказанной».",
          ],
          note: "CRM узнаёт детали безопасности по названию. Если она не узнала деталь, всё равно укажите, что это. Декларацию видят все, кто видит заявку, поэтому не загружайте файл с ценами.",
        },
        {
          title: "Как найти цены на деталь в интернете",
          steps: [
            "Откройте новую заявку и в карточке «Предложения и Цены» нажмите «Найти Цены».",
            "Проверьте номер детали, при желании добавьте марку, модель и уточнения и нажмите «Искать». Без номера нужны и марка, и модель.",
            "Через минуту-две появятся предложения. Окно можно закрыть: результат останется в карточке. Откройте ссылку и сверьте номер, цену и состояние.",
            "У подходящего нажмите «Добавить В Сравнение», впишите цену и доставку, которые подтвердил продавец, и сохраните.",
          ],
          note: "CRM ничего не заказывает и не пишет продавцам. Наружу уходят только поля этой формы, поэтому не пишите в них клиентов и адреса. На человека не больше 20 поисков в день; тот же номер в течение 7 дней показывает прошлый результат, «Искать Заново» ищет ещё раз.",
        },
        {
          title: "Как написать запрос поставщику",
          steps: [
            "Откройте новую заявку и в карточке «Предложения и Цены» нажмите «Написать Запрос».",
            "Выберите язык, прочитайте текст и поправьте, что нужно.",
            "Нажмите «Скопировать Текст» и отправьте его поставщикам: на Alibaba, в WhatsApp, WeChat или по email.",
          ],
          note: "Названия деталей остаются как в заявке, поэтому для поставщика из Китая впишите рядом английское название. Проверьте, что в тексте нет клиентов и адресов.",
        },
        {
          title: "Как перенести ответ поставщика в сравнение",
          steps: [
            "В той же заявке в карточке «Предложения и Цены» нажмите «Вставить Ответ».",
            "Вставьте ответ одного поставщика целиком и нажмите «Прочитать».",
            "Через несколько секунд откроется новое предложение. Сверьте каждую цифру с ответом: его слова записаны в «Примечание».",
            "Допишите страну, код товара и расходы, которых нет в ответе, и сохраните.",
          ],
          note: "Поле, которое в ответе неясно, остаётся пустым. Реквизиты для оплаты CRM не берёт: сверяйте их с поставщиком по телефону. На человека не больше 40 ответов в день, расход идёт в лимит поиска цен.",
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
        {
          problem: "Предложение нельзя изменить или убрать.",
          fix: "Пока оно выбрано, сначала нажмите «Отменить Выбор». После заказа предложения не меняются.",
        },
        {
          problem: "Заявку нельзя отметить заказанной: не хватает ответа или декларации.",
          fix: "Откройте карточку «Детали Безопасности»: ответьте, что это за деталь, и добавьте декларацию соответствия ЕС. Без декларации деталь безопасности заказать нельзя.",
        },
        {
          problem: "Поиск ничего не нашёл или не запускается.",
          fix: "Сверьте номер с самой деталью или добавьте марку и модель. Если израсходован лимит, его меняют в «Настройки», «ИИ-помощник».",
        },
      ],
    },
    ro: {
      title: "Cereri De Achiziție",
      captions: [
        "Cererile de achiziție în fila „Comandate”: pentru ce, poziții, furnizor, cine a cerut și starea.",
        "Pagina cererii: butoanele aprovizionării sus, detaliile și lista pozițiilor cu cantitatea recepționată.",
        "Formularul „Cerere Nouă”: pozițiile, termenul, cumpărătorul și nota.",
        "Cardul „Oferte și Prețuri”: costul cu livrare în lei, ce încă nu se știe și care ofertă e aleasă.",
        "Cardul „Piese De Siguranță”: ce este fiecare piesă și dacă are declarație.",
        "Găsit pe internet: codul exact separat de înlocuitori, prețul și linkul paginii.",
        "Fereastra „Scrie O Cerere”: limba, textul gata pentru furnizor și butonul „Copiază Textul”.",
        "Fereastra „Lipește Un Răspuns”: aici se lipește răspunsul furnizorului.",
      ],
      purpose:
        "Aici se adună toate materialele și piesele de cumpărat: pentru etapele proiectelor, pentru deservirea ascensoarelor și pentru oficiu. Aprovizionarea marchează comanda la furnizor și recepția bunurilor, iar cel care a cerut vede când au sosit.",
      access: [
        "Văd achizițiile, conducerea, contabilitatea, șeful de deservire, managerii de proiect, montajul, șeful de montaj și administratorii.",
        "Pot crea cereri toți aceștia, în afară de contabilitate.",
        "Marchează comanda, recepționează bunurile, schimbă cumpărătorul și anulează orice cerere: Achiziții, Administrator și Administrator Global.",
        "Autorul își poate anula singur cererea cât timp e „Nouă”.",
        "„Oferte și Prețuri” văd Achizițiile, Contabilitatea, Conducerea și administratorii. Adaugă și aleg oferte Achizițiile și administratorii. „Taxe De Import” le schimbă Contabilitatea și administratorii.",
        "Declarațiile pieselor de siguranță le deschid toți cei care văd cererea. Le adaugă și le elimină Achizițiile și administratorii.",
        "„Caută Prețuri” și „Lipește Un Răspuns” le are deocamdată doar Administratorul Global; dreptul se poate da unui rol în „Roluri”. „Scrie O Cerere” o au toți cei care adaugă oferte.",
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
        {
          label: "Oferte și Prețuri",
          text: "Ofertele furnizorilor pentru această cerere: vânzătorul, costul cu livrare în lei (cu livrare, vamă și TVA), costul fără TVA, ce încă nu se știe și termenul. „Detaliere” arată din ce se compune costul. După comandă, tot aici e „Suma Plătită”. „Cumpărat Anterior” arată ultimele comenzi cu același cod de piesă: data, furnizorul și prețul pe unitate.",
        },
        {
          label: "Piese De Siguranță",
          text: "Apare când cererea are o încuietoare de ușă, un limitator de viteză, paracăzătoare, un tampon sau altă piesă de siguranță. Arată ce piesă este și dacă are declarația UE de conformitate. La fiecare poziție se poate răspunde la întrebarea „Piesă De Siguranță?”.",
        },
        {
          label: "Găsit Pe Internet",
          text: "Se deschide cu „Caută Prețuri” sau cu „Deschide” la o căutare anterioară. Ofertele sunt împărțite în „Cod Exact”, „Compatibilă Sau Copie” și „Nesigur”: prețul așa cum e scris pe pagină, comanda minimă, vânzătorul și linkul. Se păstrează 30 de zile.",
        },
        {
          label: "Scrie O Cerere",
          text: "Un mesaj gata pentru furnizor în engleză, chineză sau rusă: piesele cu coduri și cantități, întrebări despre preț, comanda minimă, livrare și termen, iar la o piesă de siguranță și despre declarație. CRM nu îl trimite.",
        },
        {
          label: "Lipește Un Răspuns",
          text: "Răspunsul furnizorului, în orice limbă, devine ciorna unei oferte. Telefoanele, emailurile și datele bancare se scot din text.",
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
        {
          title: "Cum comparați ofertele furnizorilor",
          steps: [
            "Deschideți o cerere nouă și în cardul „Oferte și Prețuri” apăsați „Adaugă Ofertă”.",
            "Indicați furnizorul sau vânzătorul, valuta (un curs gol ia cursul Băncii Naționale din ziua aleasă), apoi prețul fiecărei poziții și cât cumpărați.",
            "Scrieți livrarea până la frontieră și celelalte costuri pe care le știți, apoi salvați.",
            "Adăugați celelalte oferte, comparați „Cost Cu Livrare” și la cea mai bună apăsați „Alege”. „Marchează Comandat” ia furnizorul din ea.",
          ],
          note: "Un câmp gol înseamnă „necunoscut”: costul apare atunci cu „de la”, iar oferta nu e marcată ca cea mai ieftină. Taxa vamală și cea pentru proceduri se scriu o singură dată în „Taxe De Import”.",
        },
        {
          title: "Cum comandați o piesă de siguranță",
          steps: [
            "Deschideți o cerere nouă și găsiți cardul „Piese De Siguranță”.",
            "La poziția cu „Necesită Răspuns” alegeți ce piesă este sau „Nu E Piesă De Siguranță”.",
            "Cereți furnizorului declarația UE de conformitate și încărcați-o cu „Adaugă Declarația”.",
            "Când toate piesele de siguranță au declarație, apăsați „Marchează Comandat”.",
          ],
          note: "CRM recunoaște piesele de siguranță după denumire. Dacă nu a recunoscut una, indicați totuși ce este. Declarația o văd toți cei care văd cererea, deci nu încărcați un fișier cu prețuri.",
        },
        {
          title: "Cum căutați pe internet prețul unei piese",
          steps: [
            "Deschideți o cerere nouă și în cardul „Oferte și Prețuri” apăsați „Caută Prețuri”.",
            "Verificați codul piesei, la dorință adăugați marca, modelul și detalii, apoi apăsați „Caută”. Fără cod sunt necesare și marca, și modelul.",
            "Într-un minut sau două apar ofertele. Puteți închide fereastra: rezultatul rămâne în card. Deschideți linkul și comparați codul, prețul și starea.",
            "La cea potrivită apăsați „Adaugă La Comparație”, scrieți prețul și livrarea confirmate de vânzător și salvați.",
          ],
          note: "CRM nu comandă nimic și nu scrie vânzătorilor. În afară pleacă doar câmpurile acestui formular, deci nu scrieți în ele clienți sau adrese. O persoană poate face cel mult 20 de căutări pe zi; același cod arată timp de 7 zile rezultatul anterior, iar „Caută Din Nou” caută încă o dată.",
        },
        {
          title: "Cum scrieți o cerere furnizorului",
          steps: [
            "Deschideți o cerere nouă și în cardul „Oferte și Prețuri” apăsați „Scrie O Cerere”.",
            "Alegeți limba, citiți textul și corectați ce trebuie.",
            "Apăsați „Copiază Textul” și trimiteți-l furnizorilor: pe Alibaba, în WhatsApp, WeChat sau prin email.",
          ],
          note: "Denumirile pieselor rămân ca în cerere, deci pentru un furnizor din China scrieți alături denumirea în engleză. Verificați să nu conțină clienți sau adrese.",
        },
        {
          title: "Cum treceți răspunsul furnizorului în comparație",
          steps: [
            "În aceeași cerere, în cardul „Oferte și Prețuri”, apăsați „Lipește Un Răspuns”.",
            "Lipiți întreg răspunsul unui singur furnizor și apăsați „Citește”.",
            "În câteva secunde se deschide o ofertă nouă. Comparați fiecare cifră cu răspunsul: cuvintele lui sunt în „Notă”.",
            "Completați țara, codul tarifar și costurile care lipsesc din răspuns, apoi salvați.",
          ],
          note: "Un câmp neclar în răspuns rămâne gol. Datele de plată CRM nu le preia: verificați-le cu furnizorul la telefon. O persoană poate lipi cel mult 40 de răspunsuri pe zi, iar costul intră în bugetul căutării de prețuri.",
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
        {
          problem: "O ofertă nu se poate edita sau elimina.",
          fix: "Cât e aleasă, apăsați mai întâi „Anulează Alegerea”. După comandă ofertele nu se mai schimbă.",
        },
        {
          problem: "Cererea nu se poate marca drept comandată: lipsește un răspuns sau declarația.",
          fix: "Deschideți cardul „Piese De Siguranță”: răspundeți ce piesă este și adăugați declarația UE de conformitate. Fără declarație o piesă de siguranță nu se poate comanda.",
        },
        {
          problem: "Căutarea nu găsește nimic sau nu pornește.",
          fix: "Comparați codul cu cel de pe piesă sau adăugați marca și modelul. Dacă bugetul s-a consumat, se schimbă în „Setări”, „Asistent AI”.",
        },
      ],
    },
    en: {
      title: "Purchase Requests",
      captions: [
        "Purchase requests on the Ordered tab: what for, items, supplier, who asked and the status.",
        "A request's page: Procurement's buttons at the top, the details and the items with what has been received.",
        "The New Request form: items, needed-by day, buyer and note.",
        "The Quotes and Prices card: the delivered cost in lei, what isn't known yet and which quote is chosen.",
        "The Safety Parts card: what each part is and whether it has a declaration.",
        "Found on the web: the exact number apart from replacements, the price and the page's link.",
        "The Write a Request window: the language, the text for the supplier and the Copy Text button.",
        "The Paste an Answer window: the supplier's answer goes here.",
      ],
      purpose:
        "Here are all the materials and spare parts to buy: for project stages, for elevator servicing and for the office. Procurement records the order with the supplier and the goods received, and whoever asked sees when the goods arrived.",
      access: [
        "Procurement, Management, Accounting, the Head Of Servicing, Project Managers, Installation, the Head Of Installation and administrators see it.",
        "All of them except Accounting may create requests.",
        "Marking a request ordered, receiving goods, changing the buyer and cancelling any request: Procurement, Administrator and Global Admin.",
        "The person who asked may cancel their own request while it is New.",
        "Quotes and Prices is seen by Procurement, Accounting, Management and administrators. Procurement and administrators add and choose quotes. Accounting and administrators change Import Rates.",
        "Everyone who sees the request can open the declarations of its safety parts. Procurement and administrators add and remove them.",
        "Find Prices and Paste an Answer are for now only for the Global Admin; the right can be given to a role in Roles. Everyone who adds quotes has Write a Request.",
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
        {
          label: "Quotes and Prices",
          text: "Suppliers' quotes for this request: the seller, the delivered cost in lei (with delivery, customs and VAT), the cost without VAT, what isn't known yet and the delivery time. Breakdown shows how the cost is made up. Once ordered, Amount Paid is here too. Bought Before shows the last orders with the same part code: the date, the supplier and the price per unit.",
        },
        {
          label: "Safety Parts",
          text: "Appears when the request holds a door lock, an overspeed governor, a safety gear, a buffer or another safety part. It shows what the part is and whether its EU declaration of conformity is there. Every item can be answered with “Safety Part?”.",
        },
        {
          label: "Found on the Web",
          text: "Opens with Find Prices, or with Open on an earlier search. Offers are split into Exact Number, Compatible or Copy and Not Sure: the price as the page writes it, the minimum order, the seller and the link. Kept for 30 days.",
        },
        {
          label: "Write a Request",
          text: "A ready message to a supplier in English, Chinese or Russian: the parts with their numbers and quantities, questions about the price, minimum order, delivery and time, and for a safety part the declaration too. The CRM doesn't send it.",
        },
        {
          label: "Paste an Answer",
          text: "A supplier's answer in any language becomes the draft of a quote. Phones, emails and bank details are taken out of the text.",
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
        {
          title: "How to compare suppliers' quotes",
          steps: [
            "Open a new request and click “Add Quote” in the Quotes and Prices card.",
            "Give the supplier or seller, the currency (an empty rate takes the National Bank's of the chosen day), then each item's price and how many to buy.",
            "Type the delivery to the border and the other costs you know, then save.",
            "Add the other quotes, compare Delivered Cost and click “Choose” on the best one. Mark Ordered takes the supplier from it.",
          ],
          note: "An empty field means “not known”: the cost then shows “from” and the quote is never marked cheapest. Customs duty and the procedure fee are typed once, in Import Rates.",
        },
        {
          title: "How to order a safety part",
          steps: [
            "Open a new request and find the Safety Parts card.",
            "On an item marked Needs an Answer, choose what the part is, or “Not a Safety Part”.",
            "Ask the supplier for the EU declaration of conformity and upload it with “Add Declaration”.",
            "Once every safety part has a declaration, click “Mark Ordered”.",
          ],
          note: "The CRM recognises safety parts by their name. If it missed one, still say what it is. Everyone who sees the request can open the declaration, so don't upload a file with prices.",
        },
        {
          title: "How to find a part's price on the web",
          steps: [
            "Open a new request and click “Find Prices” in the Quotes and Prices card.",
            "Check the part number, optionally add the make, model and details, and click “Search”. Without a number both the make and the model are needed.",
            "The offers appear in a minute or two. You can close the window: the result stays in the card. Open the link and compare the number, price and condition.",
            "On the right one click “Add to Comparison”, type the price and delivery the seller confirmed, and save.",
          ],
          note: "The CRM orders nothing and writes to no seller. Only the fields of this form are sent out, so don't type clients or addresses there. A person can make up to 20 searches a day; the same number shows the earlier result for 7 days, and “Search Again” looks once more.",
        },
        {
          title: "How to write a request to a supplier",
          steps: [
            "Open a new request and click “Write a Request” in the Quotes and Prices card.",
            "Choose the language, read the text and correct what you need.",
            "Click “Copy Text” and send it to suppliers: on Alibaba, in WhatsApp, WeChat or by email.",
          ],
          note: "Part names stay as they are in the request, so for a supplier in China write the English name next to them. Check that it names no client and no address.",
        },
        {
          title: "How to bring a supplier's answer into the comparison",
          steps: [
            "In the same request, click “Paste an Answer” in the Quotes and Prices card.",
            "Paste the whole answer of one supplier and click “Read”.",
            "A new quote opens in a few seconds. Compare every figure with the answer: its words are in the Note.",
            "Add the country, the tariff code and the costs the answer doesn't give, then save.",
          ],
          note: "A field that isn't clear in the answer stays empty. The CRM takes over no payment details: confirm them with the supplier by phone. A person can paste up to 40 answers a day, and the cost counts towards the price search budget.",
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
        {
          problem: "A quote can't be edited or removed.",
          fix: "While it is chosen, click Undo Choice first. Quotes don't change after the request is ordered.",
        },
        {
          problem: "The request can't be marked ordered: an answer or a declaration is missing.",
          fix: "Open the Safety Parts card: say what the part is and add its EU declaration of conformity. A safety part can't be ordered without one.",
        },
        {
          problem: "The search finds nothing or does not start.",
          fix: "Compare the number with the one on the part, or add the make and model. If the budget is spent, it is changed in Settings, AI Assistant.",
        },
      ],
    },
  },
};
