import type { HelpArticle } from "../engine/article";

/** Administration > Shared Inboxes: company mailboxes and their members (M9, ADR-065, ADR-112). */
export const sharedInboxes: HelpArticle = {
  id: "shared-inboxes",
  section: "administration",
  routes: ["/admin/mail"],
  permissions: ["mail.inbox.manage"],
  related: ["mail", "users"],
  screenshots: ["inboxes"],
  guides: [
    {
      id: "connect-shared-zoho",
      howTo: 0,
      permissions: ["mail.inbox.manage"],
      steps: [
        { textStep: 1, page: "/admin/mail", target: "inboxes.connect-zoho" },
        { textStep: 2, page: "/admin/mail", target: "mail-connect-zoho.address" },
        { textStep: 3, page: "/admin/mail", target: "mail-connect-zoho.password" },
        { textStep: 3, page: "/admin/mail", target: "mail-connect-zoho.submit" },
      ],
    },
    {
      id: "connect-shared-inbox",
      howTo: 1,
      permissions: ["mail.inbox.manage"],
      steps: [
        { textStep: 0, page: "/admin/mail", target: "inboxes.connect" },
        { textStep: 1, page: "/admin/mail", target: "mail-connect-shared.address" },
        { textStep: 2, page: "/admin/mail", target: "mail-connect-shared.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Общие Ящики",
      captions: ["Общие ящики: кнопка подключения, карточка ящика и его участники."],
      purpose:
        "Здесь подключаются почтовые ящики компании, например office@lift.md, и выбираются люди, которые их читают. Письма общего ящика видят только его участники, а работают с ними в окне «Почта».",
      access: [
        "Окно видят Главный Администратор и Администратор.",
        "Письма ящика видят только его участники. Главный Администратор тоже не видит их, пока сам не добавлен в участники.",
        "Участником можно сделать только сотрудника, у которого есть доступ к общим ящикам (обычно все офисные роли; у техников и монтажа его нет).",
      ],
      screen: [
        {
          label: "Подключить Общий Ящик",
          text: "Открывает форму: Адрес Ящика и Название. Для Zoho там же вставляют пароль приложения, для Gmail затем открывается Google. Если в CRM включены оба сервиса, здесь две кнопки: «Подключить Ящик Gmail» и «Подключить Ящик Zoho». Кнопка неактивна, если почта в CRM ещё не настроена.",
        },
        {
          label: "Карточка ящика",
          text: "Адрес, Статус, Название и Последняя Синхронизация. Кнопки: «Приостановить» или «Возобновить», «Подключить Снова», если ящик требует внимания, и «Отключить».",
        },
        {
          label: "Участники",
          text: "Кто читает этот ящик. Выберите человека и нажмите «Добавить Участника»; значок рядом с именем убирает участника.",
        },
      ],
      howTo: [
        {
          title: "Как подключить общий ящик Zoho",
          steps: [
            "Войдите в Zoho как сам общий ящик, включите доступ IMAP и создайте пароль приложения (Security, App Passwords).",
            "В CRM нажмите «Подключить Общий Ящик» или «Подключить Ящик Zoho».",
            "Введите адрес ящика (например service@lift.md) и, по желанию, название.",
            "Вставьте пароль приложения и нажмите «Подключить».",
            "Добавьте участников: без них ящик никто не видит.",
          ],
          note: "Ящик должен быть настоящим пользователем Zoho с доступом IMAP. Алиас или группа не подходят.",
        },
        {
          title: "Как подключить общий ящик Gmail",
          steps: [
            "Нажмите «Подключить Общий Ящик» или «Подключить Ящик Gmail».",
            "Введите адрес настоящего ящика Workspace (например office@lift.md) и, по желанию, название.",
            "Нажмите «Перейти в Google», войдите как сам общий ящик и разрешите доступ к Gmail.",
            "Вернувшись в CRM, добавьте участников: без них ящик никто не видит.",
          ],
        },
        {
          title: "Как дать или забрать доступ к ящику",
          steps: [
            "В карточке ящика, в разделе «Участники», выберите человека в списке.",
            "Нажмите «Добавить Участника». Ящик появится у него в окне «Почта».",
            "Чтобы забрать доступ, нажмите «Убрать Участника» рядом с именем.",
          ],
        },
        {
          title: "Как временно остановить или отключить ящик",
          steps: [
            "«Приостановить» останавливает синхронизацию; «Возобновить» запускает её снова.",
            "«Отключить» прекращает чтение ящика и отказывается от доступа. Письма остаются в Zoho или Gmail. Пароль приложения удалите и в Zoho.",
          ],
        },
      ],
      statuses: [
        {
          label: "Подключается",
          text: "CRM проверяет доступ, или вход в Google не закончен. Если статус не меняется, нажмите «Подключить Снова».",
        },
        { label: "Активен", text: "Ящик синхронизируется." },
        { label: "Приостановлен", text: "Синхронизация остановлена кнопкой «Приостановить»." },
        {
          label: "Требует внимания",
          text: "Ошибка доступа. Причина указана в карточке; обычно помогает «Подключить Снова».",
        },
        { label: "Отключён", text: "Ящик больше не читается." },
      ],
      mistakes: [
        {
          problem: "Коллега не видит общий ящик в «Почте».",
          fix: "Добавьте его в «Участники» этого ящика. Если его нет в списке, у его роли нет доступа к общим ящикам.",
        },
        {
          problem: "Подключился мой личный ящик вместо общего.",
          fix: "В Google или Zoho нужно входить именно как общий ящик (office@...), а не под своим адресом. Отключите ящик и подключите снова.",
        },
      ],
    },
    ro: {
      title: "Cutii Poștale Comune",
      captions: ["Cutii poștale comune: butonul de conectare, cardul cutiei și membrii ei."],
      purpose:
        "Aici se conectează cutiile poștale ale companiei, de exemplu office@lift.md, și se aleg persoanele care le citesc. E-mailurile unei cutii comune le văd doar membrii ei, iar lucrul cu ele se face în fereastra Mail.",
      access: [
        "Fereastra o văd Administratorul Global și Administratorul.",
        "E-mailurile cutiei le văd doar membrii ei. Nici Administratorul Global nu le vede până nu se adaugă ca membru.",
        "Membru poate fi doar un angajat cu acces la cutiile comune (de obicei toate rolurile de birou; tehnicienii și montajul nu îl au).",
      ],
      screen: [
        {
          label: "Conectează Cutie Comună",
          text: "Deschide formularul: Adresa Cutiei Poștale și Nume. Pentru Zoho tot acolo lipiți parola de aplicație, pentru Gmail se deschide apoi Google. Dacă în CRM sunt pornite ambele servicii, aici sunt două butoane: „Conectează Cutie Gmail” și „Conectează Cutie Zoho”. Butonul e inactiv dacă e-mailul nu este încă configurat în CRM.",
        },
        {
          label: "Cardul cutiei",
          text: "Adresă, Stare, Nume și Ultima Sincronizare. Butoane: „Pauză Sincronizare” sau „Reia Sincronizarea”, „Conectează din Nou” când cutia necesită atenție, și „Deconectează”.",
        },
        {
          label: "Membri",
          text: "Cine citește această cutie. Alegeți o persoană și apăsați „Adaugă Membru”; pictograma de lângă nume elimină membrul.",
        },
      ],
      howTo: [
        {
          title: "Cum conectați o cutie comună Zoho",
          steps: [
            "Autentificați-vă în Zoho chiar cu cutia comună, porniți accesul IMAP și creați o parolă de aplicație (Security, App Passwords).",
            "În CRM apăsați „Conectează Cutie Comună” sau „Conectează Cutie Zoho”.",
            "Introduceți adresa cutiei (de exemplu service@lift.md) și, dacă vreți, un nume.",
            "Lipiți parola de aplicație și apăsați „Conectează”.",
            "Adăugați membrii: fără ei nimeni nu vede cutia.",
          ],
          note: "Cutia trebuie să fie un utilizator Zoho real, cu acces IMAP. Un alias sau un grup nu merge.",
        },
        {
          title: "Cum conectați o cutie comună Gmail",
          steps: [
            "Apăsați „Conectează Cutie Comună” sau „Conectează Cutie Gmail”.",
            "Introduceți adresa unei cutii Workspace reale (de exemplu office@lift.md) și, dacă vreți, un nume.",
            "Apăsați „Continuă la Google”, autentificați-vă chiar cu cutia comună și permiteți accesul la Gmail.",
            "Înapoi în CRM, adăugați membrii: fără ei nimeni nu vede cutia.",
          ],
        },
        {
          title: "Cum dați sau luați accesul la o cutie",
          steps: [
            "În cardul cutiei, la „Membri”, alegeți persoana din listă.",
            "Apăsați „Adaugă Membru”. Cutia apare la ea în fereastra Mail.",
            "Ca să luați accesul, apăsați „Elimină Membrul” lângă nume.",
          ],
        },
        {
          title: "Cum opriți temporar sau deconectați o cutie",
          steps: [
            "„Pauză Sincronizare” oprește sincronizarea; „Reia Sincronizarea” o pornește din nou.",
            "„Deconectează” oprește citirea cutiei și renunță la acces. E-mailurile rămân în Zoho sau Gmail. Ștergeți parola de aplicație și în Zoho.",
          ],
        },
      ],
      statuses: [
        {
          label: "Se conectează",
          text: "CRM-ul verifică accesul sau autentificarea la Google nu s-a terminat. Dacă starea nu se schimbă, apăsați „Conectează din Nou”.",
        },
        { label: "Activă", text: "Cutia se sincronizează." },
        { label: "Pe pauză", text: "Sincronizarea a fost oprită cu „Pauză Sincronizare”." },
        {
          label: "Necesită atenție",
          text: "Eroare de acces. Motivul e în card; de obicei ajută „Conectează din Nou”.",
        },
        { label: "Deconectată", text: "Cutia nu mai este citită." },
      ],
      mistakes: [
        {
          problem: "Un coleg nu vede cutia comună în Mail.",
          fix: "Adăugați-l la „Membri” ai cutiei. Dacă nu e în listă, rolul lui nu are acces la cutiile comune.",
        },
        {
          problem: "S-a conectat cutia mea personală în loc de cea comună.",
          fix: "La Google sau Zoho trebuie să vă autentificați chiar cu cutia comună (office@...), nu cu adresa dvs. Deconectați cutia și conectați-o din nou.",
        },
      ],
    },
    en: {
      title: "Shared Inboxes",
      captions: ["Shared Inboxes: the connect button, a mailbox card and its members."],
      purpose:
        "Here you connect company mailboxes such as office@lift.md and choose who reads them. Only a shared inbox's members see its mail, and they work with it in the Mail window.",
      access: [
        "The Global Admin and the Administrator see this window.",
        "Only an inbox's members see its mail. Even the Global Admin doesn't see it until added as a member.",
        "Only staff with access to shared inboxes can be members (usually every office role; Technician and Installation don't have it).",
      ],
      screen: [
        {
          label: "Connect Shared Inbox",
          text: "Opens a form with Mailbox Address and Name. For Zoho you paste an app password there too; for Gmail, Google opens next. If the CRM has both providers, there are two buttons: “Connect Gmail Inbox” and “Connect Zoho Inbox”. The button is off while mail isn't set up in the CRM.",
        },
        {
          label: "Mailbox card",
          text: "Address, Status, Name and Last Synced. Buttons: “Pause Sync” or “Resume Sync”, “Connect Again” when the inbox needs attention, and “Disconnect”.",
        },
        {
          label: "Members",
          text: "Who reads this inbox. Choose a person and press “Add Member”; the icon next to a name removes that member.",
        },
      ],
      howTo: [
        {
          title: "How to connect a shared Zoho inbox",
          steps: [
            "Sign in to Zoho as the shared mailbox itself, turn IMAP Access on and make an app password (Security, App Passwords).",
            "In the CRM press “Connect Shared Inbox” or “Connect Zoho Inbox”.",
            "Enter the mailbox address (for example service@lift.md) and, if you like, a name.",
            "Paste the app password and press “Connect”.",
            "Add the members: without them nobody sees the inbox.",
          ],
          note: "The mailbox must be a real Zoho user with IMAP access. An alias or a group does not work.",
        },
        {
          title: "How to connect a shared Gmail inbox",
          steps: [
            "Press “Connect Shared Inbox” or “Connect Gmail Inbox”.",
            "Enter the address of a real Workspace mailbox (for example office@lift.md) and, if you like, a name.",
            "Press “Continue to Google”, sign in as the shared mailbox itself and allow access to Gmail.",
            "Back in the CRM, add the members: without them nobody sees the inbox.",
          ],
        },
        {
          title: "How to give or take access to an inbox",
          steps: [
            "On the mailbox card, under “Members”, choose the person in the list.",
            "Press “Add Member”. The inbox appears in their Mail window.",
            "To take access away, press “Remove Member” next to the name.",
          ],
        },
        {
          title: "How to pause or disconnect an inbox",
          steps: [
            "“Pause Sync” stops syncing; “Resume Sync” starts it again.",
            "“Disconnect” stops reading the inbox and gives up its access. The mail stays in Zoho or Gmail. Delete the app password in Zoho too.",
          ],
        },
      ],
      statuses: [
        {
          label: "Connecting",
          text: "The CRM is checking access, or the Google sign-in wasn't finished. If the status doesn't change, press “Connect Again”.",
        },
        { label: "Active", text: "The inbox is syncing." },
        { label: "Paused", text: "Syncing was stopped with “Pause Sync”." },
        {
          label: "Needs Attention",
          text: "An access error. The reason is on the card; “Connect Again” usually fixes it.",
        },
        { label: "Disconnected", text: "The inbox is no longer read." },
      ],
      mistakes: [
        {
          problem: "A colleague doesn't see the shared inbox in Mail.",
          fix: "Add them to the inbox's “Members”. If they aren't in the list, their role has no access to shared inboxes.",
        },
        {
          problem: "My own mailbox got connected instead of the shared one.",
          fix: "At Google or Zoho, sign in as the shared mailbox (office@...), not with your own address. Disconnect it and connect again.",
        },
      ],
    },
  },
};
