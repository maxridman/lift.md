import type { HelpArticle } from "../engine/article";

/** Overview > All Notifications: every notice of the person, linked from the bell (ADR-097, ADR-100). */
export const notifications: HelpArticle = {
  id: "notifications",
  section: "overview",
  routes: ["/notifications"],
  permissions: ["help.read"],
  related: ["profile", "home", "tasks", "suggestions"],
  screenshots: ["page", "bell"],
  text: {
    ru: {
      title: "Все Уведомления",
      purpose:
        "CRM сама сообщает вам о работе, которая вас касается: новая задача, ответ по вашему запросу, предложение на одобрение, ошибка e-Factura и так далее. Колокольчик вверху показывает только непрочитанные уведомления, а это окно — все ваши уведомления, прочитанные и нет, сначала новые.",
      access: [
        "Окно есть у каждого сотрудника, и каждый видит только свои уведомления.",
        "Какие уведомления к вам приходят, зависит от ваших прав: например, о новых заявках на закупку узнают те, кто ведёт закупки.",
        "Какие виды уведомлений показывать в колокольчике и присылать в Telegram, каждый выбирает сам в «Профиле».",
      ],
      screen: [
        {
          label: "Колокольчик",
          text: "Кнопка вверху справа на каждой странице. Красная точка значит, что есть непрочитанные уведомления.",
        },
        {
          label: "Уведомления (список колокольчика)",
          text: "Открывается по нажатию на колокольчик: только непрочитанные. «Отметить все как прочитанные» очищает список, «Все уведомления» открывает это окно.",
        },
        {
          label: "Все Уведомления",
          text: "Заголовок окна со всеми вашими уведомлениями.",
        },
        {
          label: "Уведомления",
          text: "Список: что случилось, подробности и когда. Непрочитанные отмечены синей точкой и жирным шрифтом. Нажмите на уведомление, чтобы открыть окно, о котором оно, — оно станет прочитанным. «Отметить все как прочитанные» есть, пока остались непрочитанные. По 50 на странице, внизу листание.",
        },
        {
          label: "Меню пользователя",
          text: "Кнопка с вашим именем вверху справа. Через «Профиль» вы выбираете, какие уведомления приходят в колокольчик и в Telegram.",
        },
      ],
      howTo: [
        {
          title: "Как разобрать уведомления",
          steps: [
            "Нажмите на колокольчик вверху справа.",
            "Нажмите на уведомление: откроется окно, о котором оно, а уведомление станет прочитанным.",
            "Если всё уже просмотрено, нажмите «Отметить все как прочитанные».",
          ],
        },
        {
          title: "Как найти старое уведомление",
          steps: [
            "Откройте колокольчик и нажмите «Все уведомления» внизу.",
            "Найдите уведомление в списке; если его нет на первой странице, листайте внизу.",
          ],
        },
        {
          title: "Как получать уведомления в Telegram",
          steps: [
            "Откройте меню пользователя и выберите «Профиль».",
            "Привяжите Telegram в карточке «Telegram».",
            "В карточке «Уведомления» включите для нужных видов переключатель «Telegram» и нажмите «Сохранить».",
          ],
          note: "Каждое уведомление колокольчика тогда приходит и в Telegram, на вашем языке, с кнопкой для открытия в CRM. В тихие часы Telegram присылает их без звука или позже, как вы выбрали.",
        },
      ],
      mistakes: [
        {
          problem: "Уведомления определённого вида больше не появляются в колокольчике.",
          fix: "Скорее всего, для этого вида выключен «Колокольчик CRM» в «Профиле», карточка «Уведомления». Включите его и нажмите «Сохранить».",
        },
        {
          problem: "Колокольчик пуст, а уведомление нужно найти.",
          fix: "В колокольчике только непрочитанные. Прочитанные остаются в «Все уведомления».",
        },
      ],
      captions: [
        "Все уведомления: колокольчик, список и меню пользователя.",
        "Открытый колокольчик с непрочитанными уведомлениями.",
      ],
    },
    ro: {
      title: "Toate Notificările",
      purpose:
        "CRM-ul vă anunță singur despre lucrul care vă privește: o sarcină nouă, un răspuns la cererea dvs., o ofertă de aprobat, o eroare e-Factura și altele. Clopoțelul de sus arată doar notificările necitite, iar această fereastră le arată pe toate, citite sau nu, cele mai noi întâi.",
      access: [
        "Fereastra o are orice angajat și fiecare își vede doar propriile notificări.",
        "Ce notificări primiți depinde de drepturile dvs.: de exemplu, de cererile de achiziție noi află cei care se ocupă de achiziții.",
        "Ce tipuri de notificări apar în clopoțel și vin în Telegram alege fiecare singur, în Profil.",
      ],
      screen: [
        {
          label: "Clopoțelul",
          text: "Butonul din dreapta sus, pe fiecare pagină. Punctul roșu înseamnă că aveți notificări necitite.",
        },
        {
          label: "Notificări (lista clopoțelului)",
          text: "Se deschide când apăsați pe clopoțel: doar cele necitite. „Marchează toate ca citite” golește lista, „Toate notificările” deschide această fereastră.",
        },
        {
          label: "Toate Notificările",
          text: "Titlul ferestrei cu toate notificările dvs.",
        },
        {
          label: "Notificări",
          text: "Lista: ce s-a întâmplat, detaliile și când. Cele necitite au un punct albastru și scris îngroșat. Apăsați pe o notificare pentru a deschide fereastra despre care este; devine citită. „Marchează toate ca citite” apare cât timp mai sunt necitite. Câte 50 pe pagină, cu paginare jos.",
        },
        {
          label: "Meniul utilizatorului",
          text: "Butonul cu numele dvs. din dreapta sus. Din „Profil” alegeți ce notificări vin în clopoțel și în Telegram.",
        },
      ],
      howTo: [
        {
          title: "Cum parcurgeți notificările",
          steps: [
            "Apăsați pe clopoțelul din dreapta sus.",
            "Apăsați pe o notificare: se deschide fereastra despre care este, iar notificarea devine citită.",
            "Dacă ați văzut tot, apăsați „Marchează toate ca citite”.",
          ],
        },
        {
          title: "Cum găsiți o notificare mai veche",
          steps: [
            "Deschideți clopoțelul și apăsați „Toate notificările” jos.",
            "Căutați notificarea în listă; dacă nu e pe prima pagină, treceți la pagina următoare jos.",
          ],
        },
        {
          title: "Cum primiți notificările în Telegram",
          steps: [
            "Deschideți meniul utilizatorului și alegeți „Profil”.",
            "Legați Telegram în cardul „Telegram”.",
            "În cardul „Notificări”, porniți comutatorul „Telegram” la tipurile dorite și apăsați „Salvează”.",
          ],
          note: "Atunci fiecare notificare din clopoțel vine și în Telegram, în limba dvs., cu un buton pentru a o deschide în CRM. În orele de liniște Telegram le trimite fără sunet sau mai târziu, cum ați ales.",
        },
      ],
      mistakes: [
        {
          problem: "Notificările de un anumit tip nu mai apar în clopoțel.",
          fix: "Probabil la acel tip este oprit „Clopoțel CRM” în Profil, cardul „Notificări”. Porniți-l și apăsați „Salvează”.",
        },
        {
          problem: "Clopoțelul e gol, dar trebuie să găsesc o notificare.",
          fix: "Clopoțelul arată doar necititele. Cele citite rămân în „Toate notificările”.",
        },
      ],
      captions: [
        "Toate notificările: clopoțelul, lista și meniul utilizatorului.",
        "Clopoțelul deschis, cu notificările necitite.",
      ],
    },
    en: {
      title: "All Notifications",
      purpose:
        "The CRM tells you itself about work that concerns you: a new task, a reply on your request, an offer to approve, an e-Factura error and so on. The bell at the top shows unread notifications only; this window shows all of yours, read or not, newest first.",
      access: [
        "Every staff member has this window, and each sees only their own notifications.",
        "Which notifications you get depends on your rights: for example, new purchase requests reach the people who handle procurement.",
        "Each person chooses on their Profile which kinds of notifications show in the bell and come in Telegram.",
      ],
      screen: [
        {
          label: "Bell",
          text: "The button at the top right of every page. A red dot means you have unread notifications.",
        },
        {
          label: "Notifications (the bell's list)",
          text: "Opens when you press the bell: unread ones only. “Mark all as read” clears the list, “All notifications” opens this window.",
        },
        {
          label: "All Notifications",
          text: "The title of the window with all your notifications.",
        },
        {
          label: "Notifications",
          text: "The list: what happened, the details and when. Unread ones have a blue dot and bold text. Press a notification to open the window it is about; it becomes read. “Mark all as read” is there while any are unread. 50 to a page, with paging at the bottom.",
        },
        {
          label: "User menu",
          text: "The button with your name at the top right. Under Profile you choose which notifications come to the bell and to Telegram.",
        },
      ],
      howTo: [
        {
          title: "How to go through your notifications",
          steps: [
            "Press the bell at the top right.",
            "Press a notification: the window it is about opens, and the notification becomes read.",
            "When you have seen everything, press “Mark all as read”.",
          ],
        },
        {
          title: "How to find an older notification",
          steps: [
            "Open the bell and press “All notifications” at the bottom.",
            "Find it in the list; if it is not on the first page, page on at the bottom.",
          ],
        },
        {
          title: "How to get notifications in Telegram",
          steps: [
            "Open the user menu and choose Profile.",
            "Link Telegram on the Telegram card.",
            "On the Notifications card, turn on the Telegram switch for the kinds you want and press “Save”.",
          ],
          note: "Then every bell notification also comes in Telegram, in your language, with a button to open it in the CRM. In quiet hours Telegram sends them without sound or later, as you chose.",
        },
      ],
      mistakes: [
        {
          problem: "Notifications of one kind no longer show in the bell.",
          fix: "Probably “CRM bell” is off for that kind on your Profile, Notifications card. Turn it on and press “Save”.",
        },
        {
          problem: "The bell is empty, but I need to find a notification.",
          fix: "The bell shows unread ones only. Read ones stay under “All notifications”.",
        },
      ],
      captions: [
        "All notifications: the bell, the list and the user menu.",
        "The open bell with unread notifications.",
      ],
    },
  },
};
