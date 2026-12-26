import type { HelpArticle } from "../engine/article";

/** Register > Company Search and one company's page (ADR-062). */
export const companies: HelpArticle = {
  id: "companies",
  section: "register",
  routes: ["/register/companies", "/register/companies/[idno]"],
  permissions: ["companydir.read"],
  related: ["clients", "register-changes"],
  screenshots: ["search"],
  guides: [
    {
      id: "add-company-client",
      howTo: 1,
      permissions: ["register.client.write", "companydir.read"],
      steps: [
        {
          textStep: 0,
          page: "/register/companies",
          target: "table.register-company-search",
          look: true,
        },
        { textStep: 0, page: "/register/companies", target: "companies.add" },
        { textStep: 1, page: "/register/companies/[idno]", target: "create-client.legalAddress" },
        { textStep: 2, page: "/register/companies/[idno]", target: "create-client.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Поиск Компаний",
      captions: ["Поиск Компаний: поле поиска и результаты из госреестра."],
      purpose:
        "Здесь можно найти любую компанию Молдовы в копии государственного реестра по названию или IDNO. Видно её статус, руководителей, учредителей с долями и виды деятельности, а также является ли она уже нашим клиентом. Отсюда же компанию можно сразу добавить как клиента.",
      access: [
        "Окно видят все сотрудники, кроме ролей Техник и Монтаж.",
        "Кнопку «Добавить Как Клиента» видят те, кто может создавать клиентов: Бухгалтерия, Руководитель Обслуживания, Продажи, Администратор и Главный Администратор.",
        "Можно сделать до 30 поисков в минуту (вместе с поиском в форме нового клиента). Сверх этого окно попросит подождать минуту.",
      ],
      screen: [
        {
          label: "Название компании или IDNO",
          text: "Введите не менее 2 букв названия или не менее 4 цифр IDNO и нажмите Enter.",
        },
        {
          label: "Результаты",
          text: "Колонки Название, IDNO, Статус и Наш Клиент. Нажмите на название, чтобы открыть страницу компании. В колонке «Наш Клиент» стоит «Уже Клиент» со ссылкой на клиента или ссылка «Добавить Как Клиента».",
        },
      ],
      howTo: [
        {
          title: "Как посмотреть учредителей и руководителей компании",
          steps: [
            "Найдите компанию по названию или IDNO.",
            "Нажмите на её название.",
            "На странице компании в блоке «Госреестр» смотрите «Руководители и роли», «Учредители и доли», виды деятельности и дату, на которую взят реестр («Реестр на дату»).",
          ],
          note: "Если компания в ликвидации, неплатёжеспособна, ликвидирована или выбыла из реестра, вверху страницы стоит предупреждение.",
        },
        {
          title: "Как добавить компанию как клиента",
          steps: [
            "Найдите компанию и нажмите «Добавить Как Клиента» в строке или на странице компании.",
            "Откроется форма нового клиента, уже заполненная из реестра: название, IDNO, юридический адрес и администратор.",
            "Проверьте и дополните данные и сохраните клиента.",
          ],
          note: "Если клиент с таким IDNO уже есть, вместо кнопки стоит «Уже Клиент» и ссылка «Открыть», чтобы не завести клиента дважды.",
        },
      ],
      statuses: [
        { label: "Действует", text: "Компания работает по данным реестра." },
        { label: "В Ликвидации", text: "Компания ликвидируется." },
        { label: "Неплатёжеспособна", text: "У компании процедура неплатёжеспособности." },
        { label: "Ликвидирована", text: "Компания закрыта; на странице видна дата ликвидации." },
        { label: "Нет В Реестре", text: "Компании больше нет в последнем файле реестра." },
      ],
      mistakes: [
        {
          problem: "«Компании не найдены».",
          fix: "Проверьте написание или ищите по IDNO (не менее 4 цифр). Данные берутся из копии реестра, её обновляет администратор в разделе «Госреестр».",
        },
        {
          problem: "«Слишком много поисков».",
          fix: "Вы сделали больше 30 поисков за минуту. Подождите минуту и повторите.",
        },
      ],
    },
    ro: {
      title: "Căutare Companii",
      captions: ["Căutare Companii: câmpul de căutare și rezultatele din registrul de stat."],
      purpose:
        "Aici găsiți orice companie din Moldova în copia registrului de stat, după denumire sau IDNO. Vedeți starea ei, conducătorii, fondatorii cu cotele lor și genurile de activitate, și dacă este deja clientul nostru. De aici compania poate fi adăugată direct ca client.",
      access: [
        "Fereastra o văd toți angajații, în afară de rolurile Tehnician și Montaj.",
        "Butonul „Adaugă Ca Client” îl văd cei care pot crea clienți: Contabilitate, Șef Deservire, Vânzări, Administrator și Administrator Global.",
        "Puteți face până la 30 de căutări pe minut (împreună cu căutarea din formularul de client nou). Peste această limită fereastra vă roagă să așteptați un minut.",
      ],
      screen: [
        {
          label: "Denumirea companiei sau IDNO",
          text: "Introduceți cel puțin 2 litere din denumire sau cel puțin 4 cifre din IDNO și apăsați Enter.",
        },
        {
          label: "Rezultate",
          text: "Coloanele Denumire, IDNO, Stare și Clientul Nostru. Apăsați pe denumire pentru a deschide pagina companiei. În coloana „Clientul Nostru” scrie „Deja Client” cu link spre client sau apare linkul „Adaugă Ca Client”.",
        },
      ],
      howTo: [
        {
          title: "Cum vedeți fondatorii și conducătorii unei companii",
          steps: [
            "Găsiți compania după denumire sau IDNO.",
            "Apăsați pe denumirea ei.",
            "Pe pagina companiei, în blocul „Registrul De Stat”, vedeți „Conducători și roluri”, „Fondatori și cote”, genurile de activitate și data registrului („Registrul la data”).",
          ],
          note: "Dacă firma e în lichidare, în insolvabilitate, lichidată sau nu mai figurează în registru, sus pe pagină apare un avertisment.",
        },
        {
          title: "Cum adăugați compania ca client",
          steps: [
            "Găsiți compania și apăsați „Adaugă Ca Client” în rând sau pe pagina companiei.",
            "Se deschide formularul de client nou, completat deja din registru: denumirea, IDNO, adresa juridică și administratorul.",
            "Verificați și completați datele, apoi salvați clientul.",
          ],
          note: "Dacă există deja un client cu acest IDNO, în locul butonului apare „Deja Client” și linkul „Deschideți”, ca să nu creați clientul de două ori.",
        },
      ],
      statuses: [
        { label: "Activă", text: "Compania funcționează conform registrului." },
        { label: "În Lichidare", text: "Compania este în proces de lichidare." },
        { label: "Insolvabilă", text: "Compania este în procedură de insolvabilitate." },
        { label: "Lichidată", text: "Compania este închisă; pagina arată data lichidării." },
        {
          label: "Lipsă Din Registru",
          text: "Compania nu mai apare în ultimul fișier al registrului.",
        },
      ],
      mistakes: [
        {
          problem: "„Nu s-a găsit nicio companie”.",
          fix: "Verificați scrierea sau căutați după IDNO (cel puțin 4 cifre). Datele vin din copia registrului, pe care o actualizează administratorul în „Registrul De Stat”.",
        },
        {
          problem: "„Prea multe căutări”.",
          fix: "Ați făcut peste 30 de căutări într-un minut. Așteptați un minut și încercați din nou.",
        },
      ],
    },
    en: {
      title: "Company Search",
      captions: ["Company Search: the search field and the results from the state register."],
      purpose:
        "Find any Moldovan company in the copy of the state register by name or IDNO. You see its status, leaders, founders with their shares and activities, and whether it is already our client. From here you can also add it as a client at once.",
      access: [
        "Every staff member sees it except the Technician and Installation roles.",
        "“Add as Client” shows for those who may create clients: Accounting, Head Of Servicing, Sales, Administrator and Global Admin.",
        "You can run up to 30 searches a minute (shared with the search in the New Client form). Past that, the window asks you to wait a minute.",
      ],
      screen: [
        {
          label: "Company name or IDNO",
          text: "Type at least 2 letters of a name or at least 4 digits of an IDNO and press Enter.",
        },
        {
          label: "Results",
          text: "The Name, IDNO, Status and Our Client columns. Click a name to open the company's page. The Our Client column shows “Already a Client” with a link to the client, or an “Add as Client” link.",
        },
      ],
      howTo: [
        {
          title: "How to see a company's founders and leaders",
          steps: [
            "Find the company by name or IDNO.",
            "Click its name.",
            "On the company's page, in the State Register block, read “Leaders and roles”, “Founders and shares”, the activities and the register's date (“Register as of”).",
          ],
          note: "If the company is in liquidation, insolvent, liquidated or no longer in the register, a warning shows at the top of the page.",
        },
        {
          title: "How to add a company as a client",
          steps: [
            "Find the company and click “Add as Client” in its row or on its page.",
            "The New Client form opens, filled in from the register: name, IDNO, legal address and administrator.",
            "Check and complete the details, then save the client.",
          ],
          note: "If a client with this IDNO already exists, you see “Already a Client” and an “Open” link instead, so the client is never created twice.",
        },
      ],
      statuses: [
        { label: "Active", text: "The company operates, per the register." },
        { label: "In Liquidation", text: "The company is being wound up." },
        { label: "Insolvent", text: "The company is in insolvency proceedings." },
        {
          label: "Liquidated",
          text: "The company is closed; its page shows the liquidation date.",
        },
        { label: "Not In Register", text: "The company is no longer in the latest register file." },
      ],
      mistakes: [
        {
          problem: "“No companies found”.",
          fix: "Check the spelling, or search by IDNO (at least 4 digits). The data comes from the register copy, which an administrator updates under State Register.",
        },
        {
          problem: "“Too many searches”.",
          fix: "You ran more than 30 searches in a minute. Wait a minute and try again.",
        },
      ],
    },
  },
};
