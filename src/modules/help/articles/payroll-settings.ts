import type { HelpArticle } from "../engine/article";

/**
 * Finance > Payroll settings: the installation bonus rate (ADR-061). No
 * screenshots: payroll is an explicit-only grant the help screenshot run's
 * Global Admin lacks.
 */
export const payrollSettings: HelpArticle = {
  id: "payroll-settings",
  section: "finance",
  routes: ["/payroll/settings"],
  permissions: ["payroll.read"],
  related: ["payroll", "payroll-employees"],
  guides: [
    {
      id: "installation-bonus",
      howTo: 0,
      permissions: ["payroll.write"],
      steps: [
        { textStep: 0, page: "/payroll/settings", target: "payroll.bonus" },
        { textStep: 1, page: "/payroll/settings", target: "payroll-bonus-rate.amountBani" },
        { textStep: 1, page: "/payroll/settings", target: "payroll-bonus-rate.from" },
        { textStep: 2, page: "/payroll/settings", target: "payroll-bonus-rate.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Бонус за Монтаж",
      purpose:
        "Здесь задаётся бонус, который сотрудник получает за каждый начисленный ему монтаж, и видна история этой суммы. Месяц зарплаты берёт ставку, действующую в его последний день.",
      access: [
        "Окно видят только люди, которым право на зарплату выдано лично. Его нет ни в одной роли по умолчанию, даже у Главного Администратора. Выдаёт его Главный Администратор на странице человека в «Пользователях», и никто не может выдать его сам себе.",
        "Задавать новую ставку могут те, у кого есть право менять зарплату.",
      ],
      screen: [
        {
          label: "Задать Бонус",
          text: "Открывает форму новой ставки: сумма за монтаж в леях и дата начала.",
        },
        {
          label: "Бонус за монтаж",
          text: "История ставок: сумма за монтаж, с какой даты и по какую она действует, и статус.",
        },
        {
          label: "Статус",
          text: "«Текущая» действует сегодня, «Будущая» начнётся позже, «Прошлая» уже закончилась.",
        },
      ],
      howTo: [
        {
          title: "Как изменить бонус за монтаж",
          steps: [
            "Нажмите «Задать Бонус».",
            "Введите сумму за монтаж и дату, с которой она начинается.",
            "Сохраните. Текущая ставка закончится накануне.",
            "Если месяц, на который влияет ставка, уже рассчитан, пересчитайте его в «Месяцы Зарплаты».",
          ],
          note: "Сумма 0 отключает бонус. Новая ставка не может начинаться в последнем утверждённом или оплаченном месяце или раньше, а также раньше последней ставки.",
        },
      ],
      statuses: [
        { label: "Текущая", text: "Ставка действует сегодня." },
        { label: "Будущая", text: "Ставка начнётся с указанной даты." },
        { label: "Прошлая", text: "Ставка больше не действует, но остаётся в истории." },
      ],
      mistakes: [
        {
          problem: "В месяце предупреждение «Нет ставки бонуса».",
          fix: "Задайте ставку с датой не позже последнего дня этого месяца и пересчитайте месяц. Без ставки начисленные монтажи не дают бонуса.",
        },
      ],
    },
    ro: {
      title: "Bonus pe Montare",
      purpose:
        "Aici se stabilește bonusul pe care un angajat îl primește pentru fiecare montare creditată lui și se vede istoricul acestei sume. Luna de salarizare folosește suma în vigoare în ultima ei zi.",
      access: [
        "Fereastra o văd doar persoanele cărora li s-a acordat personal dreptul la salarizare. Nu e în niciun rol implicit, nici la Administratorul Global. Îl acordă Administratorul Global pe pagina persoanei din Utilizatori, și nimeni nu și-l poate acorda singur.",
        "Suma nouă o stabilesc cei care au dreptul de a modifica salariile.",
      ],
      screen: [
        {
          label: "Stabilește Bonusul",
          text: "Deschide formularul unei sume noi: suma pe montare în lei și data de început.",
        },
        {
          label: "Bonus pe montare",
          text: "Istoricul sumelor: suma pe montare, de la ce dată și până la ce dată se aplică, și starea.",
        },
        {
          label: "Stare",
          text: "Curentă se aplică azi, Viitoare începe mai târziu, Trecută s-a încheiat deja.",
        },
      ],
      howTo: [
        {
          title: "Cum schimbați bonusul pe montare",
          steps: [
            "Apăsați „Stabilește Bonusul”.",
            "Introduceți suma pe montare și data de la care începe.",
            "Salvați. Suma curentă se încheie cu o zi înainte.",
            "Dacă luna afectată e deja calculată, recalculați-o în „Luni de Salarizare”.",
          ],
          note: "Suma 0 oprește bonusul. Suma nouă nu poate începe în ultima lună aprobată sau plătită ori înaintea ei și nici înaintea ultimei sume.",
        },
      ],
      statuses: [
        { label: "Curentă", text: "Suma se aplică azi." },
        { label: "Viitoare", text: "Suma începe de la data indicată." },
        { label: "Trecută", text: "Suma nu se mai aplică, dar rămâne în istoric." },
      ],
      mistakes: [
        {
          problem: "Luna arată atenționarea „Fără bonus stabilit”.",
          fix: "Stabiliți o sumă cu data cel târziu în ultima zi a lunii și recalculați luna. Fără sumă, montările creditate nu aduc bonus.",
        },
      ],
    },
    en: {
      title: "Bonus Rate",
      purpose:
        "This is where you set the bonus an employee gets for each installation credited to them, and see how that amount changed over time. A payroll month uses the rate in force on its last day.",
      access: [
        "Only people given the payroll right personally see this window. It is in no role by default, not even the Global Admin's. The Global Admin grants it on the person's page in Users, and nobody can grant it to themselves.",
        "People with the right to change payroll may set a new rate.",
      ],
      screen: [
        {
          label: "Set Bonus Rate",
          text: "Opens the form for a new rate: the amount per installation in lei and the start date.",
        },
        {
          label: "Bonus per installation",
          text: "The rate history: amount per installation, from and until when it applies, and its status.",
        },
        {
          label: "Status",
          text: "Current applies today, Upcoming starts later, Past has already ended.",
        },
      ],
      howTo: [
        {
          title: "How to change the installation bonus",
          steps: [
            "Press “Set Bonus Rate”.",
            "Enter the amount per installation and the date it starts.",
            "Save. The current rate ends the day before.",
            "If a month the rate affects is already calculated, recalculate it in Payroll Months.",
          ],
          note: "An amount of 0 stops the bonus. A new rate can't start in or before the last approved or paid month, nor before the latest rate.",
        },
      ],
      statuses: [
        { label: "Current", text: "The rate applies today." },
        { label: "Upcoming", text: "The rate starts on the date shown." },
        { label: "Past", text: "The rate no longer applies but stays in the history." },
      ],
      mistakes: [
        {
          problem: "The month warns “No bonus rate”.",
          fix: "Set a rate starting no later than the month's last day and recalculate the month. Without a rate, credited installations pay no bonus.",
        },
      ],
    },
  },
};
