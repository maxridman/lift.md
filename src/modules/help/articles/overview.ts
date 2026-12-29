import type { HelpArticle } from "../engine/article";

/** Overview > Overview: the management overview (M7, ADR-060; ADR-100 help). */
export const overview: HelpArticle = {
  id: "overview",
  section: "overview",
  routes: ["/overview"],
  permissions: ["reporting.overview.read"],
  related: ["home", "receivables", "stops", "parts", "billing-periods", "bank", "projects"],
  screenshots: ["top", "money", "more"],
  text: {
    ru: {
      title: "Обзор",
      purpose:
        "Обзор — сводка компании для руководства на одной странице: что требует внимания сегодня, долги клиентов, прогноз денег, бухгалтерия, простои лифтов, проекты и продажи. Каждая цифра — ссылка: она открывает список, из которого взята, уже с нужным фильтром.",
      access: [
        "Окно видят Руководство и Главный Администратор. Для них «Главная» сразу открывает «Обзор».",
        "Каждая карточка видна, только если у вас есть доступ к её источнику: например, долги — с доступом к биллингу, расходы — с доступом к банку. Если нет ни одной, окно пишет «Пока нечего показать».",
        "Кнопка «Обновить Сейчас» есть у тех, кому разрешено обновлять обзор (Руководство и Главный Администратор).",
        "Менять в этом окне ничего нельзя: это только просмотр.",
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
          label: "Что Нового",
          text: "Последние новости компании и обновления CRM, со ссылкой «Все Новости».",
        },
        {
          label: "Требует Внимания",
          text: "Открытые дела, посчитанные прямо сейчас: неудачные загрузки e-Factura, акты на проверку, этапы оплаты без счёта, банковские платежи на проверку, остановки и запчасти на одобрении, просроченные заказы и задачи, предложения на одобрении. Каждая строка открывает свой список. Пустые строки не показываются.",
        },
        {
          label: "Ключевые цифры",
          text: "«Просроченная Задолженность» (и у скольких клиентов), «Должны Клиентам» (переплаты и нераспределённые платежи), «Остановлено Лифтов Сейчас» и «Новые Лиды» за 30 дней. Нажмите на карточку, чтобы открыть список.",
        },
        {
          label: "Должники",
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
            "В карточке «Должники» посмотрите крупнейших должников или нажмите на отдел.",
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
      ],
      mistakes: [
        {
          problem: "Сверху жёлтое «Данные могут быть устаревшими».",
          fix: "Ночной расчёт не прошёл или был давно. Нажмите «Обновить Сейчас». Если не удалось снова, администраторы уже получили уведомление.",
        },
        {
          problem: "После «Обновить Сейчас» пришло сообщение, что нужно подождать.",
          fix: "Обзор недавно уже обновляли. Подождите минуту и нажмите ещё раз.",
        },
        {
          problem: "Нет карточки, которую видит коллега.",
          fix: "Карточка видна только с доступом к её источнику. Попросите Главного Администратора добавить нужное право вашей роли.",
        },
      ],
      captions: [
        "Верх «Обзора»: обновление, время расчёта, новости и «Требует Внимания».",
        "Ключевые цифры, должники, прогноз денег, бухгалтерия и дни простоя.",
        "Проекты по этапам, воронка продаж и что мы должны.",
      ],
    },
    ro: {
      title: "Prezentare Generală",
      purpose:
        "Prezentarea Generală este rezumatul companiei pentru conducere, pe o singură pagină: ce necesită atenție azi, datoriile clienților, prognoza banilor, contabilitatea, opririle ascensoarelor, proiectele și vânzările. Fiecare cifră este o legătură: deschide lista din care provine, deja filtrată.",
      access: [
        "Fereastra o văd Conducerea și Administratorul Global. Pentru ei pagina Acasă deschide direct Prezentarea Generală.",
        "Fiecare card apare doar dacă aveți acces la sursa lui: de exemplu, datoriile cu acces la facturare, cheltuielile cu acces la bancă. Dacă nu apare niciunul, fereastra scrie „Nimic de afișat încă”.",
        "Butonul „Actualizează Acum” îl au cei care au voie să actualizeze prezentarea (Conducerea și Administratorul Global).",
        "În această fereastră nu se modifică nimic: este doar pentru vizualizare.",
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
          label: "Ce E Nou",
          text: "Ultimele noutăți ale companiei și actualizările CRM, cu legătura „Toate Noutățile”.",
        },
        {
          label: "Necesită Atenție",
          text: "Lucrurile deschise, numărate chiar acum: încărcări e-Factura eșuate, acte de verificat, etape de plată nefacturate, plăți bancare de verificat, opriri și piese în așteptarea aprobării, comenzi și sarcini depășite, oferte de aprobat. Fiecare rând deschide lista lui. Rândurile goale nu apar.",
        },
        {
          label: "Cifrele cheie",
          text: "„Creanțe Restante” (și la câți clienți), „Datorate Clienților” (supraplăți și plăți nealocate), „Lifturi Oprite Acum” și „Lead-uri Noi” din ultimele 30 de zile. Apăsați pe card pentru a deschide lista.",
        },
        {
          label: "Debitori",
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
            "În cardul „Debitori”, uitați-vă la cei mai mari debitori sau apăsați pe un departament.",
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
      ],
      mistakes: [
        {
          problem: "Sus apare avertismentul galben „Cifrele pot fi depășite”.",
          fix: "Calculul de noapte nu a reușit sau a fost demult. Apăsați „Actualizează Acum”. Dacă eșuează din nou, administratorii au primit deja o notificare.",
        },
        {
          problem: "După „Actualizează Acum” apare mesajul că trebuie să așteptați.",
          fix: "Prezentarea a fost actualizată de curând. Așteptați un minut și apăsați din nou.",
        },
        {
          problem: "Lipsește un card pe care îl vede un coleg.",
          fix: "Un card apare doar cu acces la sursa lui. Rugați Administratorul Global să adauge dreptul necesar rolului dvs.",
        },
      ],
      captions: [
        "Partea de sus: actualizare, ora calculului, noutăți și „Necesită Atenție”.",
        "Cifrele cheie, debitori, prognoza numerarului, contabilitate și zile de oprire.",
        "Proiecte pe etape, pâlnia de vânzări și ce datorăm.",
      ],
    },
    en: {
      title: "Overview",
      purpose:
        "The Overview is the company summary for management on one page: what needs attention today, client debts, the cash forecast, accounting, elevator stops, projects and sales. Every figure is a link: it opens the list it came from, already filtered.",
      access: [
        "Management and the Global Admin see this window. For them, Home opens the Overview straight away.",
        "Each card shows only if you may see its source: debts need billing access, spending needs bank access, and so on. If none shows, the window says “Nothing to show yet”.",
        "The “Refresh Now” button is there for those allowed to refresh the overview (Management and the Global Admin).",
        "Nothing can be changed in this window: it is for reading only.",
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
          label: "What's New",
          text: "The latest company news and CRM updates, with an “All News” link.",
        },
        {
          label: "Needs Attention",
          text: "Open items counted right now: failed e-Factura uploads, statements to check, payment milestones not billed, bank payments to review, stops and spare parts waiting for approval, late supplier orders and tasks, offers waiting for approval. Each line opens its list. Lines with nothing in them are left out.",
        },
        {
          label: "Key figures",
          text: "“Overdue Receivables” (and how many clients), “Owed to Clients” (overpayments and unallocated payments), “Elevators Stopped Now” and “New Leads” of the last 30 days. Press a card to open its list.",
        },
        {
          label: "Debtors",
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
            "On the Debtors card, look at the largest debtors or press a department.",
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
      ],
      mistakes: [
        {
          problem: "A yellow “The figures may be out of date” warning is at the top.",
          fix: "The night run failed or was long ago. Press “Refresh Now”. If it fails again, the administrators have already been told.",
        },
        {
          problem: "After “Refresh Now” a message says to wait.",
          fix: "The overview was refreshed a moment ago. Wait a minute and press it again.",
        },
        {
          problem: "A card a colleague sees is missing for me.",
          fix: "A card shows only with access to its source. Ask the Global Admin to add the right to your role.",
        },
      ],
      captions: [
        "The top of the Overview: refresh, the figures' time, news and Needs Attention.",
        "The key figures, debtors, the cash forecast, accounting and idle days.",
        "Projects by stage, the sales pipeline and what we owe.",
      ],
    },
  },
};
