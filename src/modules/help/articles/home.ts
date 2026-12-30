import type { HelpArticle } from "../engine/article";

/**
 * Overview > Home: the start page of every office role but management (ADR-100, ADR-117). No screenshots:
 * the pictures are taken as the Global Admin, whom "/" sends to the Overview.
 */
export const home: HelpArticle = {
  id: "home",
  section: "overview",
  routes: ["/", "/start"],
  permissions: ["help.read"],
  related: ["overview", "news", "notifications", "profile", "phone"],
  text: {
    ru: {
      title: "Главная",
      purpose:
        "Главная — ваша стартовая страница: новости одной строкой, главные цифры по вашей работе, что требует внимания, ваши задачи и встречи на сегодня и два блока вашей роли. Каждая цифра и строка открывает свой список. Блоки можно переставить и скрыть под себя.",
      access: [
        "Главную видит каждый сотрудник, но не каждый на ней остаётся.",
        "Техник и Монтаж сразу попадают на главную телефона (/m) с их лифтами и задачами.",
        "Руководство и Главный Администратор сразу попадают в «Обзор» с цифрами компании.",
        "Остальные роли видят Главную, описанную здесь. Кнопка «Настроить» меняет её только для вас.",
      ],
      screen: [
        {
          label: "Приветствие и дата",
          text: "Заголовок страницы и сегодняшний день. Под ними — ваша роль в CRM: от неё зависит, какие окна есть в меню и какие блоки на странице.",
        },
        {
          label: "Данные на",
          text: "Когда рассчитаны суммы и графики: они считаются каждую ночь. Задачи, встречи и «Требует Внимания» всегда свежие.",
        },
        {
          label: "Настроить",
          text: "Включает режим настройки: блоки можно переставить, скрыть или вернуть.",
        },
        {
          label: "Что Нового",
          text: "Самая свежая непрочитанная новость или обновление CRM одной строкой, сколько ещё не прочитано и ссылка «Все Новости».",
        },
        {
          label: "Главные Цифры",
          text: "До четырёх цифр по вашей работе. Нажмите на карточку, чтобы открыть список.",
        },
        {
          label: "Требует Внимания",
          text: "Открытые дела, посчитанные прямо сейчас: лифты, которые стоят больше 7 дней, неудачные загрузки e-Factura, акты и правки актов, этапы оплаты без счёта, банковские платежи на проверку, остановки и запчасти на одобрении, просроченные заказы и задачи, предложения на одобрении. Каждая строка открывает свой список. Пустые строки не показываются.",
        },
        {
          label: "Мои Задачи",
          text: "До пяти ваших открытых задач: сначала просроченные и сегодняшние. Галочка закрывает задачу, нажатие на название открывает её, «Новая задача» добавляет новую. Задачи проектов закрываются на доске проекта, поэтому галочки у них нет.",
        },
        {
          label: "Сегодня",
          text: "Ваши встречи и задачи со временем на сегодня. Если вы ещё не ответили на приглашение, под встречей написано «ждёт вашего ответа». «Календарь» открывает календарь в «Задачах».",
        },
        {
          label: "Блоки вашей роли",
          text: "Бухгалтерия видит «Закрытие Месяца» и «Главные Должники», Руководитель Обслуживания — «Остановленные Лифты» и «Техники Сегодня», руководители проектов и монтажа — «Проекты по Этапам» и «Монтаж Сегодня», продажи — «Воронка Продаж». Блок виден, только если у вас есть доступ к его источнику.",
        },
        {
          label: "Скрытые Блоки",
          text: "Все блоки, которых сейчас нет на странице. Нажмите на блок, и он вернётся в конец страницы.",
        },
        {
          label: "Ручка, стрелки и глаз",
          text: "Есть у каждого блока в режиме настройки. За ручку слева блок перетаскивают, стрелки двигают его на одно место раньше или позже, перечёркнутый глаз скрывает блок.",
        },
        {
          label: "Готово",
          text: "Сохраняет страницу для вас на всех ваших устройствах. «Отмена» рядом забывает изменения, «Как Было» возвращает обычный набор блоков вашей роли.",
        },
      ],
      howTo: [
        {
          title: "Как начать рабочий день",
          steps: [
            "Войдите в CRM. Она откроется на вашем языке и на вашей стартовой странице.",
            "Посмотрите «Требует Внимания» и «Мои Задачи»: сверху самое срочное.",
            "Проверьте колокольчик вверху справа: там непрочитанные уведомления о вашей работе.",
            "Откройте нужное окно из меню слева.",
          ],
        },
        {
          title: "Как узнать, что изменилось в CRM",
          steps: [
            "В строке «Что Нового» нажмите на обновление CRM или откройте «Все Новости» и нажмите на номер версии.",
            "Откроется список изменений этой версии со ссылками на справку по каждому окну.",
          ],
        },
        {
          title: "Как закрыть или добавить задачу с Главной",
          steps: [
            "В блоке «Мои Задачи» поставьте галочку у задачи: она закроется, а давший её получит уведомление.",
            "Нажмите «Новая задача», заполните название и срок и сохраните.",
            "Нажмите на название задачи, чтобы открыть её целиком.",
          ],
          note: "Задачи проектов закрываются на доске проекта: нажмите на название, чтобы попасть туда.",
        },
        {
          title: "Как настроить страницу под себя",
          steps: [
            "Нажмите «Настроить» вверху справа.",
            "Перетащите блок за ручку или сдвиньте стрелками; ненужный скройте перечёркнутым глазом.",
            "Чтобы вернуть блок, нажмите на него в карточке «Скрытые Блоки».",
            "Нажмите «Готово».",
          ],
          note: "Настройка видна только вам. «Как Было» возвращает обычную страницу вашей роли.",
        },
      ],
      mistakes: [
        {
          problem: "Пропал блок, который был раньше.",
          fix: "Его могли скрыть или он теперь скрыт сразу. Нажмите «Настроить» и верните его из карточки «Скрытые Блоки».",
        },
        {
          problem: "После входа открылась не Главная, а «Обзор» или страница телефона.",
          fix: "Так и задумано: Руководство и Главный Администратор начинают с «Обзора», а Техник и Монтаж — с главной телефона. Главная для остальных ролей.",
        },
        {
          problem: "CRM открылась не на том языке.",
          fix: "После входа CRM открывается на языке, сохранённом в вашем аккаунте. Смените его в меню пользователя (вверху справа), пункт «Язык»: выбор запомнится для следующих входов.",
        },
      ],
    },
    ro: {
      title: "Acasă",
      purpose:
        "Acasă este pagina dvs. de start: noutățile pe un rând, cifrele principale despre munca dvs., ce necesită atenție, sarcinile și întâlnirile de azi și două blocuri ale rolului dvs. Fiecare cifră și fiecare rând deschide lista lui. Blocurile se pot muta și ascunde după nevoile dvs.",
      access: [
        "Pagina Acasă o vede orice angajat, dar nu toți rămân pe ea.",
        "Tehnicianul și Montajul ajung direct pe pagina de start a telefonului (/m), cu ascensoarele și sarcinile lor.",
        "Conducerea și Administratorul Global ajung direct în „Prezentare Generală”, cu cifrele companiei.",
        "Celelalte roluri văd pagina Acasă descrisă aici. Butonul „Personalizează” o schimbă doar pentru dvs.",
      ],
      screen: [
        {
          label: "Salutul și data",
          text: "Titlul paginii și ziua de azi. Dedesubt este rolul dvs. în CRM: de el depind ferestrele din meniu și blocurile de pe pagină.",
        },
        {
          label: "Cifre la",
          text: "Când au fost calculate sumele și graficele: se calculează în fiecare noapte. Sarcinile, întâlnirile și „Necesită Atenție” sunt mereu la zi.",
        },
        {
          label: "Personalizează",
          text: "Pornește modul de personalizare: blocurile se pot muta, ascunde sau aduce înapoi.",
        },
        {
          label: "Ce E Nou",
          text: "Cea mai recentă noutate necitită sau actualizare CRM pe un singur rând, câte mai aveți de citit și legătura „Toate Noutățile”.",
        },
        {
          label: "Cifre Principale",
          text: "Până la patru cifre despre munca dvs. Apăsați pe card pentru a deschide lista.",
        },
        {
          label: "Necesită Atenție",
          text: "Lucrurile deschise, numărate chiar acum: ascensoare oprite de peste 7 zile, încărcări e-Factura eșuate, acte și corectări de acte, etape de plată nefacturate, plăți bancare de verificat, opriri și piese în așteptarea aprobării, comenzi și sarcini depășite, oferte de aprobat. Fiecare rând deschide lista lui. Rândurile goale nu apar.",
        },
        {
          label: "Sarcinile Mele",
          text: "Până la cinci sarcini deschise ale dvs.: întâi cele depășite și cele de azi. Bifa închide sarcina, titlul o deschide, iar „Sarcină nouă” adaugă una. Sarcinile de proiect se închid pe panoul proiectului, de aceea nu au bifă.",
        },
        {
          label: "Astăzi",
          text: "Întâlnirile și sarcinile cu oră din ziua de azi. Dacă nu ați răspuns încă la o invitație, sub întâlnire scrie că așteaptă răspunsul dvs. „Calendar” deschide calendarul din Sarcini.",
        },
        {
          label: "Blocurile rolului dvs.",
          text: "Contabilitatea vede „Închiderea Lunii” și „Debitorii Principali”, Șeful Mentenanței vede „Ascensoare Oprite” și „Tehnicienii Astăzi”, conducătorii de proiecte și montaj văd „Proiecte pe Etape” și „Montajul Astăzi”, vânzările văd „Pâlnia de Vânzări”. Un bloc apare doar dacă aveți acces la sursa lui.",
        },
        {
          label: "Blocuri Ascunse",
          text: "Toate blocurile care nu sunt acum pe pagină. Apăsați pe un bloc și revine la sfârșitul paginii.",
        },
        {
          label: "Mânerul, săgețile și ochiul",
          text: "Le are fiecare bloc în modul de personalizare. De mânerul din stânga blocul se trage, săgețile îl mută cu un loc mai devreme sau mai târziu, ochiul tăiat îl ascunde.",
        },
        {
          label: "Gata",
          text: "Salvează pagina pentru dvs. pe toate dispozitivele. „Anulează” de alături uită schimbările, „Ca la Început” readuce blocurile obișnuite ale rolului dvs.",
        },
      ],
      howTo: [
        {
          title: "Cum începeți ziua de lucru",
          steps: [
            "Conectați-vă la CRM. Se deschide în limba dvs. și pe pagina dvs. de start.",
            "Uitați-vă la „Necesită Atenție” și „Sarcinile Mele”: cele mai urgente sunt sus.",
            "Verificați clopoțelul din dreapta sus: acolo sunt notificările necitite despre lucrul dvs.",
            "Deschideți fereastra de care aveți nevoie din meniul din stânga.",
          ],
        },
        {
          title: "Cum aflați ce s-a schimbat în CRM",
          steps: [
            "Pe rândul „Ce E Nou” apăsați pe actualizarea CRM sau deschideți „Toate Noutățile” și apăsați pe numărul versiunii.",
            "Se deschide lista schimbărilor din acea versiune, cu legături spre ajutorul fiecărei ferestre.",
          ],
        },
        {
          title: "Cum închideți sau adăugați o sarcină din Acasă",
          steps: [
            "În blocul „Sarcinile Mele” bifați sarcina: se închide, iar cel care a dat-o primește o notificare.",
            "Apăsați „Sarcină nouă”, completați titlul și termenul și salvați.",
            "Apăsați pe titlul sarcinii ca s-o deschideți în întregime.",
          ],
          note: "Sarcinile de proiect se închid pe panoul proiectului: apăsați pe titlu ca să ajungeți acolo.",
        },
        {
          title: "Cum adaptați pagina pentru dvs.",
          steps: [
            "Apăsați „Personalizează” în dreapta sus.",
            "Trageți blocul de mâner sau mutați-l cu săgețile; pe cel inutil ascundeți-l cu ochiul tăiat.",
            "Ca să aduceți un bloc înapoi, apăsați pe el în cardul „Blocuri Ascunse”.",
            "Apăsați „Gata”.",
          ],
          note: "Personalizarea o vedeți doar dvs. „Ca la Început” readuce pagina obișnuită a rolului dvs.",
        },
      ],
      mistakes: [
        {
          problem: "A dispărut un bloc care era înainte.",
          fix: "Este ascuns. Apăsați „Personalizează” și aduceți-l înapoi din cardul „Blocuri Ascunse”.",
        },
        {
          problem:
            "După conectare nu s-a deschis Acasă, ci „Prezentare Generală” sau pagina telefonului.",
          fix: "Așa este gândit: Conducerea și Administratorul Global încep cu „Prezentare Generală”, iar Tehnicianul și Montajul cu pagina de start a telefonului. Acasă este pentru celelalte roluri.",
        },
        {
          problem: "CRM-ul s-a deschis în altă limbă.",
          fix: "După conectare CRM-ul se deschide în limba salvată în contul dvs. Schimbați-o din meniul utilizatorului (dreapta sus), punctul „Limbă”: alegerea se păstrează pentru conectările următoare.",
        },
      ],
    },
    en: {
      title: "Home",
      purpose:
        "Home is your start page: news on one line, the main figures of your work, what needs attention, your tasks and meetings of the day, and two blocks for your role. Every figure and line opens its list. You can move and hide the blocks to suit you.",
      access: [
        "Every staff member can open Home, but not everyone stays on it.",
        "Technician and Installation go straight to the phone home (/m) with their elevators and tasks.",
        "Management and the Global Admin go straight to the Overview with the company's figures.",
        "Every other role sees the Home described here. The “Customize” button changes it only for you.",
      ],
      screen: [
        {
          label: "Greeting and date",
          text: "The page title and today's date. Under them is your role in the CRM: it decides which windows are in the menu and which blocks are on the page.",
        },
        {
          label: "Figures as of",
          text: "When the amounts and charts were computed: they are computed every night. Tasks, meetings and Needs Attention are always live.",
        },
        {
          label: "Customize",
          text: "Turns on customizing: blocks can be moved, hidden or brought back.",
        },
        {
          label: "What's New",
          text: "The newest unread news item or CRM update on one line, how many are still unread and the “All News” link.",
        },
        {
          label: "Main Figures",
          text: "Up to four figures about your work. Press a card to open its list.",
        },
        {
          label: "Needs Attention",
          text: "Open items counted right now: elevators stopped for more than 7 days, failed e-Factura uploads, statements and statement edits, payment milestones not billed, bank payments to review, stops and spare parts waiting for approval, late supplier orders and tasks, offers waiting for approval. Each line opens its list. Lines with nothing in them are left out.",
        },
        {
          label: "My Tasks",
          text: "Up to five of your open tasks, overdue and today's first. The checkbox closes a task, its title opens it and “New Task” adds one. Project tasks are closed on the project's board, so they have no checkbox.",
        },
        {
          label: "Today",
          text: "Your meetings and timed tasks of the day. A meeting you have not answered yet says it is waiting for your answer. “Calendar” opens the calendar in Tasks.",
        },
        {
          label: "Your role's blocks",
          text: "Accounting sees Month Closing and Main Debtors; the Head of Servicing sees Stopped Elevators and Technicians Today; project and installation heads see Projects by Stage and Installation Today; sales sees the Sales Pipeline. A block shows only if you may see its source.",
        },
        {
          label: "Hidden Blocks",
          text: "Every block that is not on the page now. Press a block and it comes back at the end of the page.",
        },
        {
          label: "Handle, arrows and eye",
          text: "Every block has them while you customize. Drag a block by the handle on the left; the arrows move it one place earlier or later; the crossed-out eye hides it.",
        },
        {
          label: "Done",
          text: "Saves the page for you, on all your devices. “Cancel” beside it forgets the changes and “As It Was” brings back your role's usual blocks.",
        },
      ],
      howTo: [
        {
          title: "How to start the working day",
          steps: [
            "Sign in to the CRM. It opens in your language and on your start page.",
            "Look at Needs Attention and My Tasks: the most urgent come first.",
            "Check the bell at the top right: it holds the unread notifications about your work.",
            "Open the window you need from the menu on the left.",
          ],
        },
        {
          title: "How to find out what changed in the CRM",
          steps: [
            "On the What's New line, press the CRM update, or open “All News” and press the version number.",
            "The list of that version's changes opens, with links to the help of each window.",
          ],
        },
        {
          title: "How to close or add a task from Home",
          steps: [
            "In My Tasks, tick the task: it closes, and whoever gave it is told.",
            "Press “New Task”, fill in the title and the due date, and save.",
            "Press a task's title to open it in full.",
          ],
          note: "Project tasks are closed on the project's board: press the title to go there.",
        },
        {
          title: "How to customize the page",
          steps: [
            "Press “Customize” at the top right.",
            "Drag a block by its handle or move it with the arrows; hide one you don't need with the crossed-out eye.",
            "To bring a block back, press it on the Hidden Blocks card.",
            "Press “Done”.",
          ],
          note: "Only you see the change. “As It Was” brings back your role's usual page.",
        },
      ],
      mistakes: [
        {
          problem: "A block that used to be there is gone.",
          fix: "It is hidden. Press “Customize” and bring it back from the Hidden Blocks card.",
        },
        {
          problem: "After sign-in the Overview or the phone page opened instead of Home.",
          fix: "That is intended: Management and the Global Admin start on the Overview, Technician and Installation on the phone home. Home is for the other roles.",
        },
        {
          problem: "The CRM opened in the wrong language.",
          fix: "After sign-in the CRM opens in the language saved in your account. Change it in the user menu (top right), under Language: the choice is kept for your next sign-ins.",
        },
      ],
    },
  },
};
