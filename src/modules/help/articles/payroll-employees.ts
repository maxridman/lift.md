import type { HelpArticle } from "../engine/article";

/**
 * Finance > Payroll Employees (ADR-061). No screenshots: payroll is an
 * explicit-only grant the help screenshot run's Global Admin lacks.
 */
export const payrollEmployees: HelpArticle = {
  id: "payroll-employees",
  section: "finance",
  routes: ["/payroll/employees"],
  permissions: ["payroll.read"],
  related: ["payroll", "payroll-settings"],
  guides: [
    {
      id: "add-employee",
      howTo: 0,
      permissions: ["payroll.write"],
      steps: [
        { textStep: 0, page: "/payroll/employees", target: "employees.new" },
        { textStep: 1, page: "/payroll/employees", target: "payroll-employee-new.name" },
        { textStep: 1, page: "/payroll/employees", target: "payroll-employee-new.employedFrom" },
        { textStep: 2, page: "/payroll/employees", target: "payroll-employee-new.submit" },
        { textStep: 2, page: "/payroll/employees", target: "employees.salary" },
        { textStep: 2, page: "/payroll/employees", target: "payroll-salary.amountBani" },
        { textStep: 2, page: "/payroll/employees", target: "payroll-salary.from" },
        { textStep: 2, page: "/payroll/employees", target: "payroll-salary.submit" },
      ],
    },
    {
      id: "give-raise",
      howTo: 1,
      permissions: ["payroll.write"],
      steps: [
        { textStep: 0, page: "/payroll/employees", target: "employees.salary" },
        { textStep: 1, page: "/payroll/employees", target: "payroll-salary.amountBani" },
        { textStep: 1, page: "/payroll/employees", target: "payroll-salary.from" },
        { textStep: 1, page: "/payroll/employees", target: "payroll-salary.submit" },
      ],
    },
    {
      id: "employee-left",
      howTo: 2,
      permissions: ["payroll.write"],
      steps: [
        { textStep: 0, page: "/payroll/employees", target: "employees.edit" },
        { textStep: 0, page: "/payroll/employees", target: "payroll-employee-edit.employedTo" },
        { textStep: 0, page: "/payroll/employees", target: "payroll-employee-edit.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Сотрудники Зарплаты",
      purpose:
        "Здесь список людей, которым платят зарплату: должность, IBAN, оклад и период работы. Отсюда месяц зарплаты берёт оклады, а связанная учётная запись помогает предлагать бонусы за монтажи.",
      access: [
        "Окно видят только люди, которым право на зарплату выдано лично. Его нет ни в одной роли по умолчанию, даже у Главного Администратора. Выдаёт его Главный Администратор на странице человека в «Пользователях», и никто не может выдать его сам себе.",
        "Добавлять, менять, архивировать сотрудников и задавать оклад могут те, у кого есть право менять зарплату.",
        "Связать сотрудника с учётной записью CRM можно, только если у вас есть и право «Работа со своими задачами»; в списке — сотрудники, которые работают с задачами проектов.",
      ],
      screen: [
        {
          label: "Добавить Сотрудника",
          text: "Форма нового сотрудника: имя, должность, IBAN, учётная запись, работает с и работает по.",
        },
        {
          label: "Показать Архив / Скрыть Архив",
          text: "Показывает или прячет сотрудников в архиве.",
        },
        {
          label: "Список сотрудников",
          text: "Имя, должность, IBAN, текущий оклад с датой начала, период работы, учётная запись и статус. «Нет IBAN» и «Нет оклада» подсвечены: без них месяц не утвердить или оклад не посчитается.",
        },
        {
          label: "Изменить",
          text: "Исправить имя, должность, IBAN, учётную запись или даты работы. Дата «Работает по» — последний рабочий день.",
        },
        {
          label: "Задать Оклад",
          text: "Новый месячный оклад с даты. Текущий оклад заканчивается накануне. Новый оклад не может начинаться в последнем утверждённом или оплаченном месяце или раньше, а также раньше последнего оклада.",
        },
        {
          label: "В Архив",
          text: "Сотрудник исчезает из списка и новых месяцев. Прошлые месяцы его сохраняют.",
        },
      ],
      howTo: [
        {
          title: "Как добавить нового сотрудника",
          steps: [
            "Нажмите «Добавить Сотрудника».",
            "Введите имя, должность, молдавский IBAN и дату «Работает с». Если сотрудник делает монтажи, выберите его учётную запись.",
            "Сохраните, затем нажмите «Задать Оклад» в его строке и укажите месячный оклад и дату начала.",
          ],
        },
        {
          title: "Как поднять оклад",
          steps: [
            "Нажмите «Задать Оклад» в строке сотрудника.",
            "Введите новый месячный оклад и дату, с которой он действует, и сохраните.",
            "Если месяц с этой датой уже рассчитан, пересчитайте его.",
          ],
          note: "Если оклад меняется в середине месяца, месяц оплачивается по дням: часть по старому, часть по новому окладу.",
        },
        {
          title: "Как оформить уход сотрудника",
          steps: [
            "Нажмите «Изменить» и укажите последний рабочий день в «Работает по». Статус станет «Уволен» после этой даты.",
            "Когда последний месяц оплачен, при желании отправьте сотрудника «В Архив».",
          ],
        },
      ],
      statuses: [
        { label: "Работает", text: "Сотрудник работает и попадает в новые месяцы." },
        { label: "Уволен", text: "Последний рабочий день прошёл." },
        { label: "В архиве", text: "Сотрудник убран из списка и новых месяцев." },
      ],
      mistakes: [
        {
          problem: "Месяц не утверждается: «У кого-то из получающих в этом месяце нет IBAN».",
          fix: "Нажмите «Изменить» у сотрудника и введите IBAN, затем вернитесь в месяц.",
        },
        {
          problem: "Оклад с нужной даты не сохраняется.",
          fix: "Месяц с этой датой (или более поздний) уже утверждён или оплачен, либо у сотрудника уже есть оклад с этой или более поздней даты. Выберите дату после них или сначала переоткройте месяц.",
        },
      ],
    },
    ro: {
      title: "Angajați Salarizare",
      purpose:
        "Aici este lista persoanelor plătite: funcția, IBAN-ul, salariul și perioada de angajare. De aici luna de salarizare ia salariile de bază, iar contul legat ajută la propunerea bonusurilor pentru montări.",
      access: [
        "Fereastra o văd doar persoanele cărora li s-a acordat personal dreptul la salarizare. Nu e în niciun rol implicit, nici la Administratorul Global. Îl acordă Administratorul Global pe pagina persoanei din Utilizatori, și nimeni nu și-l poate acorda singur.",
        "Adaugă, modifică, arhivează angajați și stabilesc salariul cei care au dreptul de a modifica salariile.",
        "Un angajat se poate lega de un cont CRM doar dacă aveți și dreptul „Lucrul cu sarcinile proprii”; lista arată angajații care lucrează cu sarcinile proiectelor.",
      ],
      screen: [
        {
          label: "Adaugă Angajat",
          text: "Formularul unui angajat nou: nume, funcție, IBAN, cont, angajat de la și angajat până la.",
        },
        {
          label: "Arată Arhivații / Ascunde Arhivații",
          text: "Arată sau ascunde angajații arhivați.",
        },
        {
          label: "Lista angajaților",
          text: "Numele, funcția, IBAN-ul, salariul curent cu data de început, perioada de angajare, contul și starea. „Fără IBAN” și „Fără salariu” sunt evidențiate: fără ele luna nu se aprobă sau salariul nu se calculează.",
        },
        {
          label: "Editează",
          text: "Corectați numele, funcția, IBAN-ul, contul sau datele de angajare. „Angajat până la” este ultima zi de lucru.",
        },
        {
          label: "Stabilește Salariul",
          text: "Un salariu lunar nou de la o dată. Cel curent se încheie cu o zi înainte. Nu poate începe în ultima lună aprobată sau plătită ori înaintea ei și nici înaintea ultimului salariu.",
        },
        {
          label: "Arhivează",
          text: "Angajatul dispare din listă și din lunile noi. Lunile trecute îl păstrează.",
        },
      ],
      howTo: [
        {
          title: "Cum adăugați un angajat nou",
          steps: [
            "Apăsați „Adaugă Angajat”.",
            "Introduceți numele, funcția, IBAN-ul moldovenesc și data „Angajat de la”. Dacă face montări, alegeți contul lui.",
            "Salvați, apoi apăsați „Stabilește Salariul” în rândul lui și indicați salariul lunar și data de început.",
          ],
        },
        {
          title: "Cum măriți salariul",
          steps: [
            "Apăsați „Stabilește Salariul” în rândul angajatului.",
            "Introduceți noul brut lunar și data de la care se aplică, apoi salvați.",
            "Dacă luna cu această dată e deja calculată, recalculați-o.",
          ],
          note: "Dacă salariul se schimbă la mijlocul lunii, luna se plătește pe zile: o parte după salariul vechi, o parte după cel nou.",
        },
        {
          title: "Cum înregistrați plecarea unui angajat",
          steps: [
            "Apăsați „Editează” și indicați ultima zi de lucru la „Angajat până la”. După această dată starea devine Plecat.",
            "După ce ultima lună e plătită, dacă vreți, arhivați angajatul.",
          ],
        },
      ],
      statuses: [
        { label: "Activ", text: "Angajatul lucrează și intră în lunile noi." },
        { label: "Plecat", text: "Ultima zi de lucru a trecut." },
        { label: "Arhivat", text: "Angajatul e scos din listă și din lunile noi." },
      ],
      mistakes: [
        {
          problem: "Luna nu se aprobă: „Cineva plătit luna aceasta nu are IBAN”.",
          fix: "Apăsați „Editează” la angajat și introduceți IBAN-ul, apoi reveniți la lună.",
        },
        {
          problem: "Salariul de la data dorită nu se salvează.",
          fix: "Luna cu această dată (sau una mai târzie) e deja aprobată sau plătită, ori angajatul are deja un salariu de la această dată sau mai târziu. Alegeți o dată după ele sau redeschideți întâi luna.",
        },
      ],
    },
    en: {
      title: "Payroll Employees",
      purpose:
        "This is the list of people on the payroll: position, IBAN, salary and employment dates. The payroll month takes base salaries from here, and a linked login helps suggest installation bonuses.",
      access: [
        "Only people given the payroll right personally see this window. It is in no role by default, not even the Global Admin's. The Global Admin grants it on the person's page in Users, and nobody can grant it to themselves.",
        "People with the right to change payroll may add, edit and archive employees and set salaries.",
        "An employee can be linked to a CRM login only if you also hold “Work on own tasks”; the list offers the staff who work on project tasks.",
      ],
      screen: [
        {
          label: "Add Employee",
          text: "The form for a new employee: name, position, IBAN, login, employed from and employed until.",
        },
        {
          label: "Show Archived / Hide Archived",
          text: "Shows or hides archived employees.",
        },
        {
          label: "Employee list",
          text: "Name, position, IBAN, current salary with its start date, employment dates, login and status. “No IBAN” and “No salary” are highlighted: without them the month can't be approved or no salary is calculated.",
        },
        {
          label: "Edit",
          text: "Correct the name, position, IBAN, login or employment dates. “Employed until” is the last working day.",
        },
        {
          label: "Set Salary",
          text: "A new monthly gross from a date. The current one ends the day before. It can't start in or before the last approved or paid month, nor before the latest salary.",
        },
        {
          label: "Archive",
          text: "The employee leaves the list and new months. Past months keep them.",
        },
      ],
      howTo: [
        {
          title: "How to add a new employee",
          steps: [
            "Press “Add Employee”.",
            "Enter the name, position, Moldovan IBAN and “Employed from” date. If they do installations, pick their login.",
            "Save, then press “Set Salary” in their row and enter the monthly gross and start date.",
          ],
        },
        {
          title: "How to give a raise",
          steps: [
            "Press “Set Salary” in the employee's row.",
            "Enter the new monthly gross and the date it starts, and save.",
            "If the month with that date is already calculated, recalculate it.",
          ],
          note: "When the salary changes mid-month, the month is paid by days: part at the old salary, part at the new one.",
        },
        {
          title: "How to record that someone left",
          steps: [
            "Press “Edit” and enter the last working day in “Employed until”. After that date the status becomes Left.",
            "Once their last month is paid, you may archive them.",
          ],
        },
      ],
      statuses: [
        { label: "Active", text: "The employee works here and goes into new months." },
        { label: "Left", text: "Their last working day has passed." },
        { label: "Archived", text: "Removed from the list and from new months." },
      ],
      mistakes: [
        {
          problem: "The month won't approve: “Someone paid this month has no IBAN”.",
          fix: "Press “Edit” on the employee, enter the IBAN, then go back to the month.",
        },
        {
          problem: "A salary from the date I want won't save.",
          fix: "The month with that date (or a later one) is already approved or paid, or the employee already has a salary from that date or later. Pick a date after them, or reopen the month first.",
        },
      ],
    },
  },
};
