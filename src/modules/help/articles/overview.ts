import type { HelpArticle } from "../engine/article";

/** Overview > Overview: management's start page (M7, ADR-060; ADR-117 blocks and Customize). */
export const overview: HelpArticle = {
  id: "overview",
  section: "overview",
  routes: ["/overview"],
  permissions: ["reporting.overview.read"],
  related: ["home", "receivables", "stops", "parts", "billing-periods", "bank", "projects"],
  screenshots: ["top", "money", "customize", "details", "work", "teams"],
  text: {
    ru: {
      title: "Обзор",
      purpose:
        "Обзор — стартовая страница руководства: новости, главные цифры, что требует внимания, ваши задачи и встречи на сегодня, деньги и главные должники. Каждая цифра — ссылка: она открывает список, из которого взята, уже с нужным фильтром. Блоки можно переставить и скрыть под себя.",
      access: [
        "Окно видят Руководство и Главный Администратор. Для них «Главная» сразу открывает «Обзор».",
        "Каждый блок виден, только если у вас есть доступ к его источнику: например, долги — с доступом к биллингу, расходы — с доступом к банку.",
        "Кнопка «Обновить Сейчас» есть у тех, кому разрешено обновлять обзор (Руководство и Главный Администратор).",
        "Кнопка «Настроить» есть у каждого. Она меняет страницу только для вас: коллеги видят свою.",
      ],
      screen: [
        {
          label: "Обновить Сейчас",
          text: "Пересчитывает цифры, не дожидаясь ночи. Страница обновится сама, когда расчёт закончится. Повторно нажать можно через минуту.",
        },
        {
          label: "Данные на",
          text: "Когда цифры были рассчитаны. Деньги и графики считаются каждую ночь в 02:30. Если расчёт старше суток или последний не удался, сверху появится жёлтое предупреждение «Данные могут быть устаревшими».",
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
          text: "До четырёх цифр по вашей работе. Для руководства: «Просроченная Задолженность», «Оплачено за месяц» (сколько процентов от выставленного за последний месяц со счетами уже оплачено), «Остановлено Лифтов Сейчас» в сравнении с прошлой неделей и «Новые Лиды» за 30 дней. Если показать какую-то нечего, её место занимает следующая. Нажмите на карточку, чтобы открыть список.",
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
          label: "Выставлено и Получено",
          text: "Сколько выставлено за каждый из последних шести месяцев и сколько из этого уже оплачено.",
        },
        {
          label: "Главные Должники",
          text: "Клиенты с самой большой просроченной суммой и сколько дней просрочки. Имя открывает страницу клиента в биллинге.",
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
        {
          label: "Должники Подробно",
          text: "Неоплаченные акты и задолженности по срокам просрочки, долги по отделам и пять крупнейших должников с самым ранним сроком. Одобренные отсрочки переносят срок оплаты.",
        },
        {
          label: "Прогноз Денежных Средств",
          text: "Текущий месяц и два следующих: абонплата, поступления по срокам, этапы оплаты, средние расходы и итог. Договоры с квартальным актом учитываются сразу за три месяца, после конца квартала. Ниже — сколько просрочено и под риском, этапы без даты и расходы без категории.",
        },
        {
          label: "Бухгалтерия",
          text: "Последний закрытый месяц, статус текущего месяца, следующее изменение НДС и график «Выставлено и получено по месяцам».",
        },
        {
          label: "Дни Простоя",
          text: "Подтверждённые дни простоя лифтов по месяцам за последние 12 месяцев.",
        },
        {
          label: "Проекты по Этапам",
          text: "Сколько активных и приостановленных проектов на каждом этапе. Строка открывает список проектов с этим этапом.",
        },
        {
          label: "Воронка Продаж",
          text: "Открытые возможности по этапам с их оценочной стоимостью в леях и новые лиды по источникам.",
        },
        {
          label: "Что Мы Должны",
          text: "Кредиты клиентам, открытые заказы поставщикам (сколько просрочено) и расходы прошлого месяца по категориям банка.",
        },
        {
          label: "Закрытие Месяца",
          text: "Сколько актов месяца одобрено и отправлено и что ещё мешает закрыть месяц.",
        },
        {
          label: "Остановленные Лифты",
          text: "Лифты, которые стоят сейчас: дольше всех стоящие сверху, с адресом, причиной и числом дней. «Панель Лифтов» открывает все.",
        },
        {
          label: "Техники Сегодня",
          text: "Кто сколько лифтов из графика обслуживания уже посетил сегодня и какой следующий.",
        },
        { label: "Монтаж Сегодня", text: "Кто сегодня на каком проекте по графику монтажа." },
      ],
      howTo: [
        {
          title: "Как начать день с «Обзора»",
          steps: [
            "Откройте CRM: руководство попадает сюда сразу.",
            "Посмотрите «Требует Внимания» и откройте строки, которые относятся к вам или вашим людям.",
            "Проверьте «Просроченная Задолженность» и «Остановлено Лифтов Сейчас».",
          ],
        },
        {
          title: "Как найти, кто именно должен",
          steps: [
            "В блоке «Главные Должники» посмотрите, у кого самая большая просрочка. Долги по отделам и по срокам — в блоке «Должники Подробно»: верните его через «Настроить».",
            "Нажмите на имя клиента: откроется его страница в биллинге с долгами и платежами.",
          ],
        },
        {
          title: "Как получить свежие цифры",
          steps: [
            "Нажмите «Обновить Сейчас» вверху справа.",
            "Дождитесь, пока страница обновится сама, и проверьте время в «Данные на».",
          ],
          note: "«Требует Внимания» всегда считается в реальном времени; обновлять нужно только деньги и графики.",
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
          problem: "Сверху жёлтое «Данные могут быть устаревшими».",
          fix: "Ночной расчёт не прошёл или был давно. Нажмите «Обновить Сейчас». Если не удалось снова, администраторы уже получили уведомление.",
        },
        {
          problem: "После «Обновить Сейчас» пришло сообщение, что нужно подождать.",
          fix: "Обзор недавно уже обновляли. Подождите минуту и нажмите ещё раз.",
        },
        {
          problem: "Нет блока, который видит коллега, даже среди скрытых.",
          fix: "Карточка видна только с доступом к её источнику. Попросите Главного Администратора добавить нужное право вашей роли.",
        },
      ],
      captions: [
        "Верх «Обзора»: новости, главные цифры, «Требует Внимания», «Мои Задачи» и «Сегодня».",
        "Выставлено и получено по месяцам и главные должники.",
        "Режим настройки: скрытые блоки, ручки и стрелки, «Готово».",
        "Дополнительные блоки: должники подробно, прогноз денег, бухгалтерия и дни простоя.",
        "Проекты по этапам, воронка продаж, что мы должны и закрытие месяца.",
        "Остановленные лифты, техники и монтаж сегодня.",
      ],
    },
    ro: {
      title: "Prezentare Generală",
      purpose:
        "Prezentarea Generală este pagina de start a conducerii: noutăți, cifrele principale, ce necesită atenție, sarcinile și întâlnirile dvs. de azi, banii și debitorii principali. Fiecare cifră este o legătură: deschide lista din care provine, deja filtrată. Blocurile se pot muta și ascunde după nevoile dvs.",
      access: [
        "Fereastra o văd Conducerea și Administratorul Global. Pentru ei pagina Acasă deschide direct Prezentarea Generală.",
        "Fiecare bloc apare doar dacă aveți acces la sursa lui: de exemplu, datoriile cu acces la facturare, cheltuielile cu acces la bancă.",
        "Butonul „Actualizează Acum” îl au cei care au voie să actualizeze prezentarea (Conducerea și Administratorul Global).",
        "Butonul „Personalizează” îl are oricine. Schimbă pagina doar pentru dvs.: colegii o văd pe a lor.",
      ],
      screen: [
        {
          label: "Actualizează Acum",
          text: "Recalculează cifrele fără să așteptați noaptea. Pagina se reîncarcă singură când calculul e gata. Puteți apăsa din nou după un minut.",
        },
        {
          label: "Cifre la",
          text: "Când au fost calculate cifrele. Banii și graficele se calculează în fiecare noapte la 02:30. Dacă calculul e mai vechi de o zi sau ultimul a eșuat, sus apare avertismentul galben „Cifrele pot fi depășite”.",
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
          text: "Până la patru cifre despre munca dvs. Pentru conducere: „Creanțe Restante”, „Achitat pentru lună” (cât la sută din suma facturată pentru ultima lună cu facturi este deja achitat), „Ascensoare Oprite Acum” față de săptămâna trecută și „Lead-uri Noi” din ultimele 30 de zile. Dacă una nu are ce arăta, locul ei îl ia următoarea. Apăsați pe card pentru a deschide lista.",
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
          label: "Facturat și Încasat",
          text: "Cât s-a facturat pentru fiecare din ultimele șase luni și cât s-a achitat deja din acea sumă.",
        },
        {
          label: "Debitorii Principali",
          text: "Clienții cu cea mai mare sumă restantă și câte zile de întârziere au. Numele deschide pagina clientului din facturare.",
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
        {
          label: "Debitori în Detaliu",
          text: "Acte și creanțe neachitate după zilele de întârziere, datoriile pe departamente și cei cinci mari debitori, cu cea mai veche scadență. Amânările aprobate mută termenul.",
        },
        {
          label: "Prognoza Numerarului",
          text: "Luna curentă și următoarele două: abonamente, creanțe ce devin scadente, etape de plată, cheltuieli medii și net. Contractele cu act trimestrial intră cu trei luni deodată, după sfârșitul trimestrului. Dedesubt: ce e restant și cu risc, etapele fără dată și cheltuielile necategorisite.",
        },
        {
          label: "Contabilitate",
          text: "Ultima lună închisă, statusul lunii curente, următoarea schimbare TVA și graficul „Facturat și încasat pe lună”.",
        },
        {
          label: "Zile de Oprire",
          text: "Zilele de oprire confirmate ale ascensoarelor, pe lună, în ultimele 12 luni.",
        },
        {
          label: "Proiecte pe Etape",
          text: "Câte proiecte active și suspendate sunt la fiecare etapă. Rândul deschide lista proiectelor din acea etapă.",
        },
        {
          label: "Pâlnia de Vânzări",
          text: "Oportunitățile deschise pe etape, cu valoarea estimată în lei, și lead-urile noi după sursă.",
        },
        {
          label: "Ce Datorăm",
          text: "Credite către clienți, comenzile deschise la furnizori (câte sunt întârziate) și cheltuielile lunii trecute pe categoriile băncii.",
        },
        {
          label: "Închiderea Lunii",
          text: "Câte acte ale lunii sunt aprobate și trimise și ce mai împiedică închiderea lunii.",
        },
        {
          label: "Ascensoare Oprite",
          text: "Ascensoarele oprite acum, cele oprite de mai mult timp primele, cu adresa, motivul și numărul de zile. „Panoul Ascensoarelor” le deschide pe toate.",
        },
        {
          label: "Tehnicienii Astăzi",
          text: "Câte ascensoare din graficul de mentenanță a vizitat azi fiecare și care urmează.",
        },
        {
          label: "Montajul Astăzi",
          text: "Cine lucrează azi la ce proiect, după graficul de montaj.",
        },
      ],
      howTo: [
        {
          title: "Cum începeți ziua cu Prezentarea Generală",
          steps: [
            "Deschideți CRM-ul: conducerea ajunge direct aici.",
            "Uitați-vă la „Necesită Atenție” și deschideți rândurile care vă privesc pe dvs. sau oamenii dvs.",
            "Verificați „Creanțe Restante” și „Lifturi Oprite Acum”.",
          ],
        },
        {
          title: "Cum aflați cine anume datorează",
          steps: [
            "În blocul „Debitorii Principali” vedeți cine are cea mai mare restanță. Datoriile pe departamente și pe termene sunt în blocul „Debitori în Detaliu”: aduceți-l înapoi din „Personalizează”.",
            "Apăsați pe numele clientului: se deschide pagina lui din facturare, cu datorii și plăți.",
          ],
        },
        {
          title: "Cum obțineți cifre proaspete",
          steps: [
            "Apăsați „Actualizează Acum” în dreapta sus.",
            "Așteptați să se reîncarce pagina singură și verificați ora de la „Cifre la”.",
          ],
          note: "„Necesită Atenție” se numără mereu în timp real; actualizarea privește doar banii și graficele.",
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
          problem: "Sus apare avertismentul galben „Cifrele pot fi depășite”.",
          fix: "Calculul de noapte nu a reușit sau a fost demult. Apăsați „Actualizează Acum”. Dacă eșuează din nou, administratorii au primit deja o notificare.",
        },
        {
          problem: "După „Actualizează Acum” apare mesajul că trebuie să așteptați.",
          fix: "Prezentarea a fost actualizată de curând. Așteptați un minut și apăsați din nou.",
        },
        {
          problem: "Lipsește un bloc pe care îl vede un coleg, chiar și printre cele ascunse.",
          fix: "Un card apare doar cu acces la sursa lui. Rugați Administratorul Global să adauge dreptul necesar rolului dvs.",
        },
      ],
      captions: [
        "Partea de sus: noutăți, cifre principale, „Necesită Atenție”, „Sarcinile Mele” și „Astăzi”.",
        "Facturat și încasat pe luni și debitorii principali.",
        "Modul de personalizare: blocuri ascunse, mânere și săgeți, „Gata”.",
        "Blocuri suplimentare: debitori în detaliu, prognoza numerarului, contabilitate și zile de oprire.",
        "Proiecte pe etape, pâlnia de vânzări, ce datorăm și închiderea lunii.",
        "Ascensoare oprite, tehnicienii și montajul astăzi.",
      ],
    },
    en: {
      title: "Overview",
      purpose:
        "The Overview is management's start page: news, the main figures, what needs attention, your own tasks and meetings of the day, money and the main debtors. Every figure is a link: it opens the list it came from, already filtered. You can move and hide the blocks to suit you.",
      access: [
        "Management and the Global Admin see this window. For them, Home opens the Overview straight away.",
        "Each block shows only if you may see its source: debts need billing access, spending needs bank access, and so on.",
        "The “Refresh Now” button is there for those allowed to refresh the overview (Management and the Global Admin).",
        "Everyone has the “Customize” button. It changes the page only for you: colleagues see their own.",
      ],
      screen: [
        {
          label: "Refresh Now",
          text: "Computes the figures again without waiting for the night. The page updates by itself when it is done. You can press it again after a minute.",
        },
        {
          label: "Figures as of",
          text: "When the figures were computed. Money and charts are computed every night at 02:30. If they are more than a day old or the last run failed, a yellow “The figures may be out of date” warning appears at the top.",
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
          text: "Up to four figures about your work. For management: “Overdue Receivables”, “Paid for” a month (how much of what was billed for the latest billed month is already paid), “Elevators Stopped Now” compared with last week, and “New Leads” of the last 30 days. When one has nothing to show, the next one takes its place. Press a card to open its list.",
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
          label: "Billed and Collected",
          text: "How much was billed for each of the last six months and how much of it is already paid.",
        },
        {
          label: "Main Debtors",
          text: "The clients with the largest overdue amount and how many days late they are. A name opens the client's billing page.",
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
        {
          label: "Debtors in Detail",
          text: "Unpaid statements and receivables by days past due, debt by department and the five largest overdue debtors with their oldest due date. Approved deferrals move the due date.",
        },
        {
          label: "Cash Forecast",
          text: "This month and the next two: servicing fees, receivables falling due, payment milestones, average spending and the net. Contracts with a quarterly statement count three months at once, after the quarter ends. Below it: what is overdue and at risk, milestones with no date and uncategorized spending.",
        },
        {
          label: "Accounting",
          text: "The last closed month, the current month's status, the next VAT change and the “Billed and collected per month” chart.",
        },
        {
          label: "Idle Days",
          text: "Confirmed elevator stop days per month over the last 12 months.",
        },
        {
          label: "Projects by Stage",
          text: "How many active and on-hold projects are at each stage. A line opens the projects list at that stage.",
        },
        {
          label: "Sales Pipeline",
          text: "Open opportunities by stage with their estimated value in lei, and new leads by source.",
        },
        {
          label: "What We Owe",
          text: "Credits to clients, open supplier orders (and how many are late) and last month's spending by bank category.",
        },
        {
          label: "Month Closing",
          text: "How many of the month's statements are approved and sent, and what still keeps the month from closing.",
        },
        {
          label: "Stopped Elevators",
          text: "The elevators stopped now, the longest first, with the address, the reason and the number of days. “Elevator Board” opens them all.",
        },
        {
          label: "Technicians Today",
          text: "How many elevators on the maintenance roster each person has visited today, and which one is next.",
        },
        {
          label: "Installation Today",
          text: "Who is on which project today, from the installation roster.",
        },
      ],
      howTo: [
        {
          title: "How to start the day with the Overview",
          steps: [
            "Open the CRM: management lands here straight away.",
            "Look at Needs Attention and open the lines that concern you or your people.",
            "Check Overdue Receivables and Elevators Stopped Now.",
          ],
        },
        {
          title: "How to find out who owes what",
          steps: [
            "The Main Debtors block shows who is overdue by the most. Debt by department and by days past due is in Debtors in Detail: bring it back with “Customize”.",
            "Press a client's name: their billing page opens with debts and payments.",
          ],
        },
        {
          title: "How to get fresh figures",
          steps: [
            "Press “Refresh Now” at the top right.",
            "Wait until the page updates by itself, then check the time next to “Figures as of”.",
          ],
          note: "Needs Attention is always counted live; only money and charts need a refresh.",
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
          problem: "A yellow “The figures may be out of date” warning is at the top.",
          fix: "The night run failed or was long ago. Press “Refresh Now”. If it fails again, the administrators have already been told.",
        },
        {
          problem: "After “Refresh Now” a message says to wait.",
          fix: "The overview was refreshed a moment ago. Wait a minute and press it again.",
        },
        {
          problem: "A block a colleague sees is missing for me, even among the hidden ones.",
          fix: "A card shows only with access to its source. Ask the Global Admin to add the right to your role.",
        },
      ],
      captions: [
        "The top of the Overview: news, the main figures, Needs Attention, My Tasks and Today.",
        "Billed and collected per month, and the main debtors.",
        "Customizing: hidden blocks, handles and arrows, Done.",
        "More blocks: debtors in detail, the cash forecast, accounting and idle days.",
        "Projects by stage, the sales pipeline, what we owe and month closing.",
        "Stopped elevators, and the technicians and installers of the day.",
      ],
    },
  },
};
