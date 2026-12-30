import type { HelpArticle } from "../engine/article";

/** Register > Elevators: the elevator list and one elevator's page (ADR-100). */
export const elevators: HelpArticle = {
  id: "elevators",
  section: "register",
  routes: ["/register/elevators", "/register/elevators/[id]"],
  permissions: ["register.read"],
  related: [
    "contract-files",
    "clients",
    "contracts",
    "elevator-board",
    "tasks",
    "purchase-requests",
    "phone",
  ],
  screenshots: ["list", "elevator", "cards", "work"],
  guides: [
    {
      id: "place-building-pin",
      howTo: 3,
      permissions: ["register.location.write"],
      steps: [
        { textStep: 0, page: "/register/elevators", target: "table.register-elevators" },
        { textStep: 1, page: "/register/elevators/[id]", target: "location.edit" },
        { textStep: 2, page: "/register/elevators/[id]", target: "location.save" },
      ],
    },
    {
      id: "assign-technician",
      howTo: 4,
      permissions: ["servicing.assignment.write", "servicing.log.write"],
      steps: [
        { textStep: 0, page: "/register/elevators", target: "table.register-elevators" },
        { textStep: 1, page: "/register/elevators/[id]", target: "elevators.assign" },
        { textStep: 2, page: "/register/elevators/[id]", target: "elevator-assign.userId" },
        { textStep: 2, page: "/register/elevators/[id]", target: "elevator-assign.submit" },
      ],
    },
    {
      id: "elevator-sticker",
      howTo: 2,
      permissions: ["register.qr.manage"],
      steps: [
        { textStep: 0, page: "/register/elevators", target: "table.register-elevators" },
        { textStep: 0, page: "/register/elevators/[id]", target: "elevators.qr" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Лифты",
      captions: [
        "Список лифтов: кнопки QR-наклеек, поиск, фильтры и строки лифтов.",
        "Страница лифта: шапка с кодом и состоянием, оборудование и обслуживание.",
        "Ниже: связь с диспетчером и UPS, фото, QR-наклейка и местоположение.",
        "Ещё ниже: техники, история обслуживания, заявки на закупку, открытые задачи и история изменений.",
      ],
      purpose:
        "Здесь все лифты, эскалаторы и другое оборудование, которое мы обслуживаем, с домом, клиентом, договором и состоянием. Страница лифта собирает всё о нём в одном месте: данные оборудования, QR-наклейку, карту, техников, визиты, запчасти и задачи.",
      access: [
        "Список и страницу лифта видят все сотрудники. Ежемесячную оплату видят только Бухгалтерия, Руководство и Главный Администратор.",
        "Какие блоки есть на странице лифта, зависит от ваших прав: историю обслуживания, техников и отметку о простое видят те, у кого есть доступ к обслуживанию; заявки на закупку видят те, у кого есть доступ к закупкам; задачи видят те, кто работает с задачами; карту видят те, у кого есть доступ к карте лифтов; блок «История» видят те, у кого есть доступ к журналу изменений. Если блока нет, у вас нет на него права.",
        "Менять данные лифта («Изменить») могут Руководитель Обслуживания и Монтаж. Сами лифты добавляются на странице клиента, в его доме.",
        "Фото и метку на карте меняют Администратор, Руководитель Обслуживания, Техник и Монтаж.",
        "Выпускать, печатать и заменять QR-наклейки могут Администратор и Руководитель Обслуживания. Только они видят картинку наклейки и адрес в коде.",
        "Прикреплять техников к лифту может Руководитель Обслуживания. Блок «История» видят Администратор, Руководство и Бухгалтерия.",
      ],
      screen: [
        {
          label: "Выпустить недостающие наклейки / Напечатать ненапечатанные наклейки",
          text: "Наклейки для всех лифтов сразу: выпустить тем, у кого их нет, напечатать ещё не напечатанные в PDF, скачать для Zebra (ZPL) или отправить на QR-принтер.",
        },
        {
          label: "Поиск по коду, адресу, клиенту или серийному номеру",
          text: "Ищет лифт по внутреннему коду, адресу, клиенту или серийному номеру.",
        },
        {
          label: "Состояние / Договор / Тип Оборудования",
          text: "Фильтры: в работе или выведен из эксплуатации, обслуживание или монтаж, лифт, эскалатор, траволатор или другое.",
        },
        {
          label: "Строка лифта",
          text: "Код, адрес, серийный номер (прочерк, если он не заполнен), клиент, оборудование, тип здания, договор, ежемесячная оплата (если вам её видно) и состояние. Любой столбец сортируется. Список показывает и сортирует только первые 5 000 совпадений; если их больше, вверху есть предупреждение, уточните поиск или фильтры. Нажмите на строку, чтобы открыть лифт.",
        },
        {
          label: "Шапка лифта",
          text: "Внутренний код, состояние и адрес. Если лифт сейчас стоит, рядом видно «Простой» и «Сообщено» или «Подтверждён». Кнопка «Изменить» открывает данные оборудования и состояние.",
        },
        {
          label: "Оборудование",
          text: "Тип оборудования, подъезд, регистрационный и серийный номер, производитель, модель, грузоподъёмность, число остановок и дата ввода в эксплуатацию. Серийный номер назначает производитель при заказе лифта, обычно это 6 цифр. Пока его нет, вверху страницы лифта и на телефоне видно «Нет серийного номера» с кнопкой «Добавить серийный номер» для Техника, Руководителя Обслуживания, Монтажа и Администратора.",
        },
        {
          label: "Обслуживание",
          text: "Клиент и договор (ссылками), тип здания и ежемесячная оплата, если вам её видно.",
        },
        {
          label: "Фото",
          text: "Фото профиля лифта. Нажмите на фото, чтобы открыть его, или «Фото профиля лифта», чтобы добавить или заменить.",
        },
        {
          label: "QR-наклейка",
          text: "Когда наклейка выпущена и напечатана. Здесь кнопки «Распечатать как PDF-Файл», «Скачать для Zebra (ZPL)», «Отправить на QR-Принтер» и «Заменить наклейку»; если наклейки нет, «Выпустить наклейку».",
        },
        {
          label: "Местоположение",
          text: "Дом на карте и откуда взята метка. Кнопки «Открыть на карте», «Поделиться» (ссылка Google Maps), «Отметить как проверенную» и «Переместить метку».",
        },
        {
          label: "Техники",
          text: "Кто прикреплён к лифту и с какого дня. Их лифты идут первыми в Telegram-боте. Кнопка «Прикрепить» добавляет техника, крестик убирает.",
        },
        {
          label: "История обслуживания",
          text: "Визиты, ремонты, вызовы, простои и запчасти по датам, с фото и файлами. «Показать ещё» загружает более старые записи.",
        },
        {
          label: "Заявки На Закупку",
          text: "Заявки на материалы для этого лифта, с номером и статусом. Нажмите номер, чтобы открыть заявку.",
        },
        {
          label: "Открытые задачи",
          text: "Незакрытые задачи по этому лифту: кому поручено и до какого дня. «Все задачи» ведёт в окно задач.",
        },
        { label: "История", text: "Кто и когда менял данные лифта." },
        {
          label: "Связь с Диспетчером и UPS",
          text: "Есть ли аварийная связь с диспетчером и какая (GSM или телефонный кабель), есть ли UPS, когда его последний раз полностью разряжали и когда следующий раз. «Не указано» значит, что на месте ещё не проверили.",
        },
      ],
      howTo: [
        {
          title: "Что значит оранжевая строка",
          steps: [
            "Оранжевая полоса и «Нет Файла Договора»: у договора на обслуживание, который сейчас покрывает лифт, нет файла в CRM.",
            "«Нет в Актах: Уточнить»: лифт покрывает договор-черновик, которого нет в актах; по нему не делаются начисления.",
            "На странице лифта рядом с договором есть ссылка «Подписанный договор», если у договора есть подписанный экземпляр.",
          ],
        },
        {
          title: "Как найти лифт",
          steps: [
            "Введите в поиск код (например L10001: буква типа, L лифт, P платформа, E эскалатор, T траволатор, и номер), адрес, клиента или серийный номер.",
            "При необходимости сузьте список фильтрами «Состояние», «Договор» или «Тип Оборудования».",
            "Нажмите на строку, чтобы открыть страницу лифта.",
          ],
        },
        {
          title: "Как напечатать или заменить QR-наклейку",
          steps: [
            "Откройте лифт и найдите блок «QR-наклейка».",
            "Нажмите «Распечатать как PDF-Файл», «Скачать для Zebra (ZPL)» или «Отправить на QR-Принтер». После печати наклейка считается напечатанной.",
            "Если наклейка повреждена или скопирована, нажмите «Заменить наклейку» и укажите причину, затем напечатайте и наклейте новую.",
          ],
          note: "Старая наклейка после замены больше не открывает лифт: при сканировании будет «Наклейка заменена».",
        },
        {
          title: "Как поставить дом на карту",
          steps: [
            "Откройте лифт: нажмите его строку в списке.",
            "В блоке «Местоположение» нажмите «Указать на карте» или «Переместить метку».",
            "Нажмите на карту или перетащите метку на вход в дом и сохраните.",
            "Если метка найдена по адресу и стоит верно, нажмите «Отметить как проверенную».",
          ],
        },
        {
          title: "Как прикрепить техника к лифту",
          steps: [
            "Откройте лифт: нажмите его строку в списке.",
            "В блоке «Техники» нажмите «Прикрепить».",
            "Выберите человека и сохраните. Чтобы открепить, нажмите крестик рядом с его именем.",
          ],
        },
        {
          title: "Как отметить связь с диспетчером и UPS",
          steps: [
            "Откройте лифт и в блоке «Связь с Диспетчером и UPS» нажмите «Изменить».",
            "Выберите, есть ли связь, её тип (GSM или телефонный кабель) и есть ли UPS.",
            "Сохраните. В списке лифтов есть фильтры «Связь с диспетчером» и «UPS».",
          ],
          note: "Кнопку видят Техник, Руководитель Обслуживания, Монтаж и Администратор.",
        },
        {
          title: "Как записать полный разряд UPS",
          steps: [
            "Раз в 6 месяцев приходит напоминание прикреплённым к лифту техникам, а если их нет, Руководителю Обслуживания. Оно повторяется каждую неделю, пока разряд не записан.",
            "Полностью разрядите UPS и снова зарядите его.",
            "На странице лифта нажмите «Записать полный разряд», укажите день и сохраните. Запись появится в истории обслуживания, следующее напоминание придёт через 6 месяцев.",
          ],
          note: "Пока разряд не записан, срок считается со дня, когда в CRM отметили UPS.",
        },
      ],
      statuses: [
        { label: "Работает", text: "Лифт обслуживается и сейчас не стоит." },
        {
          label: "Простой (Сообщено / Подтверждён)",
          text: "Лифт сейчас стоит. «Сообщено»: простой отметил техник, «Подтверждён»: его подтвердил Руководитель Обслуживания.",
        },
        {
          label: "Выведен Из Эксплуатации",
          text: "Лифт больше не работает и его нельзя добавить в договор. Наклейку для него не выпускают.",
        },
      ],
      mistakes: [
        {
          problem: "Нет столбца «Ежемесячная оплата».",
          fix: "Суммы видят только Бухгалтерия, Руководство и те, кто устанавливает оплату. Это не ошибка.",
        },
        {
          problem: "Нужного лифта нет в списке.",
          fix: "Проверьте фильтры и поиск. Если лифта нет совсем, его добавляют на странице клиента: вкладка «Дома», «Добавить лифт».",
        },
        {
          problem: "В блоке «QR-наклейка» нет кнопок.",
          fix: "Наклейками управляют Администратор и Руководитель Обслуживания, и только для лифтов в работе.",
        },
      ],
    },
    ro: {
      title: "Ascensoare",
      captions: [
        "Lista ascensoarelor: butoanele stickerelor QR, căutarea, filtrele și rândurile ascensoarelor.",
        "Pagina ascensorului: antetul cu codul și starea, echipamentul și deservirea.",
        "Mai jos: legătura cu dispecerul și UPS-ul, poza, stickerul QR și locația.",
        "Și mai jos: tehnicienii, istoricul deservirii, cererile de achiziție, sarcinile deschise și istoricul schimbărilor.",
      ],
      purpose:
        "Aici sunt toate ascensoarele, scările rulante și celelalte echipamente pe care le deservim, cu blocul, clientul, contractul și starea. Pagina ascensorului adună totul într-un loc: datele echipamentului, stickerul QR, harta, tehnicienii, vizitele, piesele și sarcinile.",
      access: [
        "Lista și pagina ascensorului le văd toți angajații. Plata lunară o văd doar Contabilitate, Conducere și Administratorul Global.",
        "Ce panouri are pagina ascensorului depinde de drepturile dvs.: istoricul deservirii, tehnicienii și semnul de oprire îi văd cei cu acces la deservire; cererile de achiziție, cei cu acces la achiziții; sarcinile, cei care lucrează cu sarcini; harta, cei cu acces la harta ascensoarelor; panoul „Istoric”, cei cu acces la jurnalul schimbărilor. Dacă un panou lipsește, nu aveți dreptul la el.",
        "Datele ascensorului („Editează”) le schimbă Șef Deservire și Montaj. Ascensoarele noi se adaugă pe pagina clientului, în blocul lui.",
        "Poza și pinul de pe hartă le schimbă Administrator, Șef Deservire, Tehnician și Montaj.",
        "Stickerele QR le emit, le tipăresc și le înlocuiesc Administrator și Șef Deservire. Doar ei văd imaginea stickerului și adresa din cod.",
        "Tehnicienii îi repartizează Șef Deservire. Panoul „Istoric” îl văd Administrator, Conducere și Contabilitate.",
      ],
      screen: [
        {
          label: "Emite stickerele lipsă / Tipărește stickerele netipărite",
          text: "Stickere pentru toate ascensoarele odată: emiteți-le celor care nu au, tipăriți-le pe cele netipărite în PDF, descărcați-le pentru Zebra (ZPL) sau trimiteți-le la imprimanta QR.",
        },
        {
          label: "Căutați după cod, adresă, client sau număr de serie",
          text: "Caută ascensorul după codul intern, adresă, client sau numărul de serie.",
        },
        {
          label: "Stare / Contract / Tip Echipament",
          text: "Filtre: în funcțiune sau scos din uz, deservire sau instalare, ascensor, scară rulantă, travelator sau altele.",
        },
        {
          label: "Rândul ascensorului",
          text: "Codul, adresa, numărul de serie (liniuță dacă nu e completat), clientul, echipamentul, tipul clădirii, contractul, plata lunară (dacă o vedeți) și starea. Orice coloană se poate sorta. Lista afișează și sortează doar primele 5.000 de rezultate; dacă sunt mai multe, sus apare un avertisment, restrângeți căutarea sau filtrele. Apăsați rândul pentru a deschide ascensorul.",
        },
        {
          label: "Antetul ascensorului",
          text: "Codul intern, starea și adresa. Dacă ascensorul stă acum, alături apare „Oprit” și „Raportat” sau „Confirmat”. Butonul „Editează” deschide datele echipamentului și starea.",
        },
        {
          label: "Echipament",
          text: "Tipul echipamentului, scara, numărul de înregistrare și de serie, producătorul, modelul, capacitatea, numărul de stații și data punerii în funcțiune. Numărul de serie îl atribuie producătorul la comanda ascensorului, de obicei 6 cifre. Cât timp lipsește, sus pe pagina ascensorului și pe telefon apare „Lipsește numărul de serie” cu butonul „Adaugă numărul de serie” pentru Tehnician, Șef Deservire, Montaj și Administrator.",
        },
        {
          label: "Deservire",
          text: "Clientul și contractul (ca linkuri), tipul clădirii și plata lunară, dacă o vedeți.",
        },
        {
          label: "Poză",
          text: "Poza de profil a ascensorului. Apăsați poza ca s-o deschideți, sau „Adaugă poza de profil a liftului” ca s-o adăugați sau s-o schimbați.",
        },
        {
          label: "Sticker QR",
          text: "Când a fost emis și tipărit stickerul. Aici sunt „Tipărește ca Fișier PDF”, „Descarcă pentru Zebra (ZPL)”, „Trimite la Imprimanta QR” și „Înlocuiește stickerul”; fără sticker, „Emite sticker”.",
        },
        {
          label: "Locație",
          text: "Blocul pe hartă și de unde vine pinul. Butoanele „Deschide pe hartă”, „Distribuie” (link Google Maps), „Marchează verificat” și „Mută pinul”.",
        },
        {
          label: "Tehnicieni",
          text: "Cine e repartizat la ascensor și din ce zi. Ascensoarele lor apar primele în botul Telegram. „Repartizează” adaugă un tehnician, crucea îl scoate.",
        },
        {
          label: "Istoric deservire",
          text: "Vizite, reparații, apeluri, opriri și piese, după dată, cu poze și fișiere. „Arată mai multe” încarcă înregistrările mai vechi.",
        },
        {
          label: "Cereri De Achiziție",
          text: "Cererile de materiale pentru acest ascensor, cu număr și status. Apăsați numărul pentru a deschide cererea.",
        },
        {
          label: "Sarcini deschise",
          text: "Sarcinile neînchise pentru acest ascensor: cui sunt date și până când. „Toate sarcinile” duce la fereastra sarcinilor.",
        },
        { label: "Istoric", text: "Cine și când a modificat datele ascensorului." },
        {
          label: "Legătura cu Dispecerul și UPS",
          text: "Dacă există legătura de urgență cu dispecerul și care (GSM sau cablu telefonic), dacă există UPS, când a fost descărcat complet ultima dată și când urmează. „Nespecificat” înseamnă că încă nu s-a verificat la fața locului.",
        },
      ],
      howTo: [
        {
          title: "Ce înseamnă un rând portocaliu",
          steps: [
            "Bara portocalie și „Fără Fișier de Contract”: contractul de deservire care acoperă acum ascensorul nu are fișier în CRM.",
            "„Nu e în Acte: de Verificat”: ascensorul este acoperit de un contract-ciornă care nu este în acte; nu se facturează.",
            "Pe pagina ascensorului, lângă contract, apare linkul „Contractul semnat” când contractul are un exemplar semnat.",
          ],
        },
        {
          title: "Cum găsiți un ascensor",
          steps: [
            "Scrieți în căutare codul (de exemplu L10001: litera tipului, L ascensor, P platformă, E escalator, T travelator, și numărul), adresa, clientul sau numărul de serie.",
            "La nevoie, restrângeți lista cu filtrele „Stare”, „Contract” sau „Tip Echipament”.",
            "Apăsați rândul pentru a deschide pagina ascensorului.",
          ],
        },
        {
          title: "Cum tipăriți sau înlocuiți stickerul QR",
          steps: [
            "Deschideți ascensorul și găsiți panoul „Sticker QR”.",
            "Apăsați „Tipărește ca Fișier PDF”, „Descarcă pentru Zebra (ZPL)” sau „Trimite la Imprimanta QR”. După tipar, stickerul se socotește tipărit.",
            "Dacă stickerul e deteriorat sau copiat, apăsați „Înlocuiește stickerul”, scrieți motivul, apoi tipăriți și lipiți stickerul nou.",
          ],
          note: "După înlocuire, stickerul vechi nu mai deschide ascensorul: cine îl scanează vede „Sticker înlocuit”.",
        },
        {
          title: "Cum puneți blocul pe hartă",
          steps: [
            "Deschideți ascensorul: apăsați rândul lui din listă.",
            "În panoul „Locație” apăsați „Setează pe hartă” sau „Mută pinul”.",
            "Apăsați pe hartă sau trageți pinul la intrarea în bloc și salvați.",
            "Dacă pinul găsit după adresă stă corect, apăsați „Marchează verificat”.",
          ],
        },
        {
          title: "Cum repartizați un tehnician",
          steps: [
            "Deschideți ascensorul: apăsați rândul lui din listă.",
            "În panoul „Tehnicieni” apăsați „Repartizează”.",
            "Alegeți persoana și salvați. Ca s-o scoateți, apăsați crucea de lângă nume.",
          ],
        },
        {
          title: "Cum notați legătura cu dispecerul și UPS-ul",
          steps: [
            "Deschideți ascensorul și în panoul „Legătura cu Dispecerul și UPS” apăsați „Editează”.",
            "Alegeți dacă există legătura, tipul ei (GSM sau cablu telefonic) și dacă există UPS.",
            "Salvați. Lista ascensoarelor are filtrele „Legătura cu dispecerul” și „UPS”.",
          ],
          note: "Butonul îl văd Tehnician, Șef Deservire, Montaj și Administrator.",
        },
        {
          title: "Cum înregistrați descărcarea completă a UPS-ului",
          steps: [
            "O dată la 6 luni vine un memento tehnicienilor repartizați la ascensor, iar dacă nu sunt, Șefului Deservire. Se repetă în fiecare săptămână până când descărcarea e înregistrată.",
            "Descărcați complet UPS-ul, apoi încărcați-l din nou.",
            "Pe pagina ascensorului apăsați „Înregistrează descărcarea completă”, alegeți ziua și salvați. Înregistrarea apare în istoricul deservirii, iar următorul memento vine peste 6 luni.",
          ],
          note: "Cât timp nu e nicio descărcare înregistrată, termenul se socotește din ziua în care UPS-ul a fost notat în CRM.",
        },
      ],
      statuses: [
        { label: "În Funcțiune", text: "Ascensorul e deservit și acum nu stă." },
        {
          label: "Oprit (Raportat / Confirmat)",
          text: "Ascensorul stă acum. „Raportat”: oprirea a trecut-o un tehnician; „Confirmat”: a confirmat-o Șeful Deservire.",
        },
        {
          label: "Scos Din Uz",
          text: "Ascensorul nu mai funcționează și nu poate fi adăugat într-un contract. Nu i se emite sticker.",
        },
      ],
      mistakes: [
        {
          problem: "Lipsește coloana „Plata lunară”.",
          fix: "Sumele le văd doar Contabilitate, Conducere și cei care stabilesc plata. Nu e o greșeală.",
        },
        {
          problem: "Ascensorul căutat nu e în listă.",
          fix: "Verificați filtrele și căutarea. Dacă ascensorul lipsește de tot, se adaugă pe pagina clientului: fila „Blocuri”, „Adaugă ascensor”.",
        },
        {
          problem: "Panoul „Sticker QR” nu are butoane.",
          fix: "Stickerele le gestionează Administrator și Șef Deservire, și doar pentru ascensoarele în funcțiune.",
        },
      ],
    },
    en: {
      title: "Elevators",
      captions: [
        "The elevator list: the QR sticker buttons, the search, the filters and the elevator rows.",
        "An elevator's page: the header with code and status, equipment and service.",
        "Below: the dispatcher link and UPS, photo, QR sticker and location.",
        "Further down: technicians, service history, purchase requests, open tasks and the history of changes.",
      ],
      purpose:
        "Here are all the elevators, escalators and other equipment we service, with building, client, contract and status. An elevator's page gathers everything about it in one place: equipment data, the QR sticker, the map, technicians, visits, parts and tasks.",
      access: [
        "Every staff member sees the list and the elevator pages. Only Accounting, Management and the Global Admin see the monthly fee.",
        "Which cards an elevator's page shows depends on your rights: service history, technicians and the stop mark need access to servicing; purchase requests need access to procurement; tasks need access to work on tasks; the map needs access to the elevator map; the History card needs access to the change log. If a card is missing, you don't have the right to it.",
        "Head Of Servicing and Installation change an elevator's data (Edit). New elevators are added on the client's page, in its building.",
        "Administrator, Head Of Servicing, Technician and Installation change the photo and the map pin.",
        "Administrator and Head Of Servicing issue, print and replace QR stickers. Only they see the sticker picture and the address in the code.",
        "Head Of Servicing assigns technicians. Administrator, Management and Accounting see the History card.",
      ],
      screen: [
        {
          label: "Issue missing stickers / Print unprinted stickers",
          text: "Stickers for all elevators at once: issue them where missing, print the unprinted ones as PDF, download them for Zebra (ZPL) or send them to the QR printer.",
        },
        {
          label: "Search by code, address, client or serial number",
          text: "Finds an elevator by internal code, address, client or serial number.",
        },
        {
          label: "Status / Agreement / Equipment Type",
          text: "Filters: In Service or Decommissioned, maintenance or installation, elevator, escalator, travelator or other.",
        },
        {
          label: "Elevator row",
          text: "Code, address, serial number (a dash when it is not filled in), client, equipment, building type, contract, monthly fee (if you may see it) and status. Every column sorts. The list shows and sorts only the first 5,000 matches; when there are more, a warning shows at the top, so narrow the search or filters. Click the row to open the elevator.",
        },
        {
          label: "Elevator header",
          text: "Internal code, status and address. If the elevator is stopped now, “Out of Service” and “Reported” or “Confirmed” show beside it. Edit opens the equipment data and the status.",
        },
        {
          label: "Equipment",
          text: "Equipment kind, entrance, registration and serial number, manufacturer, model, capacity, stops and commissioning date. The manufacturer gives the serial number when the elevator is ordered, usually 6 digits. While it is missing, the elevator's page and its phone page show “No serial number” with an “Add serial number” button for Technician, Head of Servicing, Installation and Admin.",
        },
        {
          label: "Service",
          text: "Client and contract (as links), building type and the monthly fee, if you may see it.",
        },
        {
          label: "Photo",
          text: "The elevator's profile photo. Click it to open it, or “Add lift profile photo” to add or change it.",
        },
        {
          label: "QR sticker",
          text: "When the sticker was issued and printed. Here are “Print as PDF File”, “Download for Zebra (ZPL)”, “Send to QR Printer” and “Replace sticker”; with no sticker, “Issue sticker”.",
        },
        {
          label: "Location",
          text: "The building on the map and where the pin came from. Buttons “Open on map”, “Share” (a Google Maps link), “Mark checked” and “Move pin”.",
        },
        {
          label: "Technicians",
          text: "Who is assigned to the elevator, and since when. Their elevators come first in the Telegram bot. “Assign” adds a technician; the cross removes one.",
        },
        {
          label: "Service history",
          text: "Visits, repairs, calls, stops and parts by date, with photos and files. “Show more” loads older entries.",
        },
        {
          label: "Purchase Requests",
          text: "Material requests for this elevator, with number and status. Click the number to open the request.",
        },
        {
          label: "Open Tasks",
          text: "Unfinished tasks about this elevator: who has them and by when. “All tasks” opens the Tasks window.",
        },
        { label: "History", text: "Who changed the elevator's data, and when." },
        {
          label: "Dispatcher Link and UPS",
          text: "Whether the emergency link to the dispatcher exists and which one (GSM or phone cable), whether there is a UPS, when it was last discharged completely and when the next time is. “Not specified” means nobody has checked on site yet.",
        },
      ],
      howTo: [
        {
          title: "What an orange row means",
          steps: [
            'An orange bar and "No Contract File": the maintenance contract covering the elevator now has no file in the CRM.',
            '"Not In Acts: Check": a draft contract that is not in the statements of works covers the elevator; it is never billed.',
            'On the elevator page a "Signed contract" link sits next to the contract when it has a signed copy.',
          ],
        },
        {
          title: "How to find an elevator",
          steps: [
            "Type the code (for example L10001: the kind's letter, L elevator, P platform, E escalator, T travelator, and a number), address, client or serial number in the search.",
            "If needed, narrow the list with the Status, Agreement or Equipment Type filter.",
            "Click the row to open the elevator's page.",
          ],
        },
        {
          title: "How to print or replace a QR sticker",
          steps: [
            "Open the elevator and find the QR sticker card.",
            "Click “Print as PDF File”, “Download for Zebra (ZPL)” or “Send to QR Printer”. Once printed, the sticker counts as printed.",
            "If the sticker is damaged or copied, click “Replace sticker”, give the reason, then print and put up the new one.",
          ],
          note: "After a replacement the old sticker no longer opens the elevator: scanning it shows “Sticker replaced”.",
        },
        {
          title: "How to put the building on the map",
          steps: [
            "Open the elevator: click its row in the list.",
            "In the Location card click “Set on map” or “Move pin”.",
            "Click the map or drag the pin onto the building's entrance, then save.",
            "If a pin found by address is in the right place, click “Mark checked”.",
          ],
        },
        {
          title: "How to assign a technician",
          steps: [
            "Open the elevator: click its row in the list.",
            "In the Technicians card click “Assign”.",
            "Pick the person and save. To remove them, click the cross beside their name.",
          ],
        },
        {
          title: "How to note the dispatcher link and the UPS",
          steps: [
            "Open the elevator and press “Edit” in the “Dispatcher Link and UPS” card.",
            "Choose whether there is a link, its type (GSM or phone cable) and whether there is a UPS.",
            "Save. The elevator list has the filters “Dispatcher link” and “UPS”.",
          ],
          note: "Technician, Head of Servicing, Installation and Admin see the button.",
        },
        {
          title: "How to record a full UPS discharge",
          steps: [
            "Every 6 months a reminder comes to the technicians assigned to the elevator, or to the Head of Servicing when there are none. It repeats every week until the discharge is recorded.",
            "Discharge the UPS completely, then charge it again.",
            "On the elevator's page press “Record full discharge”, choose the day and save. The entry appears in the service history and the next reminder comes in 6 months.",
          ],
          note: "While no discharge is recorded, the 6 months count from the day the UPS was marked in the CRM.",
        },
      ],
      statuses: [
        { label: "In Service", text: "The elevator is serviced and not stopped now." },
        {
          label: "Out of Service (Reported / Confirmed)",
          text: "The elevator is stopped now. Reported: a technician recorded the stop; Confirmed: the Head Of Servicing confirmed it.",
        },
        {
          label: "Decommissioned",
          text: "The elevator no longer runs and can't be added to a contract. No sticker is issued for it.",
        },
      ],
      mistakes: [
        {
          problem: "There is no Monthly fee column.",
          fix: "Only Accounting, Management and whoever sets fees see the amounts. This is not an error.",
        },
        {
          problem: "The elevator I need is not in the list.",
          fix: "Check the filters and the search. If it is missing altogether, add it on the client's page: Buildings tab, “Add elevator”.",
        },
        {
          problem: "The QR sticker card has no buttons.",
          fix: "Administrator and Head Of Servicing manage stickers, and only for elevators in service.",
        },
      ],
    },
  },
};
