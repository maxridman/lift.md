import type { HelpArticle } from "../engine/article";

/** Administration > Users & Roles > Roles: built-in and custom roles, their sign-in and permissions (ADR-045, ADR-061). */
export const roles: HelpArticle = {
  id: "roles",
  section: "administration",
  routes: ["/admin/roles", "/admin/roles/[code]", "/admin/roles/new"],
  permissions: ["identity.role.manage"],
  related: ["users", "admin-audit"],
  screenshots: ["list", "role", "save"],
  guides: [
    {
      id: "create-role",
      howTo: 0,
      permissions: ["identity.role.manage"],
      steps: [
        { textStep: 0, page: "/admin/roles", target: "roles.new" },
        { textStep: 3, page: "/admin/roles/new", target: "roles.permissions" },
        { textStep: 3, page: "/admin/roles/new", target: "roles.save" },
      ],
    },
    {
      id: "change-role",
      howTo: 1,
      permissions: ["identity.role.manage"],
      steps: [
        { textStep: 0, page: "/admin/roles", target: "table.admin-roles" },
        { textStep: 1, page: "/admin/roles/[code]", target: "roles.permissions" },
        { textStep: 2, page: "/admin/roles/[code]", target: "roles.save" },
      ],
    },
    {
      id: "delete-role",
      howTo: 2,
      permissions: ["identity.role.manage"],
      steps: [
        { textStep: 1, page: "/admin/roles", target: "table.admin-roles" },
        { textStep: 1, page: "/admin/roles/[code]", target: "roles.delete" },
        { textStep: 1, page: "/admin/roles/[code]", target: "roles.delete-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Роли",
      captions: [
        "Роли: список встроенных и своих ролей.",
        "Страница роли: название, вход и права.",
        "Кнопка сохранения внизу страницы роли.",
      ],
      purpose:
        "Роль задаёт, что по умолчанию может каждый пользователь с этой ролью и как долго он остаётся в системе. Здесь Главный Администратор меняет права встроенных ролей и создаёт свои роли для особых должностей.",
      access: [
        "Окно видит только Главный Администратор.",
        "Роль «Главный Администратор» всегда имеет все права: её нельзя изменить или удалить.",
        "Свою собственную роль изменить нельзя: страница открывается только для просмотра, менять её должен другой человек с правом управления ролями.",
        "Права на зарплату нельзя включить в роль: их выдают отдельному человеку в окне «Пользователи».",
      ],
      screen: [
        {
          label: "Пользователи / Роли",
          text: "Вкладки раздела: переход к списку пользователей и обратно.",
        },
        { label: "Поиск ролей", text: "Ищет роль по названию." },
        {
          label: "Новая роль",
          text: "Открывает страницу новой своей роли.",
        },
        {
          label: "Тип",
          text: "«Встроенная» — роль, которая есть в CRM изначально. «Своя» — роль, созданная здесь.",
        },
        {
          label: "Вход",
          text: "Как долго пользователи роли остаются в системе: «Офис: 7 дней, выход после 12 ч бездействия», «Офис: 7 дней» или «Выездные сотрудники: 30 дней».",
        },
        {
          label: "Строка роли",
          text: "Название, тип, вход, сколько прав в роли и у скольких пользователей она есть. Нажмите, чтобы открыть роль.",
        },
        {
          label: "Название на каждом языке",
          text: "У своей роли три обязательных названия: на румынском, русском и английском. Встроенная роль сохраняет своё название на всех языках.",
        },
        {
          label: "Как входят пользователи с этой ролью",
          text: "Выбор одного из трёх вариантов входа, как в колонке «Вход».",
        },
        {
          label: "Права",
          text: "Все права CRM в тех же восьми разделах, что и на странице пользователя, с флажками. Нажмите на раздел, чтобы раскрыть его, или найдите право поиском «Найти право». Права с пометкой «Это право есть у каждой роли» отмечены всегда и не снимаются. Метка «Важное» стоит у прав на деньги и доступ.",
        },
        {
          label: "Создать роль / Сохранить",
          text: "Записывает роль. «Отмена» возвращает к списку без изменений. У своей (созданной здесь) роли вверху есть ещё «Удалить роль»; удалить можно только роль, которой нет ни у одного пользователя.",
        },
      ],
      howTo: [
        {
          title: "Как создать свою роль",
          steps: [
            "Нажмите «Новая роль».",
            "Впишите название на румынском, русском и английском.",
            "Выберите, как входят пользователи с этой ролью.",
            "Раскройте нужные разделы, отметьте права и нажмите «Создать роль».",
            "Назначьте роль сотрудникам на их страницах в окне «Пользователи».",
          ],
        },
        {
          title: "Как изменить права всей роли",
          steps: [
            "Откройте роль в списке.",
            "В карточке «Права» раскройте раздел, поставьте или снимите флажки.",
            "Нажмите «Сохранить». Изменение касается всех пользователей с этой ролью.",
          ],
          note: "Если нужно изменить доступ одному человеку, не меняйте роль: выдайте или отзовите право на его странице в окне «Пользователи». Все изменения ролей записываются в «Аудит».",
        },
        {
          title: "Как удалить свою роль",
          steps: [
            "Сначала назначьте всем её пользователям, включая деактивированных, другую роль.",
            "Откройте роль, нажмите «Удалить роль» и подтвердите.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "«Эта роль ещё есть у пользователей».",
          fix: "Удалить можно только роль, которой нет ни у кого, даже у деактивированных. Назначьте им другую роль.",
        },
        {
          problem:
            "«Хотя бы один активный пользователь должен сохранить право управлять пользователями».",
          fix: "Вы убрали из роли право управлять пользователями у последних, кто его имел. Оставьте его в роли или выдайте кому-то отдельно.",
        },
      ],
    },
    ro: {
      title: "Roluri",
      captions: [
        "Roluri: lista rolurilor de bază și a celor personalizate.",
        "Pagina rolului: denumire, autentificare și permisiuni.",
        "Butonul de salvare de la capătul paginii rolului.",
      ],
      purpose:
        "Rolul stabilește ce poate face implicit fiecare utilizator cu acest rol și cât timp rămâne autentificat. Aici Administratorul Global schimbă permisiunile rolurilor de bază și creează roluri personalizate pentru funcții speciale.",
      access: [
        "Fereastra o vede doar Administratorul Global.",
        "Rolul Administrator Global are mereu toate permisiunile: nu poate fi modificat sau șters.",
        "Propriul rol nu îl puteți modifica: pagina se deschide doar pentru vizualizare, iar schimbarea o face altă persoană care gestionează rolurile.",
        "Permisiunile pentru salarii nu pot intra într-un rol: se acordă unei persoane anume în fereastra Utilizatori.",
      ],
      screen: [
        {
          label: "Utilizatori / Roluri",
          text: "Filele secțiunii: trecerea la lista utilizatorilor și înapoi.",
        },
        { label: "Căutați roluri", text: "Caută rolul după denumire." },
        {
          label: "Rol nou",
          text: "Deschide pagina unui rol personalizat nou.",
        },
        {
          label: "Tip",
          text: "„De Bază” este un rol care există în CRM de la început. „Personalizat” este un rol creat aici.",
        },
        {
          label: "Autentificare",
          text: "Cât timp rămân autentificați utilizatorii rolului: „Birou: 7 zile, deconectare după 12 h de inactivitate”, „Birou: 7 zile” sau „Teren: 30 de zile”.",
        },
        {
          label: "Rândul rolului",
          text: "Denumire, tip, autentificare, câte permisiuni are rolul și câți utilizatori îl au. Apăsați pentru a deschide rolul.",
        },
        {
          label: "Denumirea în fiecare limbă",
          text: "Un rol personalizat are trei denumiri obligatorii: în română, rusă și engleză. Un rol de bază își păstrează denumirea în toate limbile.",
        },
        {
          label: "Cum se autentifică utilizatorii acestui rol",
          text: "Alegerea uneia dintre cele trei variante de autentificare, ca în coloana „Autentificare”.",
        },
        {
          label: "Permisiuni",
          text: "Toate permisiunile din CRM, cu bife, în aceleași opt secțiuni ca pe pagina utilizatorului. Apăsați pe o secțiune ca s-o deschideți sau găsiți permisiunea cu „Căutați un drept”. Cele marcate „Orice rol are această permisiune” sunt mereu bifate și nu se pot debifa. Eticheta „Sensibil” e la permisiunile pe bani și acces.",
        },
        {
          label: "Creează rolul / Salvează",
          text: "Salvează rolul. „Anulează” revine la listă fără schimbări. La un rol personalizat sus mai este „Șterge rolul”; se poate șterge doar un rol pe care nu îl are niciun utilizator.",
        },
      ],
      howTo: [
        {
          title: "Cum creați un rol personalizat",
          steps: [
            "Apăsați „Rol nou”.",
            "Scrieți denumirea în română, rusă și engleză.",
            "Alegeți cum se autentifică utilizatorii acestui rol.",
            "Deschideți secțiunile, bifați permisiunile necesare și apăsați „Creează rolul”.",
            "Dați rolul angajaților, pe paginile lor din fereastra Utilizatori.",
          ],
        },
        {
          title: "Cum schimbați permisiunile unui rol întreg",
          steps: [
            "Deschideți rolul din listă.",
            "În cardul „Permisiuni” deschideți secțiunea și bifați sau debifați.",
            "Apăsați „Salvează”. Schimbarea este valabilă pentru toți utilizatorii cu acest rol.",
          ],
          note: "Dacă trebuie schimbat accesul unei singure persoane, nu schimbați rolul: acordați sau retrageți dreptul pe pagina ei din fereastra Utilizatori. Toate modificările rolurilor se înregistrează în Audit.",
        },
        {
          title: "Cum ștergeți un rol personalizat",
          steps: [
            "Dați mai întâi tuturor utilizatorilor lui, inclusiv celor dezactivați, alt rol.",
            "Deschideți rolul, apăsați „Șterge rolul” și confirmați.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "„Unii utilizatori încă au acest rol”.",
          fix: "Se poate șterge doar un rol pe care nu îl are nimeni, nici cei dezactivați. Dați-le alt rol.",
        },
        {
          problem:
            "„Cel puțin un utilizator activ trebuie să păstreze dreptul de gestionare a utilizatorilor”.",
          fix: "Ați scos din rol dreptul de gestionare a utilizatorilor de la ultimii care îl aveau. Lăsați-l în rol sau acordați-l cuiva separat.",
        },
      ],
    },
    en: {
      title: "Roles",
      captions: [
        "Roles: the list of built-in and custom roles.",
        "A role's page: name, sign-in and permissions.",
        "The save button at the end of a role's page.",
      ],
      purpose:
        "A role sets what every user with it can do by default and how long they stay signed in. Here the Global Admin changes the permissions of the built-in roles and creates custom roles for special jobs.",
      access: [
        "Only the Global Admin sees this window.",
        "The Global Admin role always has every permission: it can't be changed or deleted.",
        "You can't edit your own role: its page opens read-only, and another person with role management must change it.",
        "Payroll permissions can't be part of a role: they are granted to a named person in the Users window.",
      ],
      screen: [
        {
          label: "Users / Roles",
          text: "The section's tabs: go to the user list and back.",
        },
        { label: "Search roles", text: "Finds a role by its name." },
        {
          label: "New role",
          text: "Opens the page of a new custom role.",
        },
        {
          label: "Type",
          text: "“Built-In” is a role the CRM comes with. “Custom” is a role created here.",
        },
        {
          label: "Sign-In",
          text: "How long the role's users stay signed in: “Office: 7 days, signed out after 12 h without activity”, “Office: 7 days” or “Field staff: 30 days”.",
        },
        {
          label: "Role row",
          text: "Name, type, sign-in, how many permissions the role has and how many users have it. Press it to open the role.",
        },
        {
          label: "Name in each language",
          text: "A custom role has three required names: in Romanian, Russian and English. A built-in role keeps its name in every language.",
        },
        {
          label: "How users of this role sign in",
          text: "Pick one of the three sign-in options, as in the “Sign-In” column.",
        },
        {
          label: "Permissions",
          text: "Every CRM permission, with tick boxes, in the same eight sections as on a user's page. Press a section to open it, or use “Find a permission”. Those marked “Every role has this” are always ticked and can't be cleared. “Sensitive” marks permissions over money and access.",
        },
        {
          label: "Create role / Save",
          text: "Saves the role. “Cancel” goes back to the list without changes. A custom role also shows “Delete role” at the top; only a role that no user has can be deleted.",
        },
      ],
      howTo: [
        {
          title: "How to create a custom role",
          steps: [
            "Press “New role”.",
            "Write its name in Romanian, Russian and English.",
            "Pick how users of this role sign in.",
            "Open the sections, tick the permissions it needs and press “Create role”.",
            "Give the role to staff on their pages in the Users window.",
          ],
        },
        {
          title: "How to change the permissions of a whole role",
          steps: [
            "Open the role from the list.",
            "In the “Permissions” card, open a section and tick or clear boxes.",
            "Press “Save”. The change applies to every user with this role.",
          ],
          note: "To change the access of one person only, don't change the role: grant or revoke the permission on their page in the Users window. Every role change is recorded in Audit.",
        },
        {
          title: "How to delete a custom role",
          steps: [
            "First give all its users, deactivated ones included, another role.",
            "Open the role, press “Delete role” and confirm.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "“Users still have this role.”",
          fix: "Only a role that nobody has, deactivated users included, can be deleted. Give them another role first.",
        },
        {
          problem: "“At least one active user must keep the right to manage users.”",
          fix: "You took user management out of the role of the last people who had it. Keep it in the role, or grant it to someone separately.",
        },
      ],
    },
  },
};
