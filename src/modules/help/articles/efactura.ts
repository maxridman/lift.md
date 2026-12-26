import type { HelpArticle } from "../engine/article";

/** Finance > e-Factura settings: the API user invoices are uploaded with (ADR-054). */
export const efactura: HelpArticle = {
  id: "efactura",
  section: "finance",
  routes: ["/billing/settings/efactura"],
  permissions: ["admin.integrations.manage"],
  related: ["billing-periods", "billing-settings"],
  screenshots: ["settings", "form"],
  guides: [
    {
      id: "connect-efactura",
      howTo: 0,
      permissions: ["admin.integrations.manage"],
      steps: [
        { textStep: 1, page: "/billing/settings/efactura", target: "efactura.edit" },
        { textStep: 2, page: "/billing/settings/efactura", target: "efactura-settings.username" },
        { textStep: 2, page: "/billing/settings/efactura", target: "efactura-settings.password" },
        { textStep: 2, page: "/billing/settings/efactura", target: "efactura-settings.endpoint" },
        { textStep: 3, page: "/billing/settings/efactura", target: "efactura-settings.submit" },
      ],
    },
    {
      id: "change-efactura",
      howTo: 1,
      permissions: ["admin.integrations.manage"],
      steps: [
        { textStep: 0, page: "/billing/settings/efactura", target: "efactura.edit" },
        { textStep: 1, page: "/billing/settings/efactura", target: "efactura-settings.password" },
        { textStep: 1, page: "/billing/settings/efactura", target: "efactura-settings.endpoint" },
        { textStep: 2, page: "/billing/settings/efactura", target: "efactura-settings.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "e-Factura",
      captions: [
        "Окно e-Factura: кнопка подключения и карточка с сохранённым API-пользователем.",
        "Форма аккаунта: API-пользователь, пароль и адрес сервиса.",
      ],
      purpose:
        "Здесь хранится API-пользователь e-Factura (ГНС), через которого CRM сама загружает счета в e-Factura. Пока аккаунт не подключён, счета можно выгрузить в XML и загрузить в e-Factura вручную.",
      access: [
        "Окно открывается только тем, у кого есть и доступ к разделу «Биллинг», и право управлять интеграциями. По умолчанию это Главный Администратор.",
        "Бухгалтер создаёт API-пользователя в самой e-Factura и передаёт данные тому, кто вводит их здесь.",
        "Пароль хранится в зашифрованном виде и больше никогда не показывается, даже здесь.",
      ],
      screen: [
        {
          label: "Подключить аккаунт / Изменить",
          text: "Открывает форму аккаунта. «Подключить аккаунт» видно, пока аккаунт не подключён, потом кнопка называется «Изменить».",
        },
        {
          label: "Карточка аккаунта",
          text: "API-пользователь, адрес сервиса, пароль («Сохранён (скрыт)») и когда данные обновляли. Если аккаунта нет, написано «Аккаунт не подключён». Над карточкой может быть предупреждение о тестовом режиме: тогда счета уходят в имитацию e-Factura, а не в ГНС.",
        },
        {
          label: "API-пользователь",
          text: "Имя API-пользователя, созданного в e-Factura.",
        },
        {
          label: "Пароль",
          text: "Пароль API-пользователя. При первом подключении обязателен. Потом оставьте поле пустым, чтобы сохранить текущий пароль.",
        },
        {
          label: "Адрес сервиса",
          text: "Адрес e-Factura по https на fisc.md или sfs.md. Тестовый сервер — api-test.fisc.md, он и предложен по умолчанию.",
        },
      ],
      howTo: [
        {
          title: "Как подключить аккаунт e-Factura",
          steps: [
            "Попросите бухгалтера создать API-пользователя в e-Factura и передать имя и пароль.",
            "Откройте окно e-Factura и нажмите «Подключить аккаунт».",
            "Введите API-пользователя и пароль, проверьте адрес сервиса: для работы с ГНС замените тестовый адрес на рабочий.",
            "Сохраните. В карточке появятся данные, а пароль будет «Сохранён (скрыт)».",
          ],
        },
        {
          title: "Как сменить пароль или адрес",
          steps: [
            "Нажмите «Изменить».",
            "Введите новый пароль или новый адрес сервиса. Если пароль не меняется, оставьте поле пустым.",
            "Сохраните.",
          ],
        },
      ],
      statuses: [
        {
          label: "Аккаунт не подключён",
          text: "CRM не загружает счета сама. Используйте выгрузку XML в месяце биллинга или подключите аккаунт.",
        },
        {
          label: "Сохранён (скрыт)",
          text: "Аккаунт подключён, пароль хранится в зашифрованном виде.",
        },
      ],
      mistakes: [
        {
          problem: "Не сохраняется при первом подключении.",
          fix: "В первый раз пароль обязателен. Введите его вместе с API-пользователем.",
        },
        {
          problem: "Счета не появляются в настоящей e-Factura.",
          fix: "Проверьте адрес сервиса (тестовый сервер не ГНС) и нет ли над карточкой предупреждения о тестовом режиме. Тестовый режим отключает администратор сервера.",
        },
      ],
    },
    ro: {
      title: "e-Factura",
      captions: [
        "Fereastra e-Factura: butonul de conectare și cardul cu utilizatorul API salvat.",
        "Formularul contului: utilizatorul API, parola și adresa serviciului.",
      ],
      purpose:
        "Aici se păstrează utilizatorul API e-Factura (SFS) prin care CRM-ul încarcă singur facturile în e-Factura. Până la conectarea contului, facturile se pot exporta ca XML și importa manual în e-Factura.",
      access: [
        "Fereastra se deschide doar celor care au și acces la secțiunea Facturare, și dreptul de a gestiona integrările. Implicit acesta este Administratorul Global.",
        "Contabilul creează utilizatorul API chiar în e-Factura și transmite datele celui care le introduce aici.",
        "Parola se păstrează criptat și nu se mai afișează niciodată, nici aici.",
      ],
      screen: [
        {
          label: "Conectează contul / Modifică",
          text: "Deschide formularul contului. „Conectează contul” se vede cât timp contul nu e conectat, apoi butonul se numește „Modifică”.",
        },
        {
          label: "Cardul contului",
          text: "Utilizatorul API, adresa serviciului, parola („Salvată (ascunsă)”) și când au fost actualizate datele. Fără cont scrie „Cont neconectat”. Deasupra cardului poate apărea avertismentul de mod de test: atunci facturile merg într-un e-Factura simulat, nu la SFS.",
        },
        {
          label: "Utilizator API",
          text: "Numele utilizatorului API creat în e-Factura.",
        },
        {
          label: "Parolă",
          text: "Parola utilizatorului API. La prima conectare este obligatorie. Mai târziu lăsați câmpul gol ca să păstrați parola salvată.",
        },
        {
          label: "Adresa serviciului",
          text: "Adresa e-Factura pe https, pe fisc.md sau sfs.md. Serverul de test este api-test.fisc.md și este propus implicit.",
        },
      ],
      howTo: [
        {
          title: "Cum conectați contul e-Factura",
          steps: [
            "Rugați contabilul să creeze utilizatorul API în e-Factura și să vă dea numele și parola.",
            "Deschideți fereastra e-Factura și apăsați „Conectează contul”.",
            "Introduceți utilizatorul API și parola, verificați adresa serviciului: pentru lucrul cu SFS înlocuiți adresa de test cu cea reală.",
            "Salvați. În card apar datele, iar parola este „Salvată (ascunsă)”.",
          ],
        },
        {
          title: "Cum schimbați parola sau adresa",
          steps: [
            "Apăsați „Modifică”.",
            "Introduceți parola nouă sau adresa nouă a serviciului. Dacă parola nu se schimbă, lăsați câmpul gol.",
            "Salvați.",
          ],
        },
      ],
      statuses: [
        {
          label: "Cont neconectat",
          text: "CRM-ul nu încarcă singur facturile. Folosiți exportul XML din luna de facturare sau conectați contul.",
        },
        {
          label: "Salvată (ascunsă)",
          text: "Contul este conectat, parola se păstrează criptat.",
        },
      ],
      mistakes: [
        {
          problem: "La prima conectare nu se salvează.",
          fix: "Prima dată parola este obligatorie. Introduceți-o împreună cu utilizatorul API.",
        },
        {
          problem: "Facturile nu apar în e-Factura reală.",
          fix: "Verificați adresa serviciului (serverul de test nu este SFS) și dacă deasupra cardului e avertismentul de mod de test. Modul de test îl oprește administratorul serverului.",
        },
      ],
    },
    en: {
      title: "e-Factura",
      captions: [
        "The e-Factura window: the connect button and the card with the saved API user.",
        "The account form: API user, password and service address.",
      ],
      purpose:
        "This window keeps the e-Factura (SFS) API user the CRM uses to upload invoices to e-Factura by itself. Until the account is connected, invoices can be exported as XML and imported into e-Factura by hand.",
      access: [
        "Only people who have both the Billing section and the right to manage integrations can open it. By default that is the Global Admin.",
        "The accountant creates the API user in e-Factura itself and hands the details to whoever enters them here.",
        "The password is stored encrypted and is never shown again, not even here.",
      ],
      screen: [
        {
          label: "Connect account / Edit",
          text: "Opens the account form. “Connect account” shows until the account is connected; after that the button says “Edit”.",
        },
        {
          label: "Account card",
          text: "The API user, the service address, the password (“Saved (hidden)”) and when the details were updated. Without an account it says “Account not connected”. A test-mode warning may sit above the card: invoices then go to a simulated e-Factura, not to SFS.",
        },
        {
          label: "API user",
          text: "The name of the API user created in e-Factura.",
        },
        {
          label: "Password",
          text: "The API user's password. Required the first time. Later, leave it empty to keep the saved password.",
        },
        {
          label: "Service address",
          text: "The e-Factura address, https on fisc.md or sfs.md. The test server, api-test.fisc.md, is filled in by default.",
        },
      ],
      howTo: [
        {
          title: "How to connect the e-Factura account",
          steps: [
            "Ask the accountant to create the API user in e-Factura and give you its name and password.",
            "Open the e-Factura window and press “Connect account”.",
            "Enter the API user and password and check the service address: to work with SFS, replace the test address with the live one.",
            "Save. The card shows the details, and the password reads “Saved (hidden)”.",
          ],
        },
        {
          title: "How to change the password or the address",
          steps: [
            "Press “Edit”.",
            "Enter the new password or the new service address. If the password stays the same, leave its field empty.",
            "Save.",
          ],
        },
      ],
      statuses: [
        {
          label: "Account not connected",
          text: "The CRM doesn't upload invoices by itself. Use the XML export in the billing month, or connect the account.",
        },
        {
          label: "Saved (hidden)",
          text: "The account is connected; the password is stored encrypted.",
        },
      ],
      mistakes: [
        {
          problem: "It won't save the first time.",
          fix: "The password is required the first time. Enter it together with the API user.",
        },
        {
          problem: "Invoices don't appear in the real e-Factura.",
          fix: "Check the service address (the test server is not SFS) and whether the test-mode warning shows above the card. The server administrator switches test mode off.",
        },
      ],
    },
  },
};
