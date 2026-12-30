import type { HelpArticle } from "../engine/article";

/** Administration > Users & Roles > Users: staff accounts, their role and single permissions (ADR-045, ADR-061). */
export const users: HelpArticle = {
  id: "users",
  section: "administration",
  routes: ["/admin/users", "/admin/users/[id]"],
  permissions: ["identity.user.manage"],
  related: ["roles", "admin-audit", "profile"],
  screenshots: ["list", "new", "user", "permissions"],
  guides: [
    {
      id: "add-user",
      howTo: 0,
      permissions: ["identity.user.manage"],
      steps: [
        { textStep: 0, page: "/admin/users", target: "users.new" },
        { textStep: 1, page: "/admin/users", target: "create-user.name" },
        { textStep: 1, page: "/admin/users", target: "create-user.email" },
        { textStep: 2, page: "/admin/users", target: "create-user.role" },
        { textStep: 3, page: "/admin/users", target: "create-user.submit" },
      ],
    },
    {
      id: "grant-permission",
      howTo: 1,
      permissions: ["identity.user.manage"],
      steps: [
        { textStep: 0, page: "/admin/users", target: "table.admin-users" },
        { textStep: 0, page: "/admin/users/[id]", target: "users.permissions" },
        { textStep: 0, page: "/admin/users/[id]", target: "users.permission-group" },
        { textStep: 1, page: "/admin/users/[id]", target: "users.grant" },
        { textStep: 3, page: "/admin/users/[id]", target: "users.grant-save" },
      ],
    },
    {
      id: "deactivate-user",
      howTo: 2,
      permissions: ["identity.user.manage"],
      steps: [
        { textStep: 0, page: "/admin/users", target: "table.admin-users" },
        { textStep: 0, page: "/admin/users/[id]", target: "users.deactivate" },
        { textStep: 1, page: "/admin/users/[id]", target: "users.deactivate-yes" },
      ],
    },
    {
      id: "sign-out-user",
      howTo: 3,
      permissions: ["identity.user.manage"],
      steps: [
        { textStep: 0, page: "/admin/users", target: "table.admin-users" },
        { textStep: 0, page: "/admin/users/[id]", target: "users.sign-out" },
        { textStep: 1, page: "/admin/users/[id]", target: "users.sign-out-yes" },
      ],
    },
    {
      id: "set-user-photo",
      howTo: 4,
      permissions: ["identity.role.manage"],
      steps: [
        { textStep: 0, page: "/admin/users", target: "table.admin-users" },
        { textStep: 1, page: "/admin/users/[id]", target: "user-photo.upload" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Пользователи",
      captions: [
        "Пользователи: вкладки, поиск, фильтры и список сотрудников.",
        "Новый пользователь: форма приглашения.",
        "Страница пользователя: кнопки, фото и роль.",
        "Права пользователя: поиск, фильтры и разделы.",
      ],
      purpose:
        "Здесь заводят учётные записи сотрудников CRM, назначают им роль и при необходимости выдают или отзывают отдельные права. Отсюда же приглашённому отправляют ссылку для пароля, а уволенного сотрудника деактивируют.",
      access: [
        "Окно видят Администратор и Главный Администратор.",
        "Администратор не может назначить или снять роль «Главный Администратор», деактивировать Главного Администратора и выдать право управления ролями. Это делает только Главный Администратор.",
        "Права на зарплату выдаёт только Главный Администратор и только другому человеку. Убирают их переключателем или кнопкой «Как в роли»: отзыва у них нет.",
        "Никто не может сменить роль самому себе или выдать себе право. Хотя бы один активный пользователь всегда должен сохранять право управлять пользователями.",
      ],
      screen: [
        {
          label: "Пользователи / Роли",
          text: "Вкладки раздела. «Роли» видны только Главному Администратору.",
        },
        {
          label: "Поиск по имени, почте или телефону",
          text: "Находит сотрудника по части имени, рабочей почты или номера.",
        },
        {
          label: "Роль",
          text: "Фильтр: показать только пользователей с выбранными ролями.",
        },
        {
          label: "Статус",
          text: "Фильтр: Активен, Приглашён или Деактивирован.",
        },
        {
          label: "Новый пользователь",
          text: "Открывает форму нового сотрудника.",
        },
        {
          label: "Строка пользователя",
          text: "Имя, рабочая почта, телефон, роль, привязан ли Telegram, и статус. Нажмите, чтобы открыть страницу пользователя. Там в карточке «Профиль» видно, какой аккаунт Telegram привязан и когда.",
        },
        {
          label: "Форма «Новый пользователь»",
          text: "Имя, рабочая почта (это логин), телефон (необязательно, для входа по телефону; молдавский номер можно писать как 069 123 456, +373 CRM добавит сама), роль и язык. Кнопка «Создать и отправить ссылку» создаёт пользователя и отправляет ему письмо со ссылкой для пароля. Если указан телефон и настроены SMS, такая же ссылка приходит и по SMS. Сработает та, что откроют первой, а другая отменится. Ссылка из SMS заодно подтверждает телефон и включает запасной SMS для кодов. Ссылка действует 24 часа.",
        },
        {
          label: "Кнопки страницы",
          text: "«Изменить» меняет имя, рабочую почту, телефон и язык. Почта это логин: старые ссылки для пароля перестают работать, приглашённому уходит новая ссылка на новый адрес. Свою почту поменять нельзя, а почту Главного Администратора и тех, у кого есть права на зарплату, меняет только Главный Администратор. «Отправить новую ссылку для пароля» есть у приглашённых. «Сбросить пароль» отправляет активному сотруднику письмо со ссылкой на час; старый пароль работает, пока он не задаст новый. Для себя этой кнопки нет: используйте «Забыли пароль?» на странице входа. «Выйти на всех устройствах» завершает все сеансы активного пользователя и забывает доверенные компьютеры; на своей странице вы остаётесь в системе на текущем устройстве. Карточка «Активные сеансы» показывает, где пользователь сейчас вошёл: браузер и система, IP-адрес, время входа, последняя активность и когда сеанс истекает. «Завершить» выводит из системы одно устройство. «Деактивировать» закрывает вход; у деактивированного вместо неё «Активировать снова».",
        },
        {
          label: "Сменить роль",
          text: "Список ролей в карточке «Профиль». После выбора CRM просит подтвердить. Права по умолчанию меняются вместе с ролью, индивидуальные выдачи и отзывы сохраняются.",
        },
        {
          label: "Права",
          text: "Карточка свёрнута: под заголовком написано, сколько прав есть у пользователя, какая у него роль и сколько прав настроено лично. Внутри сначала блок «Отличается от роли»: что выдано или отозвано лично, до какой даты, причина и кто; кнопка «Как в роли» убирает настройку. Ниже все права в восьми разделах, как в левом меню: нажмите на раздел, чтобы раскрыть его. Быстрее найти право помогут поиск «Найти право» и кнопки «Все», «Есть», «Нет», «Важные». Переключатель справа выдаёт или отзывает право, CRM сначала спросит причину и срок. Отзыв всегда сильнее роли. Метка «Важное» стоит у прав на деньги и доступ, «Только Выдачей» у прав на зарплату.",
        },
        {
          label: "Активные сеансы",
          text: "Устройства, на которых пользователь вошёл: браузер и система, IP-адрес, время входа, последняя активность и когда сеанс истекает. «Завершить» выводит устройство из системы при следующем клике; ваше текущее устройство помечено «Это устройство» и кнопки не имеет.",
        },
        {
          label: "Фото",
          text: "Фото пользователя вверху карточки «Профиль»; без него инициалы. Главный Администратор может загрузить, заменить или удалить фото любого пользователя, остальные только своё.",
        },
      ],
      howTo: [
        {
          title: "Как завести нового сотрудника",
          steps: [
            "Нажмите «Новый пользователь».",
            "Заполните имя и рабочую почту, при желании телефон.",
            "Выберите роль и язык, на котором сотрудник будет видеть CRM.",
            "Нажмите «Создать и отправить ссылку». Сотрудник получит письмо и сам задаст пароль.",
          ],
          note: "Если ссылка истекла (24 часа), откройте пользователя со статусом «Приглашён» и нажмите «Отправить новую ссылку для пароля».",
        },
        {
          title: "Как дать право на время, например на отпуск коллеги",
          steps: [
            "Откройте пользователя, раскройте карточку «Права» и нужный раздел.",
            "Включите переключатель справа от права.",
            "По желанию напишите причину и в поле «Действует до» укажите последний день.",
            "Нажмите «Выдать». После этой даты право само перестанет действовать, рядом с ним будет «истекло».",
          ],
        },
        {
          title: "Как закрыть доступ уволенному сотруднику",
          steps: [
            "Откройте пользователя и нажмите «Деактивировать».",
            "Укажите причину и подтвердите.",
          ],
          note: "Сотрудник сразу выходит со всех устройств и больше не может войти. Его история в CRM сохраняется. Все изменения пользователя видны в карточке «История» внизу страницы (нажмите, чтобы раскрыть) и в окне «Аудит».",
        },
        {
          title: "Если ноутбук потерян или сотрудник заблокирован кодами",
          steps: [
            "Откройте пользователя и нажмите «Выйти на всех устройствах».",
            "Укажите причину и подтвердите. При следующем входе снова потребуется код из письма, блокировка за неверные коды снимается.",
          ],
        },
        {
          title: "Как поставить фото сотруднику",
          steps: [
            "Откройте пользователя.",
            "В карточке «Профиль» нажмите «Загрузить фото» и выберите JPG, PNG или WebP.",
          ],
          note: "Это может только Главный Администратор. Сотрудник может и сам поставить фото в своём «Профиле».",
        },
      ],
      statuses: [
        { label: "Активен", text: "Сотрудник задал пароль и может входить." },
        {
          label: "Приглашён",
          text: "Учётная запись создана, но пароль ещё не задан по ссылке из письма.",
        },
        {
          label: "Деактивирован",
          text: "Вход закрыт. Роль и права у такого пользователя менять нельзя, пока его не активируют снова.",
        },
      ],
      mistakes: [
        {
          problem: "«Пользователь с такой почтой уже есть».",
          fix: "Найдите его поиском: возможно, он деактивирован. Тогда откройте его и нажмите «Активировать снова» вместо нового пользователя.",
        },
        {
          problem: "«Нельзя менять свою роль или выдавать права самому себе».",
          fix: "Свой доступ меняет другой администратор. Попросите его.",
        },
        {
          problem: "У Главного Администратора переключатели прав не нажимаются.",
          fix: "У этой роли всегда все права, индивидуальные настройки к ней не применяются. Исключение только права на зарплату: их выдают отдельно.",
        },
      ],
    },
    ro: {
      title: "Utilizatori",
      captions: [
        "Utilizatori: file, căutare, filtre și lista angajaților.",
        "Utilizator nou: formularul de invitație.",
        "Pagina utilizatorului: butoane, fotografie și rol.",
        "Drepturile utilizatorului: căutare, filtre și secțiuni.",
      ],
      purpose:
        "Aici se creează conturile angajaților în CRM, li se dă un rol și, la nevoie, li se acordă sau retrag drepturi individuale. Tot de aici se trimite linkul de parolă celui invitat și se dezactivează contul unui angajat plecat.",
      access: [
        "Fereastra o văd Administratorul și Administratorul Global.",
        "Administratorul nu poate da sau lua rolul Administrator Global, nu poate dezactiva un Administrator Global și nu poate acorda dreptul de gestionare a rolurilor. Acestea le face doar Administratorul Global.",
        "Drepturile pentru salarii le acordă doar Administratorul Global și doar altei persoane. Se iau cu comutatorul sau cu „Revino la rol”: retragere nu au.",
        "Nimeni nu își poate schimba propriul rol și nu își poate acorda drepturi. Cel puțin un utilizator activ trebuie să păstreze mereu dreptul de gestionare a utilizatorilor.",
      ],
      screen: [
        {
          label: "Utilizatori / Roluri",
          text: "Filele secțiunii. „Roluri” o vede doar Administratorul Global.",
        },
        {
          label: "Căutați nume, e-mail sau telefon",
          text: "Găsește angajatul după o parte din nume, e-mailul de serviciu sau număr.",
        },
        {
          label: "Rol",
          text: "Filtru: arată doar utilizatorii cu rolurile alese.",
        },
        {
          label: "Stare",
          text: "Filtru: Activ, Invitat sau Dezactivat.",
        },
        {
          label: "Utilizator nou",
          text: "Deschide formularul pentru un angajat nou.",
        },
        {
          label: "Rândul utilizatorului",
          text: "Nume, e-mail de serviciu, telefon, rol, dacă are Telegram legat, și stare. Apăsați pe rând pentru a deschide pagina utilizatorului. Acolo, în cardul „Profil”, se vede ce cont Telegram este legat și de când.",
        },
        {
          label: "Formularul „Utilizator nou”",
          text: "Nume, e-mail de serviciu (este datul de autentificare), telefon (opțional, pentru intrare cu telefonul; un număr din Moldova se poate scrie 069 123 456, CRM adaugă singur +373), rol și limbă. „Creează și trimite linkul” creează utilizatorul și îi trimite un e-mail cu link pentru parolă. Dacă are telefon și SMS-urile sunt configurate, același link vine și prin SMS. Funcționează cel deschis primul, celălalt se anulează. Linkul din SMS confirmă și telefonul și pornește SMS-ul de rezervă pentru coduri. Linkul este valabil 24 de ore.",
        },
        {
          label: "Butoanele paginii",
          text: "„Editează” schimbă numele, e-mailul de serviciu, telefonul și limba. E-mailul este datul de autentificare: linkurile vechi pentru parolă nu mai funcționează, iar cel invitat primește un link nou la adresa nouă. Propriul e-mail nu se poate schimba, iar pe cel al unui Administrator Global sau al celor cu drepturi pentru salarii îl schimbă doar Administratorul Global. „Trimite un link nou pentru parolă” apare la cei invitați. „Resetează parola” trimite unui angajat activ un e-mail cu un link valabil o oră; parola veche funcționează până o setează pe cea nouă. Pentru dvs. butonul nu apare: folosiți resetarea parolei de pe pagina de autentificare. „Deconectează peste tot” încheie toate sesiunile unui utilizator activ și uită calculatoarele de încredere; pe propria pagină vă lasă autentificat pe dispozitivul curent. Cardul „Sesiuni active” arată unde este autentificat utilizatorul: browserul și sistemul, adresa IP, ora autentificării, ultima activitate și când expiră sesiunea. „Încheie” deconectează un singur dispozitiv. „Dezactivează” închide accesul; la un utilizator dezactivat în locul lui este „Reactivează”.",
        },
        {
          label: "Schimbă rolul",
          text: "Lista rolurilor din cardul „Profil”. După alegere CRM cere confirmare. Drepturile implicite se schimbă odată cu rolul, acordările și retragerile individuale rămân.",
        },
        {
          label: "Drepturi",
          text: "Cardul este pliat: sub titlu scrie câte drepturi are utilizatorul, ce rol are și câte drepturi sunt setate individual. Înăuntru vine întâi blocul „Diferă de rol”: ce s-a acordat sau retras individual, până când, motivul și de cine; „Revino la rol” scoate setarea. Mai jos sunt toate drepturile în opt secțiuni, ca în meniul din stânga: apăsați pe o secțiune ca s-o deschideți. Un drept se găsește mai repede cu „Căutați un drept” și cu butoanele „Toate”, „Are”, „Nu are”, „Sensibile”. Comutatorul din dreapta acordă sau retrage dreptul, iar CRM întreabă întâi motivul și termenul. Retragerea are mereu prioritate față de rol. Eticheta „Sensibil” e la drepturile pe bani și acces, „Doar Prin Acordare” la cele pentru salarii.",
        },
        {
          label: "Sesiuni active",
          text: "Dispozitivele pe care utilizatorul este autentificat: browserul și sistemul, adresa IP, ora autentificării, ultima activitate și când expiră sesiunea. „Încheie” deconectează dispozitivul la următorul clic; dispozitivul dvs. curent poartă eticheta „Acest dispozitiv” și nu are buton.",
        },
        {
          label: "Fotografie",
          text: "Fotografia utilizatorului, sus în cardul „Profil”; fără ea, inițialele. Administratorul Global poate încărca, schimba sau șterge fotografia oricui, ceilalți doar pe a lor.",
        },
      ],
      howTo: [
        {
          title: "Cum adăugați un angajat nou",
          steps: [
            "Apăsați „Utilizator nou”.",
            "Completați numele și e-mailul de serviciu, dacă vreți și telefonul.",
            "Alegeți rolul și limba în care angajatul va vedea CRM.",
            "Apăsați „Creează și trimite linkul”. Angajatul primește un e-mail și își setează singur parola.",
          ],
          note: "Dacă linkul a expirat (24 de ore), deschideți utilizatorul cu starea „Invitat” și apăsați „Trimite un link nou pentru parolă”.",
        },
        {
          title: "Cum dați un drept pe o perioadă, de exemplu pe concediul unui coleg",
          steps: [
            "Deschideți utilizatorul, apoi cardul „Drepturi” și secțiunea dorită.",
            "Porniți comutatorul din dreapta dreptului.",
            "Dacă vreți, scrieți motivul și la „Valabil până la” alegeți ultima zi.",
            "Apăsați „Acordă”. După acea zi dreptul nu mai funcționează, iar lângă el apare „expirat”.",
          ],
        },
        {
          title: "Cum închideți accesul unui angajat plecat",
          steps: [
            "Deschideți utilizatorul și apăsați „Dezactivează”.",
            "Scrieți motivul și confirmați.",
          ],
          note: "Angajatul este deconectat imediat de pe toate dispozitivele și nu mai poate intra. Istoricul lui în CRM rămâne. Toate modificările utilizatorului se văd în cardul „Istoric” de jos (apăsați ca să-l deschideți) și în fereastra Audit.",
        },
        {
          title: "Dacă s-a pierdut laptopul sau angajatul e blocat pentru coduri greșite",
          steps: [
            "Deschideți utilizatorul și apăsați „Deconectează peste tot”.",
            "Scrieți motivul și confirmați. La următoarea autentificare se cere din nou codul din e-mail, iar blocarea este ridicată.",
          ],
        },
        {
          title: "Cum puneți fotografia unui angajat",
          steps: [
            "Deschideți utilizatorul.",
            "În cardul „Profil”, apăsați „Încarcă fotografia” și alegeți un JPG, PNG sau WebP.",
          ],
          note: "Doar Administratorul Global poate. Angajatul își poate pune și singur fotografia, în „Profil”.",
        },
      ],
      statuses: [
        { label: "Activ", text: "Angajatul și-a setat parola și poate intra." },
        {
          label: "Invitat",
          text: "Contul este creat, dar parola nu a fost încă setată prin linkul din e-mail.",
        },
        {
          label: "Dezactivat",
          text: "Accesul este închis. Rolul și drepturile nu se pot schimba până la reactivare.",
        },
      ],
      mistakes: [
        {
          problem: "„Există deja un utilizator cu acest e-mail”.",
          fix: "Căutați-l: poate este dezactivat. Atunci deschideți-l și apăsați „Reactivează” în loc să creați unul nou.",
        },
        {
          problem: "„Nu vă puteți schimba propriul rol și nu vă puteți acorda drepturi”.",
          fix: "Propriul acces vi-l schimbă alt administrator. Rugați-l pe el.",
        },
        {
          problem: "La un Administrator Global comutatoarele drepturilor nu se pot apăsa.",
          fix: "Acest rol are mereu toate drepturile, setările individuale nu i se aplică. Excepție fac doar drepturile pentru salarii, care se acordă separat.",
        },
      ],
    },
    en: {
      title: "Users",
      captions: [
        "Users: tabs, search, filters and the staff list.",
        "New user: the invitation form.",
        "A user's page: buttons, photo and role.",
        "A user's permissions: search, filters and sections.",
      ],
      purpose:
        "Here you create the staff accounts of the CRM, give each a role and, when needed, grant or revoke single permissions. From here you also send an invited user their password link and deactivate the account of someone who has left.",
      access: [
        "The Administrator and the Global Admin see this window.",
        "An Administrator can't give or take the Global Admin role, deactivate a Global Admin or grant role management. Only the Global Admin does that.",
        "Payroll permissions are granted only by the Global Admin, and only to someone else. They are taken away with the switch or “Back to role default”; they have no revoke.",
        "Nobody can change their own role or grant themselves a permission. At least one active user must always keep the right to manage users.",
      ],
      screen: [
        {
          label: "Users / Roles",
          text: "The section's tabs. Only the Global Admin sees “Roles”.",
        },
        {
          label: "Search name, email or phone",
          text: "Finds a staff member by part of the name, work email or number.",
        },
        {
          label: "Role",
          text: "Filter: show only users with the chosen roles.",
        },
        {
          label: "Status",
          text: "Filter: Active, Invited or Deactivated.",
        },
        {
          label: "New user",
          text: "Opens the form for a new staff member.",
        },
        {
          label: "User row",
          text: "Name, work email, phone, role, whether Telegram is linked, and status. Press the row to open the user's page. There the “Profile” card shows which Telegram account is linked and since when.",
        },
        {
          label: "The “New user” form",
          text: "Name, work email (the login), phone (optional, for signing in by phone; a Moldovan number can be typed as 069 123 456, the CRM adds +373 itself), role and language. “Create and send link” creates the user and emails them a link to set their password. If they have a phone and SMS is set up, the same link also comes by SMS. Whichever is opened first works and the other is cancelled. The SMS link also confirms the phone and turns on the SMS backup for codes. The link works for 24 hours.",
        },
        {
          label: "Page buttons",
          text: "“Edit” changes the name, work email, phone and language. The email is the login: old password links stop working, and an invited user gets a new link at the new address. You can't change your own email, and only the Global Admin changes that of a Global Admin or of someone with payroll permissions. “Send a new password link” is there for invited users. “Reset password” emails an active user a link that works for one hour; the old password works until they set a new one. You don't have the button for yourself: use the password reset on the sign-in page. “Sign out everywhere” ends every session of an active user and forgets the computers they trusted; on your own page it keeps you signed in on this device. The “Active sessions” card shows where the user is signed in: browser and system, IP address, sign-in time, last activity and when the session ends. “End” signs out one device. “Deactivate” closes their access; a deactivated user has “Reactivate” instead.",
        },
        {
          label: "Change role",
          text: "The role list in the “Profile” card. After you pick one the CRM asks you to confirm. The default permissions change with the role; individual grants and revokes stay.",
        },
        {
          label: "Permissions",
          text: "The card is folded: under its title it says how many permissions the user has, their role and how many are set individually. Inside, “Differs from the role” comes first: what was granted or revoked individually, until when, the reason and by whom; “Back to role default” removes the setting. Below are all permissions in eight sections, like the left menu: press a section to open it. “Find a permission” and the buttons “All”, “Has”, “Doesn't have” and “Sensitive” get you to one faster. The switch on the right grants or revokes the permission; the CRM first asks for the reason and the last day. A revoke always wins over the role. “Sensitive” marks permissions over money and access, “Grant Only” the payroll ones.",
        },
        {
          label: "Active sessions",
          text: "The devices where the user is signed in: browser and system, IP address, sign-in time, last activity and when the session ends. “End” signs that device out on its next click; your own current device is marked “This device” and has no button.",
        },
        {
          label: "Photo",
          text: "The user's photo at the top of the “Profile” card; initials without one. The Global Admin can upload, change or remove anyone's photo, everyone else only their own.",
        },
      ],
      howTo: [
        {
          title: "How to add a new staff member",
          steps: [
            "Press “New user”.",
            "Fill in the name and work email, and the phone if you like.",
            "Pick the role and the language they will see the CRM in.",
            "Press “Create and send link”. They get an email and set their own password.",
          ],
          note: "If the link has expired (24 hours), open the user with the status “Invited” and press “Send a new password link”.",
        },
        {
          title: "How to give a permission for a while, e.g. holiday cover",
          steps: [
            "Open the user, then the “Permissions” card and the section you need.",
            "Turn on the switch to the right of the permission.",
            "If you like, write a reason and pick the last day under “Valid through”.",
            "Press “Grant”. After that day the permission stops by itself and “expired” shows next to it.",
          ],
        },
        {
          title: "How to close the access of someone who has left",
          steps: ["Open the user and press “Deactivate”.", "Write the reason and confirm."],
          note: "They are signed out on every device at once and can't sign in again. Their history in the CRM stays. Every change to the user is listed in the “History” card at the bottom of the page (press it to open) and in the Audit window.",
        },
        {
          title: "When a laptop is lost or a user is locked out by wrong codes",
          steps: [
            "Open the user and press “Sign out everywhere”.",
            "Write the reason and confirm. Their next sign-in asks for an emailed code again, and the lockout is lifted.",
          ],
        },
        {
          title: "How to set a staff member's photo",
          steps: [
            "Open the user.",
            "In the “Profile” card, press “Upload photo” and choose a JPG, PNG or WebP.",
          ],
          note: "Only the Global Admin can. Staff can also set their own photo in their Profile.",
        },
      ],
      statuses: [
        { label: "Active", text: "The user has set a password and can sign in." },
        {
          label: "Invited",
          text: "The account exists, but the password hasn't been set from the emailed link yet.",
        },
        {
          label: "Deactivated",
          text: "Access is closed. The role and permissions can't be changed until the user is reactivated.",
        },
      ],
      mistakes: [
        {
          problem: "“A user with this email already exists.”",
          fix: "Search for them: they may be deactivated. Then open them and press “Reactivate” instead of creating a new user.",
        },
        {
          problem: "“You can't change your own role or grant yourself a permission.”",
          fix: "Another administrator changes your own access. Ask them.",
        },
        {
          problem: "A Global Admin's permission switches can't be pressed.",
          fix: "That role always has every permission, so individual settings don't apply to it. The only exception is payroll permissions, which are granted separately.",
        },
      ],
    },
  },
};
