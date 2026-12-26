import type { HelpArticle } from "../engine/article";

/** Administration > Telegram: Telegram Groups and Telegram Users (ADR-063, F12). */
export const adminTelegram: HelpArticle = {
  id: "admin-telegram",
  section: "administration",
  routes: ["/admin/telegram", "/admin/telegram/users"],
  permissions: ["telegram.chats.manage", "telegram.users.read"],
  related: ["servicing-queries", "installation-queries", "profile", "users"],
  screenshots: ["groups", "users"],
  guides: [
    {
      id: "approve-group",
      howTo: 0,
      permissions: ["telegram.chats.manage"],
      steps: [
        { textStep: 1, page: "/admin/telegram", target: "telegram.group-approve" },
        { textStep: 2, page: "/admin/telegram", target: "telegram-group-approve.context" },
        { textStep: 3, page: "/admin/telegram", target: "telegram-group-approve.submit" },
      ],
    },
    {
      id: "block-group",
      howTo: 1,
      permissions: ["telegram.chats.manage"],
      steps: [
        { textStep: 0, page: "/admin/telegram", target: "telegram.group-block" },
        { textStep: 0, page: "/admin/telegram", target: "telegram.group-block-yes" },
      ],
    },
    {
      id: "unlink-telegram",
      howTo: 2,
      permissions: ["telegram.users.read", "telegram.chats.manage"],
      steps: [
        { textStep: 1, page: "/admin/telegram/users", target: "telegram.unlink" },
        { textStep: 1, page: "/admin/telegram/users", target: "telegram.unlink-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Telegram",
      captions: [
        "Группы Telegram: группы, в которые добавлен бот, их статус, контекст и кнопки в строке.",
        "Пользователи Telegram: сотрудники, привязавшие свой Telegram, по командам.",
      ],
      purpose:
        "Здесь настраивается работа CRM с Telegram. На странице «Группы Telegram» вы решаете, из каких групп бот сохраняет отчёты техников и монтажников и куда они попадают. На странице «Пользователи Telegram» видно, кто из сотрудников привязал свой Telegram.",
      access: [
        "Группы одобряют и блокируют Главный Администратор и Администратор.",
        "Страницу «Пользователи Telegram» видят также Руководство, Руководитель Обслуживания, Руководитель Проектов и Начальник монтажа, но только для просмотра.",
        "Отвязать чужой аккаунт могут только те, кто управляет группами (Главный Администратор и Администратор).",
        "Если у вас нет права на группы, ссылка «Telegram» в меню сразу открывает «Пользователи Telegram».",
      ],
      screen: [
        {
          label: "Группы Telegram / Пользователи Telegram",
          text: "Две страницы раздела. Вкладка видна, только если у вас есть доступ к обеим.",
        },
        {
          label: "Список групп",
          text: "Группа, Статус, Контекст, Бот и дата, когда бот был добавлен. В колонке «Бот» отметка «Удалён» значит, что бота убрали из группы, а «Не администратор: не может удалять сообщения» значит, что в группе обслуживания бот не сможет убирать сообщения закрытых визитов.",
        },
        {
          label: "Одобрить / Сменить контекст / Заблокировать",
          text: "Кнопки в строке группы. «Одобрить» открывает выбор контекста, у одобренной группы та же кнопка называется «Сменить контекст». «Заблокировать» останавливает сохранение сообщений.",
        },
        {
          label: "Обслуживание / Монтаж / Другие",
          text: "Команды. В команду человек попадает по роли (руководитель обслуживания и техник — Обслуживание, руководитель проектов и монтаж — Монтаж) и по группам, в которых он писал. Один человек может быть в обеих командах. «Другие» — те, кто не в команде.",
        },
        {
          label: "Список пользователей",
          text: "Имя, Роль, имя в Telegram, Группы, где человек писал, дата привязки и Последнее сообщение.",
        },
        {
          label: "Отвязать",
          text: "Снимает привязку Telegram у сотрудника. Кнопка видна только тем, кто управляет группами.",
        },
      ],
      howTo: [
        {
          title: "Как подключить новую группу",
          steps: [
            "Добавьте бота CRM в группу Telegram. Группа появится в списке со статусом «Ожидает».",
            "Нажмите «Одобрить» в строке группы.",
            "Выберите контекст: «Обслуживание» — отчёты о лифтах попадают в «Запросы обслуживания»; «Монтаж» — отчёты о проектах попадают в «Запросы монтажа».",
            "Сохраните. С этого момента бот сохраняет отчёты из группы и сообщает об этом в группе.",
          ],
          note: "Пока группа не одобрена, из неё ничего не сохраняется. Для группы обслуживания сделайте бота администратором группы с правом удалять сообщения.",
        },
        {
          title: "Как остановить группу",
          steps: [
            "Нажмите «Заблокировать» в строке группы и подтвердите.",
            "Бот остаётся в группе, но ничего оттуда не сохраняет. Позже группу можно снова одобрить.",
          ],
        },
        {
          title: "Как отвязать Telegram сотрудника",
          steps: [
            "Откройте «Пользователи Telegram» и найдите человека во вкладке его команды.",
            "Нажмите «Отвязать» и подтвердите.",
            "Его следующее сообщение в Telegram будет считаться сообщением постороннего, пока он не привяжет аккаунт снова.",
          ],
          note: "Каждый привязывает свой Telegram сам: меню справа вверху > Профиль > «Привязать Telegram».",
        },
      ],
      statuses: [
        {
          label: "Ожидает",
          text: "Бот добавлен в группу, но её ещё не одобрили. Ничего не сохраняется.",
        },
        { label: "Одобрена", text: "Бот сохраняет отчёты из группы по выбранному контексту." },
        { label: "Заблокирована", text: "Бот в группе, но ничего не сохраняет." },
      ],
      mistakes: [
        {
          problem: "Техник пишет в группу, но в CRM ничего не появляется.",
          fix: "Проверьте, что группа одобрена с нужным контекстом и что Telegram техника привязан: он должен быть в списке «Пользователи Telegram».",
        },
        {
          problem: "Отчёты о лифтах попадают в «Запросы монтажа».",
          fix: "У группы выбран не тот контекст. Нажмите «Сменить контекст» и выберите «Обслуживание».",
        },
      ],
    },
    ro: {
      title: "Telegram",
      captions: [
        "Grupuri Telegram: grupurile în care a fost adăugat botul, starea, contextul și butoanele din rând.",
        "Utilizatori Telegram: angajații care și-au legat contul Telegram, pe echipe.",
      ],
      purpose:
        "Aici se configurează legătura CRM-ului cu Telegram. Pe pagina Grupuri Telegram decideți din ce grupuri botul păstrează rapoartele tehnicienilor și montatorilor și unde ajung ele. Pe pagina Utilizatori Telegram vedeți care angajați și-au legat contul Telegram.",
      access: [
        "Grupurile le aprobă și le blochează Administratorul Global și Administratorul.",
        "Pagina Utilizatori Telegram o văd și Conducerea, Șeful Deservire, Managerul De Proiect și Șeful Montaj, doar pentru vizualizare.",
        "Contul altcuiva îl pot deconecta doar cei care gestionează grupurile (Administratorul Global și Administratorul).",
        "Dacă nu aveți drept pe grupuri, legătura „Telegram” din meniu deschide direct Utilizatori Telegram.",
      ],
      screen: [
        {
          label: "Grupuri Telegram / Utilizatori Telegram",
          text: "Cele două pagini ale secțiunii. Fila se vede doar dacă aveți acces la amândouă.",
        },
        {
          label: "Lista grupurilor",
          text: "Grup, Stare, Context, Bot și data când a fost adăugat botul. În coloana Bot, „Scos” înseamnă că botul a fost scos din grup, iar „Nu e administrator: nu poate șterge mesaje” înseamnă că într-un grup de mentenanță botul nu poate șterge mesajele vizitelor închise.",
        },
        {
          label: "Aprobă / Schimbă contextul / Blochează",
          text: "Butoanele din rândul grupului. „Aprobă” deschide alegerea contextului; la un grup aprobat același buton se numește „Schimbă contextul”. „Blochează” oprește păstrarea mesajelor.",
        },
        {
          label: "Mentenanță / Montaj / Alții",
          text: "Echipele. O persoană intră în echipă după rol (Șef Deservire și Tehnician la Mentenanță, Manager De Proiect și Montaj la Montaj) și după grupurile în care a scris. O persoană poate fi în ambele echipe. „Alții” sunt cei fără echipă.",
        },
        {
          label: "Lista utilizatorilor",
          text: "Nume, Rol, numele din Telegram, Grupuri în care a scris, data legării și Ultimul mesaj.",
        },
        {
          label: "Deconectează",
          text: "Scoate legătura Telegram a angajatului. Butonul se vede doar celor care gestionează grupurile.",
        },
      ],
      howTo: [
        {
          title: "Cum conectați un grup nou",
          steps: [
            "Adăugați botul CRM într-un grup Telegram. Grupul apare în listă cu starea „În așteptare”.",
            "Apăsați „Aprobă” în rândul grupului.",
            "Alegeți contextul: „Mentenanță” — rapoartele despre lifturi ajung în Interogări Mentenanță; „Montaj” — rapoartele despre proiecte ajung în Interogări Montaj.",
            "Salvați. De acum botul păstrează rapoartele din grup și anunță grupul.",
          ],
          note: "Până nu e aprobat, din grup nu se păstrează nimic. Într-un grup de mentenanță faceți botul administrator al grupului, cu dreptul de a șterge mesaje.",
        },
        {
          title: "Cum opriți un grup",
          steps: [
            "Apăsați „Blochează” în rândul grupului și confirmați.",
            "Botul rămâne în grup, dar nu păstrează nimic de acolo. Mai târziu grupul poate fi aprobat din nou.",
          ],
        },
        {
          title: "Cum deconectați contul Telegram al unui angajat",
          steps: [
            "Deschideți Utilizatori Telegram și găsiți persoana în fila echipei sale.",
            "Apăsați „Deconectează” și confirmați.",
            "Următorul său mesaj Telegram este tratat ca al unui străin, până își leagă din nou contul.",
          ],
          note: "Fiecare își leagă singur contul: meniul din dreapta sus > Profil > „Leagă Telegram”.",
        },
      ],
      statuses: [
        {
          label: "În așteptare",
          text: "Botul e în grup, dar grupul nu a fost aprobat. Nu se păstrează nimic.",
        },
        { label: "Aprobat", text: "Botul păstrează rapoartele din grup după contextul ales." },
        { label: "Blocat", text: "Botul e în grup, dar nu păstrează nimic." },
      ],
      mistakes: [
        {
          problem: "Tehnicianul scrie în grup, dar în CRM nu apare nimic.",
          fix: "Verificați că grupul este aprobat cu contextul potrivit și că tehnicianul și-a legat contul Telegram: trebuie să fie în lista Utilizatori Telegram.",
        },
        {
          problem: "Rapoartele despre lifturi ajung în Interogări Montaj.",
          fix: "Grupul are alt context. Apăsați „Schimbă contextul” și alegeți „Mentenanță”.",
        },
      ],
    },
    en: {
      title: "Telegram",
      captions: [
        "Telegram Groups: the groups the bot was added to, their status, context and the row buttons.",
        "Telegram Users: staff who linked their Telegram account, by team.",
      ],
      purpose:
        "This is where the CRM's work with Telegram is set up. On Telegram Groups you decide which groups the bot keeps technicians' and installers' reports from, and where those reports go. On Telegram Users you see which staff members linked their Telegram account.",
      access: [
        "The Global Admin and the Administrator approve and block groups.",
        "Management, the Head Of Servicing, the Project Manager and the Head Of Installation also see Telegram Users, read-only.",
        "Only those who manage groups (the Global Admin and the Administrator) can unlink someone's account.",
        "Without the right to manage groups, the menu's “Telegram” link opens Telegram Users directly.",
      ],
      screen: [
        {
          label: "Telegram Groups / Telegram Users",
          text: "The two pages of this section. The tabs show only when you can open both.",
        },
        {
          label: "Group list",
          text: "Group, Status, Context, Bot and the date the bot was added. In the Bot column, “Removed” means the bot was taken out of the group, and “Not an admin: can't delete messages” means that in a Maintenance group the bot can't clear the messages of closed visits.",
        },
        {
          label: "Approve / Change context / Block",
          text: "The buttons in a group's row. “Approve” opens the choice of context; on an approved group the same button reads “Change context”. “Block” stops keeping messages.",
        },
        {
          label: "Maintenance / Installation / Other",
          text: "The teams. A person joins a team by role (Head Of Servicing and Technician: Maintenance; Project Manager and Installation: Installation) and by the groups they wrote in. One person can be in both teams. “Other” lists those in neither.",
        },
        {
          label: "User list",
          text: "Name, Role, Telegram name, the Groups they wrote in, when they Linked and their Last message.",
        },
        {
          label: "Unlink",
          text: "Removes a staff member's Telegram link. Only those who manage groups see this button.",
        },
      ],
      howTo: [
        {
          title: "How to connect a new group",
          steps: [
            "Add the CRM bot to a Telegram group. The group appears in the list as “Pending”.",
            "Press “Approve” in the group's row.",
            "Pick the context: “Maintenance” sends reports about elevators to Maintenance Queries; “Installation” sends reports about projects to Installation Queries.",
            "Save. From now on the bot keeps the reports sent in the group and tells the group so.",
          ],
          note: "Until a group is approved, nothing from it is kept. In a Maintenance group, make the bot a group admin allowed to delete messages.",
        },
        {
          title: "How to stop a group",
          steps: [
            "Press “Block” in the group's row and confirm.",
            "The bot stays in the group but keeps nothing sent there. You can approve the group again later.",
          ],
        },
        {
          title: "How to unlink a staff member's Telegram",
          steps: [
            "Open Telegram Users and find the person on their team's tab.",
            "Press “Unlink” and confirm.",
            "Their next Telegram message is treated as a stranger's until they link again.",
          ],
          note: "Each person links their own account: menu at the top right > Profile > Link Telegram.",
        },
      ],
      statuses: [
        {
          label: "Pending",
          text: "The bot is in the group, but nobody approved it yet. Nothing is kept.",
        },
        { label: "Approved", text: "The bot keeps the group's reports, by the chosen context." },
        { label: "Blocked", text: "The bot is in the group but keeps nothing." },
      ],
      mistakes: [
        {
          problem: "A technician writes in the group, but nothing shows up in the CRM.",
          fix: "Check that the group is approved with the right context and that the technician linked their Telegram: they must be on Telegram Users.",
        },
        {
          problem: "Reports about elevators land in Installation Queries.",
          fix: "The group has the wrong context. Press “Change context” and pick “Maintenance”.",
        },
      ],
    },
  },
};
