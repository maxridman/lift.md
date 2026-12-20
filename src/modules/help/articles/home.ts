import type { HelpArticle } from "../engine/article";

/**
 * Overview > Home: the start page after sign-in (ADR-100). No screenshots:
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
        "Главная — первая страница CRM после входа. На ней видно, под каким именем и с какой ролью вы вошли, и последние новости компании и обновлений CRM. Свои рабочие окна вы открываете из меню слева.",
      access: [
        "Главную видит каждый сотрудник, но не каждый на ней остаётся.",
        "Техник и Монтаж сразу попадают на главную телефона (/m) с их лифтами и задачами.",
        "Руководство и Главный Администратор сразу попадают в «Обзор» с цифрами компании.",
        "Остальные роли видят Главную, описанную здесь. Изменить на ней ничего нельзя: это только просмотр.",
      ],
      screen: [
        {
          label: "Ваше имя",
          text: "Заголовок страницы — имя, под которым вы вошли. Если имя чужое, выйдите через меню пользователя и войдите заново.",
        },
        {
          label: "Вы вошли, роль",
          text: "Ваша роль в CRM. От неё зависит, какие окна есть в меню и что вы можете менять.",
        },
        {
          label: "Что Нового",
          text: "Последние новости компании и обновления CRM. Сверху написано, сколько из них вы ещё не прочитали. Нажмите на новость, чтобы открыть её целиком.",
        },
        {
          label: "Все Новости",
          text: "Ссылка в карточке «Что Нового»: открывает окно «Новости» со всей лентой.",
        },
      ],
      howTo: [
        {
          title: "Как начать рабочий день",
          steps: [
            "Войдите в CRM. Она откроется на вашем языке и на вашей стартовой странице.",
            "Посмотрите в «Что Нового», нет ли важной новости или нового обновления CRM.",
            "Проверьте колокольчик вверху справа: там непрочитанные уведомления о вашей работе.",
            "Откройте нужное окно из меню слева.",
          ],
        },
        {
          title: "Как узнать, что изменилось в CRM",
          steps: [
            "В карточке «Что Нового» нажмите на строку с номером версии.",
            "Откроется список изменений этой версии со ссылками на справку по каждому окну.",
          ],
        },
      ],
      mistakes: [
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
        "Acasă este prima pagină a CRM-ului după conectare. Aici vedeți cu ce nume și cu ce rol v-ați conectat, plus ultimele noutăți ale companiei și ale actualizărilor CRM. Ferestrele de lucru le deschideți din meniul din stânga.",
      access: [
        "Pagina Acasă o vede orice angajat, dar nu toți rămân pe ea.",
        "Tehnicianul și Montajul ajung direct pe pagina de start a telefonului (/m), cu ascensoarele și sarcinile lor.",
        "Conducerea și Administratorul Global ajung direct în „Prezentare Generală”, cu cifrele companiei.",
        "Celelalte roluri văd pagina Acasă descrisă aici. Nu se poate schimba nimic pe ea: este doar pentru vizualizare.",
      ],
      screen: [
        {
          label: "Numele dvs.",
          text: "Titlul paginii este numele cu care v-ați conectat. Dacă nu este al dvs., ieșiți din meniul utilizatorului și conectați-vă din nou.",
        },
        {
          label: "Autentificat, rol",
          text: "Rolul dvs. în CRM. De el depind ferestrele din meniu și ce puteți modifica.",
        },
        {
          label: "Ce E Nou",
          text: "Ultimele noutăți ale companiei și actualizările CRM. Sus scrie câte nu ați citit încă. Apăsați pe o noutate pentru a o deschide în întregime.",
        },
        {
          label: "Toate Noutățile",
          text: "Legătura din cardul „Ce E Nou”: deschide fereastra Noutăți cu tot fluxul.",
        },
      ],
      howTo: [
        {
          title: "Cum începeți ziua de lucru",
          steps: [
            "Conectați-vă la CRM. Se deschide în limba dvs. și pe pagina dvs. de start.",
            "Uitați-vă în „Ce E Nou” dacă există o noutate importantă sau o actualizare nouă a CRM-ului.",
            "Verificați clopoțelul din dreapta sus: acolo sunt notificările necitite despre lucrul dvs.",
            "Deschideți fereastra de care aveți nevoie din meniul din stânga.",
          ],
        },
        {
          title: "Cum aflați ce s-a schimbat în CRM",
          steps: [
            "În cardul „Ce E Nou”, apăsați pe rândul cu numărul versiunii.",
            "Se deschide lista schimbărilor din acea versiune, cu legături spre ajutorul fiecărei ferestre.",
          ],
        },
      ],
      mistakes: [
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
        "Home is the CRM's first page after you sign in. It shows the name and role you are signed in with, and the latest company news and CRM updates. You open your working windows from the menu on the left.",
      access: [
        "Every staff member can open Home, but not everyone stays on it.",
        "Technician and Installation go straight to the phone home (/m) with their elevators and tasks.",
        "Management and the Global Admin go straight to the Overview with the company's figures.",
        "Every other role sees the Home described here. Nothing can be changed on it: it is for reading only.",
      ],
      screen: [
        {
          label: "Your name",
          text: "The page title is the name you are signed in with. If it is not yours, sign out from the user menu and sign in again.",
        },
        {
          label: "Signed in, role",
          text: "Your role in the CRM. It decides which windows are in the menu and what you may change.",
        },
        {
          label: "What's New",
          text: "The latest company news and CRM updates. The top line says how many you have not read yet. Press an item to open it in full.",
        },
        {
          label: "All News",
          text: "The link on the What's New card: opens the News window with the whole feed.",
        },
      ],
      howTo: [
        {
          title: "How to start the working day",
          steps: [
            "Sign in to the CRM. It opens in your language and on your start page.",
            "Look at What's New for important news or a new CRM update.",
            "Check the bell at the top right: it holds the unread notifications about your work.",
            "Open the window you need from the menu on the left.",
          ],
        },
        {
          title: "How to find out what changed in the CRM",
          steps: [
            "On the What's New card, press the line with the version number.",
            "The list of that version's changes opens, with links to the help of each window.",
          ],
        },
      ],
      mistakes: [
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
