import type { HelpArticle } from "../engine/article";

/** Overview > Profile: sign-in codes, notification settings, push devices, the Telegram link and the calendar link (ADR-069, ADR-097, ADR-119, ADR-063, ADR-099). */
export const profile: HelpArticle = {
  id: "profile",
  section: "overview",
  routes: ["/profile"],
  permissions: ["identity.self.manage"],
  related: ["notifications", "home", "phone", "servicing-queries"],
  screenshots: ["page", "notices", "limits", "calendar-link", "devices"],
  guides: [
    {
      id: "link-telegram",
      howTo: 0,
      permissions: ["identity.self.manage"],
      steps: [{ textStep: 0, page: "/profile", target: "telegram.link" }],
    },
    {
      id: "choose-notices",
      howTo: 1,
      permissions: ["identity.self.manage"],
      steps: [
        { textStep: 0, page: "/profile", target: "notices.open" },
        { textStep: 1, page: "/profile", target: "notices.kinds" },
        { textStep: 3, page: "/profile", target: "notices.save" },
      ],
    },
    {
      id: "calendar-link",
      howTo: 3,
      permissions: ["tasks.work"],
      steps: [{ textStep: 0, page: "/profile", target: "tasks.calendarLink" }],
    },
    {
      id: "set-photo",
      howTo: 4,
      permissions: ["identity.self.manage"],
      steps: [{ textStep: 0, page: "/profile", target: "user-photo.upload" }],
    },
    {
      id: "my-secretary-format",
      howTo: 6,
      permissions: ["secretary.call"],
      steps: [
        { textStep: 0, page: "/profile", target: "secretary.myFormat" },
        { textStep: 1, page: "/profile", target: "secretary-person.instructions" },
        { textStep: 2, page: "/profile", target: "secretary-person.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Профиль",
      purpose:
        "Профиль — ваши личные настройки: фото, как приходит код входа, какие уведомления приходят в колокольчик CRM, в Telegram и на ваши устройства, и привязка Telegram. Открывается из меню пользователя вверху справа, пункт «Профиль».",
      access: [
        "Профиль есть у каждого сотрудника, и каждый меняет только свои настройки.",
        "Карточка «Коды входа» есть только у ролей, которым после пароля нужен код: Главный Администратор, Администратор, Бухгалтерия и Руководство.",
        "В «Уведомлениях» видны только те виды, которые ваша роль может получать.",
        "Номер телефона для SMS здесь не меняется: его вводит администратор в окне пользователей. Пароль тоже меняется не здесь, а через «Забыли пароль?» на странице входа.",
      ],
      screen: [
        {
          label: "Коды входа",
          text: "Код после пароля всегда приходит на рабочую почту. Если администратор ввёл ваш мобильный, можно нажать «Разрешить SMS»: придёт SMS с кодом, введите его и нажмите «Подтвердить». Тогда на странице входа код можно получить и по SMS. «Отключить SMS» возвращает только почту.",
        },
        {
          label: "Уведомления",
          text: "Свёрнутая карточка настроек уведомлений. Нажмите на заголовок, чтобы раскрыть её.",
        },
        {
          label: "Вид / Колокольчик CRM / Telegram / Push",
          text: "Для каждого вида уведомлений (Задачи, Закупки, Продажи, Биллинг и другие) три переключателя: показывать ли его в колокольчике CRM, присылать ли в Telegram и присылать ли на ваши устройства (push). По умолчанию включено всё.",
        },
        {
          label: "Тихие часы",
          text: "Время «С» и «До», когда Telegram и push не должны беспокоить, и что делать в это время: «Присылать без звука» или «Ждать окончания тихих часов». Колокольчик показывает уведомления сразу. По умолчанию с 20:00 до 08:00, без звука.",
        },
        {
          label: "Не больше, за 10 минут",
          text: "Сколько уведомлений может прийти за 10 минут: 3, 5, 10 или без ограничения. Telegram и push считаются отдельно. Всё сверх лимита придёт одним сообщением «ещё N уведомлений в CRM».",
        },
        {
          label: "Сохранить",
          text: "Сохраняет настройки уведомлений. Кнопка активна, только когда что-то изменено.",
        },
        {
          label: "Telegram",
          text: "Привязка вашего Telegram к CRM, чтобы бот знал, кто присылает отчёты, и присылал вам уведомления. «Привязать Telegram» даёт код на 10 минут; после привязки видно имя аккаунта и кнопка «Отвязать».",
        },
        {
          label: "Меню пользователя",
          text: "Кнопка с вашим именем вверху справа: «Профиль», «Тема», «Язык», «Плотность таблиц» и «Выйти». Язык и тема запоминаются в вашем аккаунте.",
        },
        {
          label: "Ссылка на календарь",
          text: "Даёт личный адрес, на который подписывается Google Календарь, Outlook или календарь телефона: там появятся ваши встречи и задачи со сроком из CRM. В одну сторону: менять их нужно в CRM. Адрес показывается один раз; «Заменить ссылку» и «Отключить ссылку» сразу останавливают старый.",
        },
        {
          label: "Фото",
          text: "Ваше фото для коллег: оно видно в меню вверху справа и в списке пользователей. Без фото там ваши инициалы. «Удалить» возвращает инициалы. Поставить фото за вас может Главный Администратор.",
        },
        {
          label: "Мои Устройства",
          text: "Компьютеры и телефоны, на которые приходят уведомления, даже когда CRM закрыта. Здесь можно включить их на этом устройстве, прислать пробное и отключить любое своё устройство. Выход из CRM тоже отключает устройство.",
        },
      ],
      howTo: [
        {
          title: "Как привязать Telegram",
          steps: [
            "В карточке «Telegram» нажмите «Привязать Telegram».",
            "Нажмите «Открыть бота»: в Telegram откроется бот с готовой командой. Отправьте её.",
            "Если ссылка не открывается, нажмите «Скопировать команду» и отправьте строку /start с кодом боту сами.",
            "Нажмите «Готово». В карточке появится «Привязан как» с именем вашего аккаунта.",
          ],
          note: "Код действует один раз и 10 минут. Если не успели, нажмите «Привязать Telegram» ещё раз.",
        },
        {
          title: "Как выключить лишние уведомления",
          steps: [
            "Раскройте карточку «Уведомления».",
            "Выключите «Колокольчик CRM» или «Telegram» у видов, которые вам не нужны.",
            "При желании настройте «Тихие часы» и лимит за 10 минут.",
            "Нажмите «Сохранить».",
          ],
        },
        {
          title: "Как включить запасной SMS для кода входа",
          steps: [
            "В карточке «Коды входа» нажмите «Разрешить SMS».",
            "Введите код из SMS и нажмите «Подтвердить».",
          ],
          note: "Если пишет, что номера нет, попросите администратора добавить ваш мобильный номер.",
        },
        {
          title: "Как видеть встречи CRM в Google Календаре или на телефоне",
          steps: [
            "В карточке «Ссылка на календарь» нажмите «Создать ссылку».",
            "Нажмите «Скопировать адрес» и вставьте его в календарь: в Google Календаре «Другие календари», «+», «Добавить по URL»; на iPhone «Настройки», «Календарь», «Учетные записи», «Добавить подписной календарь».",
            "Нажмите «Готово». Календарь обновляется сам раз в несколько часов.",
          ],
          note: "Адрес — как пароль: кто его знает, видит названия и время ваших встреч и задач. Описаний встреч в нём нет. Если адрес попал к другим, нажмите «Заменить ссылку».",
        },
        {
          title: "Как поставить своё фото",
          steps: [
            "В карточке «Фото» нажмите «Загрузить фото».",
            "Выберите JPG, PNG или WebP на компьютере, а на телефоне можно сделать снимок.",
          ],
          note: "CRM сама вырезает квадрат и сохраняет фото сразу. Если лицо обрезано, выберите снимок, где оно ближе к центру.",
        },
        {
          title: "Как получать уведомления на компьютер или телефон",
          steps: [
            "Раскройте карточку «Уведомления».",
            "В разделе «Мои Устройства» нажмите «Включить на Этом Устройстве».",
            "В вопросе браузера нажмите «Разрешить».",
            "Нажмите «Прислать Пробное»: уведомление придёт через несколько секунд.",
          ],
          note: "На iPhone сначала добавьте CRM на экран «Домой»: в Safari «Поделиться», «На экран Домой», затем откройте LIFT.md с нового значка. Нужна iOS 16.4 или новее.",
        },
        {
          title: "Как задать, как секретарь говорит со мной",
          steps: [
            "Внизу страницы, в карточке «Как секретарь говорит со мной», нажмите «Изменить».",
            "Выберите язык, обращение, тон и длину ответа. В «Инструкциях» напишите свои пожелания.",
            "Сохраните. Изменения действуют со следующего звонка.",
          ],
          note: "Карточка есть у тех, кому можно звонить секретарю. Главный Администратор видит эти настройки и может их изменить.",
        },
      ],
      mistakes: [
        {
          problem: "Включил Telegram в уведомлениях, но сообщения не приходят.",
          fix: "Сначала привяжите Telegram в карточке «Telegram» ниже: до привязки сообщения не отправляются.",
        },
        {
          problem: "Вечером уведомления в Telegram приходят без звука или утром.",
          fix: "Так работают «Тихие часы» (по умолчанию с 20:00 до 08:00). Измените время или выключите их и нажмите «Сохранить».",
        },
        {
          problem: "«Сохранить» не нажимается.",
          fix: "Либо ничего не изменено, либо в тихих часах время «С» и «До» одинаковое. Выберите разное время.",
        },
        {
          problem: "Пробное уведомление не появляется.",
          fix: "Проверьте, что уведомления браузера разрешены в настройках компьютера или телефона и что не включён режим «Не беспокоить». На компьютере браузер должен быть запущен, хотя бы в фоне.",
        },
      ],
      captions: [
        "Профиль: коды входа, уведомления, Telegram и меню пользователя.",
        "Раскрытые уведомления: виды с переключателями и тихие часы.",
        "Лимит сообщений за 10 минут и кнопка «Сохранить».",
        "Карточка «Ссылка на календарь»: встречи и задачи CRM в вашем календаре.",
        "«Мои Устройства»: включить уведомления на этом устройстве.",
      ],
    },
    ro: {
      title: "Profil",
      purpose:
        "Profilul cuprinde setările dvs. personale: fotografia, cum vine codul de conectare, ce notificări vin în clopoțelul CRM, în Telegram și pe dispozitivele dvs. și legarea contului Telegram. Se deschide din meniul utilizatorului din dreapta sus, punctul „Profil”.",
      access: [
        "Profilul îl are orice angajat și fiecare își schimbă doar propriile setări.",
        "Cardul „Coduri de conectare” apare doar la rolurile care cer un cod după parolă: Administrator Global, Administrator, Contabilitate și Conducere.",
        "În „Notificări” apar doar tipurile pe care rolul dvs. le poate primi.",
        "Numărul de telefon pentru SMS nu se schimbă aici: îl introduce un administrator în fereastra utilizatorilor. Nici parola nu se schimbă aici, ci prin „Ați uitat parola?” pe pagina de conectare.",
      ],
      screen: [
        {
          label: "Coduri de conectare",
          text: "Codul de după parolă vine mereu pe e-mailul de serviciu. Dacă un administrator a introdus mobilul dvs., puteți apăsa „Permite SMS de rezervă”: primiți un SMS cu un cod, îl introduceți și apăsați „Confirmă”. Atunci pe pagina de conectare codul poate veni și prin SMS. „Oprește SMS-ul” lasă doar e-mailul.",
        },
        {
          label: "Notificări",
          text: "Cardul pliat cu setările notificărilor. Apăsați pe titlu pentru a-l deschide.",
        },
        {
          label: "Tip / Clopoțel CRM / Telegram / Push",
          text: "Pentru fiecare tip de notificare (Sarcini, Achiziții, Vânzări, Facturare și altele) trei comutatoare: dacă apare în clopoțelul CRM, dacă vine în Telegram și dacă vine pe dispozitivele dvs. (push). Implicit totul este pornit.",
        },
        {
          label: "Ore de liniște",
          text: "Ora „De la” și „Până la” când Telegram și push nu trebuie să vă deranjeze și ce se întâmplă atunci: „Trimite fără sunet” sau „Așteaptă sfârșitul orelor de liniște”. Clopoțelul le arată imediat. Implicit de la 20:00 la 08:00, fără sunet.",
        },
        {
          label: "Maximum, în 10 minute",
          text: "Câte notificări pot veni în 10 minute: 3, 5, 10 sau fără limită. Telegram și push se numără separat. Ce depășește limita vine într-un singur mesaj „încă N notificări în CRM”.",
        },
        {
          label: "Salvează",
          text: "Salvează setările notificărilor. Butonul este activ doar când ați schimbat ceva.",
        },
        {
          label: "Telegram",
          text: "Legarea contului Telegram de CRM, ca botul să știe cine trimite rapoartele și să vă trimită notificările. „Leagă Telegram” dă un cod pentru 10 minute; după legare apar numele contului și butonul „Deconectează”.",
        },
        {
          label: "Meniul utilizatorului",
          text: "Butonul cu numele dvs. din dreapta sus: „Profil”, „Temă”, „Limbă”, „Densitate tabele” și „Ieșire”. Limba și tema se păstrează în contul dvs.",
        },
        {
          label: "Link de calendar",
          text: "Vă dă o adresă personală la care se abonează Google Calendar, Outlook sau calendarul telefonului: acolo apar întâlnirile și sarcinile dvs. cu termen din CRM. Într-un singur sens: le schimbați în CRM. Adresa se arată o singură dată; „Înlocuiți linkul” și „Opriți linkul” opresc imediat adresa veche.",
        },
        {
          label: "Fotografie",
          text: "Fotografia dvs. pentru colegi: apare în meniul din dreapta sus și în lista utilizatorilor. Fără fotografie, acolo sunt inițialele dvs. „Șterge” readuce inițialele. Administratorul Global o poate pune în locul dvs.",
        },
        {
          label: "Dispozitivele Mele",
          text: "Calculatoarele și telefoanele pe care vin notificările, chiar și când CRM-ul este închis. Aici le activați pe acest dispozitiv, trimiteți un test și dezactivați oricare dispozitiv al dvs. Și ieșirea din CRM dezactivează dispozitivul.",
        },
      ],
      howTo: [
        {
          title: "Cum legați Telegram",
          steps: [
            "În cardul „Telegram”, apăsați „Leagă Telegram”.",
            "Apăsați „Deschide botul”: în Telegram se deschide botul cu comanda gata pregătită. Trimiteți-o.",
            "Dacă legătura nu se deschide, apăsați „Copiază comanda” și trimiteți singur botului rândul /start cu codul.",
            "Apăsați „Gata”. În card apare „Legat ca” cu numele contului dvs.",
          ],
          note: "Codul merge o singură dată și 10 minute. Dacă n-ați reușit, apăsați din nou „Leagă Telegram”.",
        },
        {
          title: "Cum opriți notificările de care nu aveți nevoie",
          steps: [
            "Deschideți cardul „Notificări”.",
            "Opriți „Clopoțel CRM” sau „Telegram” la tipurile care nu vă trebuie.",
            "Dacă vreți, potriviți „Ore de liniște” și limita pe 10 minute.",
            "Apăsați „Salvează”.",
          ],
        },
        {
          title: "Cum porniți SMS-ul de rezervă pentru codul de conectare",
          steps: [
            "În cardul „Coduri de conectare”, apăsați „Permite SMS de rezervă”.",
            "Introduceți codul din SMS și apăsați „Confirmă”.",
          ],
          note: "Dacă scrie că nu există număr, rugați un administrator să adauge numărul dvs. de mobil.",
        },
        {
          title: "Cum vedeți întâlnirile din CRM în Google Calendar sau pe telefon",
          steps: [
            "Pe cardul „Link de calendar”, apăsați „Creați link”.",
            "Apăsați „Copiați adresa” și lipiți-o în calendar: în Google Calendar „Alte calendare”, „+”, „Din URL”; pe iPhone „Setări”, „Calendar”, „Conturi”, „Adăugați calendar abonat”.",
            "Apăsați „Gata”. Calendarul se actualizează singur la câteva ore.",
          ],
          note: "Adresa e ca o parolă: cine o știe vede titlurile și orele întâlnirilor și sarcinilor dvs. Descrierile întâlnirilor nu sunt în ea. Dacă a ajuns la altcineva, apăsați „Înlocuiți linkul”.",
        },
        {
          title: "Cum vă puneți fotografia",
          steps: [
            "Pe cardul „Fotografie”, apăsați „Încarcă fotografia”.",
            "Alegeți un JPG, PNG sau WebP din calculator; pe telefon puteți face o poză.",
          ],
          note: "CRM decupează singur pătratul și salvează imediat. Dacă fața e tăiată, alegeți o poză în care e mai aproape de mijloc.",
        },
        {
          title: "Cum primiți notificări pe calculator sau pe telefon",
          steps: [
            "Deschideți cardul „Notificări”.",
            "La „Dispozitivele Mele”, apăsați „Activează pe Acest Dispozitiv”.",
            "La întrebarea browserului, apăsați „Permite”.",
            "Apăsați „Trimite un Test”: notificarea vine în câteva secunde.",
          ],
          note: "Pe iPhone adăugați mai întâi CRM-ul pe ecranul principal: în Safari „Partajare”, „Adăugați la ecranul principal”, apoi deschideți LIFT.md de pe pictograma nouă. Este nevoie de iOS 16.4 sau mai nou.",
        },
        {
          title: "Cum stabiliți felul în care secretara vorbește cu dvs.",
          steps: [
            "În josul paginii, în cardul „Cum vorbește secretara cu mine”, apăsați „Schimbă”.",
            "Alegeți limba, adresarea, tonul și lungimea răspunsului. La „Instrucțiuni” scrieți dorințele dvs.",
            "Salvați. Schimbările se aplică de la următorul apel.",
          ],
          note: "Cardul apare la cei care pot suna secretara. Administratorul Global vede aceste setări și le poate schimba.",
        },
      ],
      mistakes: [
        {
          problem: "Am pornit Telegram la notificări, dar mesajele nu vin.",
          fix: "Mai întâi legați Telegram în cardul „Telegram” de mai jos: până la legare mesajele nu se trimit.",
        },
        {
          problem: "Seara notificările din Telegram vin fără sunet sau abia dimineața.",
          fix: "Așa funcționează „Ore de liniște” (implicit de la 20:00 la 08:00). Schimbați orele sau opriți-le și apăsați „Salvează”.",
        },
        {
          problem: "„Salvează” nu se poate apăsa.",
          fix: "Fie nu ați schimbat nimic, fie la orele de liniște „De la” și „Până la” sunt la fel. Alegeți ore diferite.",
        },
        {
          problem: "Notificarea de test nu apare.",
          fix: "Verificați că notificările browserului sunt permise în setările calculatorului sau ale telefonului și că modul „Nu deranja” este oprit. Pe calculator browserul trebuie să fie pornit, măcar în fundal.",
        },
      ],
      captions: [
        "Profilul: coduri de conectare, notificări, Telegram și meniul utilizatorului.",
        "Notificările deschise: tipurile cu comutatoare și orele de liniște.",
        "Limita de mesaje pe 10 minute și butonul „Salvează”.",
        "Cardul „Link de calendar”: întâlnirile și sarcinile din CRM în calendarul dvs.",
        "„Dispozitivele Mele”: activarea notificărilor pe acest dispozitiv.",
      ],
    },
    en: {
      title: "Profile",
      purpose:
        "Your Profile holds your personal settings: your photo, how your sign-in code arrives, which notifications come to the CRM bell, to Telegram and to your devices, and your Telegram link. Open it from the user menu at the top right, under Profile.",
      access: [
        "Every staff member has a Profile, and each changes only their own settings.",
        "The Sign-in codes card is there only for roles that need a code after the password: Global Admin, Administrator, Accounting and Management.",
        "Notifications lists only the kinds your role can receive.",
        "The phone number for SMS is not changed here: an administrator enters it in the users window. The password is not changed here either, but through “Forgot your password?” on the sign-in page.",
      ],
      screen: [
        {
          label: "Sign-in codes",
          text: "The code after the password always comes to your work email. If an administrator entered your mobile, you can press “Allow SMS backup”: an SMS with a code arrives, you type it and press “Confirm”. Then the sign-in page can also send the code by SMS. “Turn off SMS backup” goes back to email only.",
        },
        {
          label: "Notifications",
          text: "The folded card with your notification settings. Press its title to open it.",
        },
        {
          label: "Kind / CRM bell / Telegram / Push",
          text: "For each kind of notification (Tasks, Procurement, Sales, Billing and others) three switches: whether it shows in the CRM bell, whether it comes in Telegram and whether it comes to your devices (push). Everything is on by default.",
        },
        {
          label: "Quiet hours",
          text: "The “From” and “To” time when Telegram and push must not disturb you, and what happens then: “Send without sound” or “Wait until quiet hours end”. The bell shows notifications at once. By default 20:00 to 08:00, without sound.",
        },
        {
          label: "At most, in 10 minutes",
          text: "How many notifications may arrive in 10 minutes: 3, 5, 10 or no limit. Telegram and push are counted separately. Anything over the limit arrives as one message: “N more notifications in the CRM”.",
        },
        {
          label: "Save",
          text: "Saves your notification settings. The button works only when something changed.",
        },
        {
          label: "Telegram",
          text: "Links your Telegram account to the CRM, so the bot knows who sends field reports and can send you notifications. “Link Telegram” gives a code for 10 minutes; once linked, the card shows the account name and an “Unlink” button.",
        },
        {
          label: "User menu",
          text: "The button with your name at the top right: Profile, Theme, Language, Table density and Sign out. Language and theme are kept in your account.",
        },
        {
          label: "Calendar link",
          text: "Gives you a personal address that Google Calendar, Outlook or your phone's calendar subscribes to: your meetings and tasks with a due date from the CRM show there. One way: change them in the CRM. The address is shown once; “Replace link” and “Stop link” stop the old one at once.",
        },
        {
          label: "Photo",
          text: "Your photo for colleagues: it shows in the menu at the top right and in the users list. Without one, your initials are there. “Remove” brings the initials back. The Global Admin can set it for you.",
        },
        {
          label: "My Devices",
          text: "The computers and phones that get notifications, even when the CRM is closed. Turn them on for this device, send a test, or turn off any of your devices here. Signing out of the CRM turns the device off too.",
        },
      ],
      howTo: [
        {
          title: "How to link Telegram",
          steps: [
            "On the Telegram card, press “Link Telegram”.",
            "Press “Open the bot”: the bot opens in Telegram with the command ready. Send it.",
            "If the link does not open, press “Copy command” and send the /start line with the code to the bot yourself.",
            "Press “Done”. The card now says “Linked as” with your account name.",
          ],
          note: "The code works once, for 10 minutes. If you ran out of time, press “Link Telegram” again.",
        },
        {
          title: "How to turn off notifications you don't need",
          steps: [
            "Open the Notifications card.",
            "Turn off “CRM bell” or “Telegram” for the kinds you don't need.",
            "If you like, set the quiet hours and the 10-minute limit.",
            "Press “Save”.",
          ],
        },
        {
          title: "How to turn on the SMS backup for sign-in codes",
          steps: [
            "On the Sign-in codes card, press “Allow SMS backup”.",
            "Type the code from the SMS and press “Confirm”.",
          ],
          note: "If it says there is no number, ask an administrator to add your mobile number.",
        },
        {
          title: "How to see CRM meetings in Google Calendar or on your phone",
          steps: [
            "On the Calendar link card, press “Create link”.",
            "Press “Copy address” and paste it into your calendar: in Google Calendar “Other calendars”, “+”, “From URL”; on an iPhone “Settings”, “Calendar”, “Accounts”, “Add Subscribed Calendar”.",
            "Press “Done”. The calendar refreshes by itself every few hours.",
          ],
          note: "The address works like a password: whoever has it sees the titles and times of your meetings and tasks. Meeting descriptions are not in it. If it got out, press “Replace link”.",
        },
        {
          title: "How to set your photo",
          steps: [
            "On the Photo card, press “Upload photo”.",
            "Choose a JPG, PNG or WebP on your computer; on a phone you can take a picture.",
          ],
          note: "The CRM cuts the square and saves it at once. If your face is cut off, choose a picture where it is closer to the middle.",
        },
        {
          title: "How to get notifications on your computer or phone",
          steps: [
            "Open the Notifications card.",
            "Under My Devices, press “Turn On on This Device”.",
            "When the browser asks, press “Allow”.",
            "Press “Send a Test”: a notification arrives in a few seconds.",
          ],
          note: "On an iPhone, add the CRM to the Home Screen first: in Safari “Share”, “Add to Home Screen”, then open LIFT.md from the new icon. It needs iOS 16.4 or later.",
        },
        {
          title: "How to set how the secretary speaks with me",
          steps: [
            "At the bottom of the page, on the card “How the Secretary Speaks with Me”, press “Change”.",
            "Choose the language, how to address you, the tone and the answer length. Write your own wishes under Instructions.",
            "Save. The change applies from the next call.",
          ],
          note: "The card is there for people who may call the secretary. The Global Admin sees these settings and can change them.",
        },
      ],
      mistakes: [
        {
          problem: "I turned Telegram on for notifications, but no messages come.",
          fix: "First link Telegram on the Telegram card below: until then no messages are sent.",
        },
        {
          problem:
            "In the evening Telegram notifications come without sound, or only in the morning.",
          fix: "That is what quiet hours do (by default 20:00 to 08:00). Change the times or turn them off, then press “Save”.",
        },
        {
          problem: "“Save” can't be pressed.",
          fix: "Either nothing changed, or the quiet hours' “From” and “To” are the same. Choose different times.",
        },
        {
          problem: "The test notification does not show.",
          fix: "Check that notifications from the browser are allowed in the computer's or phone's settings and that Do Not Disturb is off. On a computer the browser must be running, at least in the background.",
        },
      ],
      captions: [
        "Profile: sign-in codes, notifications, Telegram and the user menu.",
        "Notifications opened: the kinds with their switches and the quiet hours.",
        "The 10-minute message limit and the Save button.",
        "The Calendar link card: CRM meetings and tasks in your own calendar.",
        "My Devices: turning notifications on for this device.",
      ],
    },
  },
};
