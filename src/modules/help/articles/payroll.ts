import type { HelpArticle } from "../engine/article";

/**
 * Finance > Payroll Months and one month (ADR-061). No screenshots: payroll
 * is an explicit-only grant the help screenshot run's Global Admin lacks.
 */
export const payroll: HelpArticle = {
  id: "payroll",
  section: "finance",
  routes: ["/payroll", "/payroll/[month]"],
  permissions: ["payroll.read"],
  related: ["payroll-employees", "payroll-settings", "projects"],
  guides: [
    {
      id: "calculate-payroll",
      howTo: 0,
      permissions: ["payroll.write"],
      steps: [
        { textStep: 0, page: "/payroll", target: "payroll.open" },
        { textStep: 2, page: "/payroll/[month]", target: "payroll.calculate" },
        { textStep: 3, page: "/payroll/[month]", target: "payroll.line-add" },
        { textStep: 3, page: "/payroll/[month]", target: "payroll-line.employeeId" },
        { textStep: 3, page: "/payroll/[month]", target: "payroll-line.kind" },
        { textStep: 3, page: "/payroll/[month]", target: "payroll-line.amountBani" },
        { textStep: 3, page: "/payroll/[month]", target: "payroll-line.submit" },
      ],
    },
    {
      id: "approve-payroll",
      howTo: 1,
      permissions: ["payroll.approve"],
      steps: [
        { textStep: 0, page: "/payroll", target: "payroll.open" },
        { textStep: 1, page: "/payroll/[month]", target: "payroll.approve" },
        { textStep: 1, page: "/payroll/[month]", target: "payroll.approve-yes" },
      ],
    },
    {
      id: "reopen-payroll",
      howTo: 2,
      permissions: ["payroll.approve"],
      steps: [
        { textStep: 0, page: "/payroll", target: "payroll.open" },
        { textStep: 0, page: "/payroll/[month]", target: "payroll.reopen" },
        { textStep: 0, page: "/payroll/[month]", target: "payroll.reopen-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Месяцы Зарплаты",
      purpose:
        "Здесь рассчитывается зарплата за каждый месяц: оклады, бонусы за монтажи и строки, внесённые вручную (отпускные, доплаты, вычеты, удержания). Месяц рассчитывают, утверждают, выгружают в XLSX для 1С и банка и отмечают оплаченным.",
      access: [
        "Зарплату видят только люди, которым это право выдано лично. Его нет ни в одной роли по умолчанию, даже у Главного Администратора. Выдаёт его Главный Администратор на странице человека в «Пользователях», и никто не может выдать его сам себе.",
        "Рассчитывать месяц, добавлять и отменять строки и начислять монтажи могут те, у кого есть право менять зарплату.",
        "Утверждать, переоткрывать и отмечать оплату могут те, у кого есть право утверждать зарплату.",
        "Список монтажей для начисления видят только те, у кого есть ещё и доступ к разделу «Проекты».",
      ],
      screen: [
        {
          label: "Открыть Месяц",
          text: "Выберите год и месяц и нажмите «Открыть Месяц». Открытие ничего не меняет: месяц появляется в списке после первого расчёта или первой строки.",
        },
        {
          label: "Список месяцев",
          text: "Месяц, статус, когда рассчитан, утверждён и оплачен, и сколько раз переоткрыт. Нажмите строку, чтобы открыть месяц.",
        },
        {
          label: "Рассчитать / Пересчитать",
          text: "Создаёт расчётные строки: оклад за дни работы в месяце и бонус за начисленные монтажи. Строки, внесённые вручную, не трогаются.",
        },
        {
          label: "Добавить Строку",
          text: "Строка вручную для сотрудника: Отпускные, Доплата, Вычет или Удержание (подоходный налог, медицинское или социальное страхование, прочее). Сумма вносится уже рассчитанной.",
        },
        {
          label: "Утвердить",
          text: "Фиксирует месяц с суммами, именами и IBAN. Не нажимается, пока на странице есть предупреждения, которые мешают утверждению.",
        },
        {
          label: "Переоткрыть / Отметить Оплату",
          text: "У утверждённого месяца. «Переоткрыть» возвращает его в черновик, с обязательной причиной. «Отметить Оплату» — после того, как банк выплатил зарплату.",
        },
        {
          label: "Скачать XLSX",
          text: "У утверждённого или оплаченного месяца: файл с листами «Зарплата» для 1С и «Банк» для выплаты.",
        },
        {
          label: "Предупреждения",
          text: "«Ещё не рассчитан», «Данные изменились после последнего расчёта», «У кого-то сумма к выплате меньше нуля», «У кого-то из получающих в этом месяце нет IBAN». Пока они есть, месяц нельзя утвердить.",
        },
        {
          label: "Итоги",
          text: "Сколько сотрудников в месяце и суммы Начислено, Удержания и К выплате, в леях.",
        },
        {
          label: "Сотрудники Месяца",
          text: "По каждому сотруднику: Оклад, Бонус, Отпускные, Доплаты, Вычеты, Начислено, Удержания, К выплате и предупреждения (Нет оклада, Нет ставки бонуса, Нет IBAN).",
        },
        {
          label: "Строки",
          text: "Все строки месяца: вид, сумма, дни или количество, примечание и тип (Расчётная, Вручную, Отменена). Строку вручную можно отменить кнопкой «Отменить Строку» с причиной.",
        },
        {
          label: "Начисления за Монтажи",
          text: "Монтажи, завершённые в этом месяце, с предложенными сотрудниками из задач монтажа. «Начислить» даёт сотруднику бонус, «Начислить Другому» — другому сотруднику, «Убрать» снимает начисление.",
        },
      ],
      howTo: [
        {
          title: "Как рассчитать зарплату за месяц",
          steps: [
            "В «Месяцы Зарплаты» выберите месяц и нажмите «Открыть Месяц».",
            "В «Начисления за Монтажи» начислите бонус тем, кто делал завершённые монтажи.",
            "Нажмите «Рассчитать». Появятся оклады и бонусы.",
            "Добавьте вручную отпускные, доплаты, вычеты и удержания через «Добавить Строку».",
          ],
          note: "Оклад считается по дням: месячный оклад × дни работы ÷ дней в месяце. Налоги CRM не считает: удержания вносятся вручную.",
        },
        {
          title: "Как утвердить, выгрузить и отметить оплату",
          steps: [
            "Проверьте, что на странице нет предупреждений. Если есть «Данные изменились…», нажмите «Пересчитать».",
            "Нажмите «Утвердить» и подтвердите.",
            "Нажмите «Скачать XLSX» и передайте файл в 1С и банк.",
            "Когда банк выплатил зарплату, нажмите «Отметить Оплату».",
          ],
        },
        {
          title: "Как исправить утверждённый месяц",
          steps: [
            "Откройте месяц и нажмите «Переоткрыть», напишите причину.",
            "Исправьте строки или пересчитайте месяц и снова утвердите.",
          ],
          note: "Оплаченный месяц переоткрыть нельзя.",
        },
      ],
      statuses: [
        { label: "Не начат", text: "Месяц ещё не рассчитывали и строк в нём нет." },
        { label: "Черновик", text: "Месяц можно рассчитывать и менять." },
        {
          label: "Утверждён",
          text: "Суммы, имена и IBAN зафиксированы. Можно выгрузить, переоткрыть или отметить оплату.",
        },
        { label: "Оплачен", text: "Зарплата выплачена, месяц больше не меняется." },
      ],
      mistakes: [
        {
          problem: "Кнопка «Утвердить» не нажимается.",
          fix: "Исправьте то, о чём говорят предупреждения: пересчитайте месяц, добавьте недостающий IBAN на странице «Сотрудники» или исправьте строки, из-за которых выплата меньше нуля.",
        },
        {
          problem: "Сотрудник не получил бонус за монтаж.",
          fix: "Начислите монтаж в «Начисления за Монтажи» и нажмите «Пересчитать». Проверьте и ставку на странице «Бонус за Монтаж».",
        },
      ],
    },
    ro: {
      title: "Luni de Salarizare",
      purpose:
        "Aici se calculează salariile fiecărei luni: salariile de bază, bonusurile pentru montări și rândurile introduse manual (concediu, adaosuri, deduceri, rețineri). Luna se calculează, se aprobă, se exportă în XLSX pentru 1C și bancă și se marchează plătită.",
      access: [
        "Salariile le văd doar persoanele cărora li s-a acordat personal acest drept. Nu e în niciun rol implicit, nici la Administratorul Global. Îl acordă Administratorul Global pe pagina persoanei din Utilizatori, și nimeni nu și-l poate acorda singur.",
        "Calculează luna, adaugă și anulează rânduri și creditează montări cei care au dreptul de a modifica salariile.",
        "Aprobă, redeschid și marchează plata cei care au dreptul de a aproba salariile.",
        "Lista montărilor de creditat o văd doar cei care au și acces la secțiunea Proiecte.",
      ],
      screen: [
        {
          label: "Deschideți o Lună",
          text: "Alegeți anul și luna și apăsați „Deschide Luna”. Deschiderea nu schimbă nimic: luna apare în listă după primul calcul sau primul rând.",
        },
        {
          label: "Lista lunilor",
          text: "Luna, starea, când a fost calculată, aprobată și plătită și de câte ori a fost redeschisă. Apăsați rândul ca să deschideți luna.",
        },
        {
          label: "Calculează / Recalculează",
          text: "Creează rândurile calculate: salariul de bază pentru zilele lucrate în lună și bonusul pentru montările creditate. Rândurile manuale nu se ating.",
        },
        {
          label: "Adaugă Rând",
          text: "Un rând manual pentru un angajat: Indemnizație de concediu, Adaos, Deducere sau Reținere (impozit pe venit, asigurare medicală sau socială, altele). Suma se introduce deja calculată.",
        },
        {
          label: "Aprobă",
          text: "Blochează luna cu sumele, numele și IBAN-urile. Nu se poate apăsa cât timp pe pagină sunt alerte care o împiedică.",
        },
        {
          label: "Redeschide / Marchează Plătită",
          text: "La o lună aprobată. „Redeschide” o readuce la ciornă, cu motiv obligatoriu. „Marchează Plătită” după ce banca a plătit salariile.",
        },
        {
          label: "Descarcă XLSX",
          text: "La o lună aprobată sau plătită: fișierul cu foile „Salarii” pentru 1C și „Banca” pentru plată.",
        },
        {
          label: "Alerte",
          text: "„Încă necalculată”, „Datele s-au schimbat de la ultimul calcul”, „Cuiva i-a ieșit un net sub zero”, „Cineva plătit luna aceasta nu are IBAN”. Cât timp sunt, luna nu se poate aproba.",
        },
        {
          label: "Totaluri",
          text: "Câți angajați sunt în lună și sumele Brut, Rețineri și Net, în lei.",
        },
        {
          label: "Angajații Lunii",
          text: "Pentru fiecare angajat: Bază, Bonus, Concediu, Adaosuri, Deduceri, Brut, Rețineri, Net și atenționări (Fără salariu, Fără bonus stabilit, Fără IBAN).",
        },
        {
          label: "Rânduri",
          text: "Toate rândurile lunii: tipul, suma, zile sau număr, nota și felul (Calculat, Manual, Anulat). Un rând manual se anulează cu „Anulează Rândul” și un motiv.",
        },
        {
          label: "Creditări pentru Montări",
          text: "Montările finalizate luna aceasta, cu angajații propuși din sarcinile de montare. „Creditează” îi dă angajatului bonusul, „Creditează Pe Altcineva” altui angajat, „Elimină” scoate creditarea.",
        },
      ],
      howTo: [
        {
          title: "Cum calculați salariile unei luni",
          steps: [
            "În „Luni de Salarizare” alegeți luna și apăsați „Deschide Luna”.",
            "În „Creditări pentru Montări” creditați bonusul celor care au făcut montările finalizate.",
            "Apăsați „Calculează”. Apar salariile de bază și bonusurile.",
            "Adăugați manual concediul, adaosurile, deducerile și reținerile cu „Adaugă Rând”.",
          ],
          note: "Salariul de bază se calculează pe zile: salariul lunar × zilele lucrate ÷ zilele lunii. CRM-ul nu calculează impozitele: reținerile se introduc manual.",
        },
        {
          title: "Cum aprobați, exportați și marcați plata",
          steps: [
            "Verificați că pe pagină nu sunt alerte. Dacă scrie „Datele s-au schimbat…”, apăsați „Recalculează”.",
            "Apăsați „Aprobă” și confirmați.",
            "Apăsați „Descarcă XLSX” și transmiteți fișierul în 1C și la bancă.",
            "După ce banca a plătit salariile, apăsați „Marchează Plătită”.",
          ],
        },
        {
          title: "Cum corectați o lună aprobată",
          steps: [
            "Deschideți luna, apăsați „Redeschide” și scrieți motivul.",
            "Corectați rândurile sau recalculați luna și aprobați-o din nou.",
          ],
          note: "O lună plătită nu mai poate fi redeschisă.",
        },
      ],
      statuses: [
        { label: "Neîncepută", text: "Luna nu a fost calculată și nu are rânduri." },
        { label: "Ciornă", text: "Luna se poate calcula și modifica." },
        {
          label: "Aprobată",
          text: "Sumele, numele și IBAN-urile sunt blocate. Se poate exporta, redeschide sau marca plătită.",
        },
        { label: "Plătită", text: "Salariile sunt plătite, luna nu se mai schimbă." },
      ],
      mistakes: [
        {
          problem: "Butonul Aprobă nu merge.",
          fix: "Rezolvați ce spun alertele: recalculați luna, adăugați IBAN-ul lipsă pe pagina Angajați sau corectați rândurile din cauza cărora netul e sub zero.",
        },
        {
          problem: "Un angajat nu a primit bonusul pentru montare.",
          fix: "Creditați montarea în „Creditări pentru Montări” și apăsați „Recalculează”. Verificați și suma pe pagina „Bonus pe Montare”.",
        },
      ],
    },
    en: {
      title: "Payroll Months",
      purpose:
        "This is where each month's payroll is worked out: base salaries, installation bonuses and lines entered by hand (leave pay, additions, deductions, withholdings). A month is calculated, approved, exported to XLSX for 1C and the bank, and marked paid.",
      access: [
        "Only people given this right personally see payroll. It is in no role by default, not even the Global Admin's. The Global Admin grants it on the person's page in Users, and nobody can grant it to themselves.",
        "People with the right to change payroll may calculate a month, add and cancel lines and credit installations.",
        "People with the right to approve payroll may approve, reopen and mark a month paid.",
        "Only those who also have the Projects section see the installations to credit.",
      ],
      screen: [
        {
          label: "Open a Month",
          text: "Pick the year and month and press “Open Month”. Opening changes nothing: the month joins the list once it is first calculated or given a line.",
        },
        {
          label: "Month list",
          text: "Month, status, when it was calculated, approved and paid, and how often it was reopened. Press a row to open the month.",
        },
        {
          label: "Calculate / Recalculate",
          text: "Makes the calculated lines: base salary for the days employed in the month, and the bonus for credited installations. Lines entered by hand are left alone.",
        },
        {
          label: "Add Line",
          text: "A line by hand for one employee: Leave pay, Addition, Deduction or Withholding (income tax, health or social insurance, other). Enter the amount as already calculated.",
        },
        {
          label: "Approve",
          text: "Freezes the month with its amounts, names and IBANs. It can't be pressed while the page shows alerts that block it.",
        },
        {
          label: "Reopen / Mark Paid",
          text: "On an approved month. Reopen sends it back to draft, with a required reason. Mark Paid once the bank has paid the salaries.",
        },
        {
          label: "Download XLSX",
          text: "On an approved or paid month: a file with a Salaries sheet for 1C and a Bank sheet for the payment.",
        },
        {
          label: "Alerts",
          text: "“Not calculated yet”, “Inputs changed since the last calculation”, “Someone's net pay is below zero”, “Someone paid this month has no IBAN”. While they show, the month can't be approved.",
        },
        {
          label: "Totals",
          text: "How many employees the month has and the Gross, Withholdings and Net sums, in lei.",
        },
        {
          label: "Employees This Month",
          text: "For each employee: Base, Bonus, Leave, Additions, Deductions, Gross, Withholdings, Net and warnings (No salary, No bonus rate, No IBAN).",
        },
        {
          label: "Lines",
          text: "Every line of the month: kind, amount, days or count, note and type (Calculated, By hand, Cancelled). A line by hand is cancelled with “Cancel Line” and a reason.",
        },
        {
          label: "Installation Credits",
          text: "Installations completed this month, with suggested employees from the installation tasks. “Credit” gives that employee the bonus, “Credit Someone Else” another employee, “Remove” takes a credit back.",
        },
      ],
      howTo: [
        {
          title: "How to calculate a month's payroll",
          steps: [
            "In Payroll Months pick the month and press “Open Month”.",
            "Under Installation Credits, credit the bonus to whoever did the completed installations.",
            "Press “Calculate”. Base salaries and bonuses appear.",
            "Add leave pay, additions, deductions and withholdings with “Add Line”.",
          ],
          note: "Base salary is by days: monthly salary × days employed ÷ days in the month. The CRM doesn't work out taxes: withholdings are entered by hand.",
        },
        {
          title: "How to approve, export and mark paid",
          steps: [
            "Check that the page shows no alerts. If it says “Inputs changed…”, press “Recalculate”.",
            "Press “Approve” and confirm.",
            "Press “Download XLSX” and pass the file to 1C and the bank.",
            "Once the bank has paid the salaries, press “Mark Paid”.",
          ],
        },
        {
          title: "How to correct an approved month",
          steps: [
            "Open the month, press “Reopen” and write the reason.",
            "Fix the lines or recalculate the month, then approve it again.",
          ],
          note: "A paid month can't be reopened.",
        },
      ],
      statuses: [
        { label: "Not started", text: "The month has not been calculated and has no lines." },
        { label: "Draft", text: "The month can be calculated and changed." },
        {
          label: "Approved",
          text: "Amounts, names and IBANs are frozen. It can be exported, reopened or marked paid.",
        },
        { label: "Paid", text: "Salaries are paid; the month no longer changes." },
      ],
      mistakes: [
        {
          problem: "The Approve button can't be pressed.",
          fix: "Fix what the alerts say: recalculate the month, add the missing IBAN on the Employees page, or correct the lines that push someone's net below zero.",
        },
        {
          problem: "An employee didn't get the installation bonus.",
          fix: "Credit the installation under Installation Credits and press “Recalculate”. Also check the amount on the Bonus Rate page.",
        },
      ],
    },
  },
};
