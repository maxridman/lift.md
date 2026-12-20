import type { HelpArticle } from "../engine/article";

/**
 * Projects > My Tasks: opens Overview > Tasks filtered to project board tasks
 * (CRM revision 2 PR F, ADR-083). The page itself only redirects.
 */
export const projectTasks: HelpArticle = {
  id: "project-tasks",
  section: "projects",
  routes: ["/projects/tasks"],
  permissions: ["projects.task.work"],
  related: ["tasks", "projects", "installation-roster"],
  screenshots: ["list"],
  text: {
    ru: {
      title: "Мои Задачи",
      captions: [
        "«Мои Задачи»: окно «Задачи» с фильтром «Откуда: Проект», вкладки, поиск и список задач по проектам.",
      ],
      purpose:
        "Пункт меню «Проекты» → «Мои Задачи» открывает окно «Задачи» сразу с фильтром «Откуда: Проект». Остаются ваши открытые задачи с досок проектов: данные лично вам и данные вашему отделу, пока их не взял конкретный человек.",
      access: [
        "Пункт видят все сотрудники, которые работают с задачами проектов: Руководитель Проектов, Начальник монтажа, Монтаж, Закупки, Продажи, Юрист, Бухгалтерия, Руководство, Руководитель Обслуживания, администраторы.",
        "Здесь видны только открытые задачи проектов в работе или на паузе. Отметить задачу выполненной можно на странице проекта, а не в этом списке.",
      ],
      screen: [
        {
          label: "Мне / Поставил я / Все",
          text: "Задачи по проектам показываются только на вкладке «Мне». На других вкладках фильтр «Откуда: Проект» ничего не оставит. Вкладка «Все» есть только у Главного Администратора.",
        },
        {
          label: "Поиск задач",
          text: "Ищет по названию, людям и проекту.",
        },
        {
          label: "Активные фильтры",
          text: "Метка «Откуда: Проект» показывает, что список отфильтрован. × на метке или «Сбросить» вернут все ваши задачи. Фильтр «Проект» оставляет только выбранные проекты.",
        },
        {
          label: "Список задач",
          text: "Задача, Приоритет, Статус, Кому (вы или ваш отдел), От кого, Лифт или проект (ссылка на проект), Срок, Откуда и Поставлена. Просроченный срок выделен красным. Нажмите на название, чтобы открыть задачу на доске её проекта.",
        },
      ],
      howTo: [
        {
          title: "Как выполнить задачу по проекту",
          steps: [
            "Откройте «Проекты» → «Мои Задачи».",
            "Нажмите на название задачи: откроется страница проекта с карточкой задачи.",
            "Сделайте работу, при необходимости оставьте комментарий или файл и нажмите «Отметить Готовой».",
            "Задача уйдёт из списка «Мои Задачи».",
          ],
        },
        {
          title: "Как увидеть все свои задачи",
          steps: [
            "Нажмите × на метке «Откуда: Проект» или «Сбросить».",
            "В списке будут и обычные задачи, и задачи по проектам.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "Задачи проекта нет в списке.",
          fix: "Здесь только открытые задачи, данные вам или вашему отделу, в проектах в работе или на паузе. Задачи завершённых и отменённых проектов и задачи, данные другому человеку, сюда не попадают.",
        },
        {
          problem: "У задачи по проекту нет кнопки «Выполнено».",
          fix: "Задачи с досок проектов закрываются на странице проекта: нажмите на название и используйте «Отметить Готовой».",
        },
      ],
    },
    ro: {
      title: "Sarcinile Mele",
      captions: [
        "„Sarcinile Mele”: fereastra Sarcini cu filtrul „Din: Proiect”, filele, căutarea și lista sarcinilor din proiecte.",
      ],
      purpose:
        "Punctul de meniu Proiecte → Sarcinile Mele deschide fereastra Sarcini direct cu filtrul „Din: Proiect”. Rămân sarcinile dvs. deschise de pe panourile proiectelor: cele date dvs. personal și cele date departamentului dvs., până le preia cineva anume.",
      access: [
        "Punctul îl văd toți angajații care lucrează cu sarcinile proiectelor: Manager De Proiect, Șef Montaj, Montaj, Achiziții, Vânzări, Juridic, Contabilitate, Conducere, Șef Deservire, administratorii.",
        "Aici se văd doar sarcinile deschise ale proiectelor active sau suspendate. O sarcină se marchează gata pe pagina proiectului, nu în această listă.",
      ],
      screen: [
        {
          label: "Date mie / Date de mine / Toate",
          text: "Sarcinile din proiecte apar doar pe fila „Date mie”. Pe celelalte file filtrul „Din: Proiect” nu lasă nimic. Fila „Toate” o are doar Administratorul Global.",
        },
        {
          label: "Caută sarcini",
          text: "Caută după titlu, persoane și proiect.",
        },
        {
          label: "Filtre active",
          text: "Eticheta „Din: Proiect” arată că lista e filtrată. × pe etichetă sau „Resetează” readuc toate sarcinile dvs. Filtrul „Proiect” lasă doar proiectele alese.",
        },
        {
          label: "Lista sarcinilor",
          text: "Sarcină, Prioritate, Stare, Dată lui (dvs. sau departamentul dvs.), Dată de, Ascensor sau proiect (link spre proiect), Termen, Din și Dată. Termenul depășit e roșu. Apăsați pe titlu pentru a deschide sarcina pe panoul proiectului ei.",
        },
      ],
      howTo: [
        {
          title: "Cum îndepliniți o sarcină din proiect",
          steps: [
            "Deschideți Proiecte → Sarcinile Mele.",
            "Apăsați pe titlul sarcinii: se deschide pagina proiectului cu fișa sarcinii.",
            "Faceți lucrul, lăsați la nevoie un comentariu sau un fișier și apăsați „Marchează Gata”.",
            "Sarcina iese din lista Sarcinile Mele.",
          ],
        },
        {
          title: "Cum vedeți toate sarcinile dvs.",
          steps: [
            "Apăsați × pe eticheta „Din: Proiect” sau „Resetează”.",
            "Lista arată atunci și sarcinile obișnuite, și pe cele din proiecte.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "O sarcină din proiect nu e în listă.",
          fix: "Aici sunt doar sarcinile deschise date dvs. sau departamentului dvs., din proiecte active sau suspendate. Sarcinile proiectelor finalizate sau anulate și cele date altei persoane nu apar.",
        },
        {
          problem: "Sarcina din proiect nu are butonul de finalizare.",
          fix: "Sarcinile de pe panourile proiectelor se închid pe pagina proiectului: apăsați pe titlu și folosiți „Marchează Gata”.",
        },
      ],
    },
    en: {
      title: "My Tasks",
      captions: [
        "My Tasks: the Tasks window filtered to From: Project, with the tabs, the search and the list of project tasks.",
      ],
      purpose:
        "The Projects > My Tasks menu item opens the Tasks window already filtered to From: Project. What remains are your open tasks from project boards: those given to you, and those given to your department until a person takes them.",
      access: [
        "Every role that works on project tasks sees it: Project Managers, the Head Of Installation, Installation, Procurement, Sales, Legal, Accounting, Management, the Head Of Servicing and administrators.",
        "Only open tasks of active or on-hold projects show. A project task is marked done on its project's page, not in this list.",
      ],
      screen: [
        {
          label: "Given to Me / Given by Me / Everyone",
          text: "Project tasks show only on the Given to Me tab. On the other tabs the From: Project filter leaves nothing. The Everyone tab is there only for the Global Admin.",
        },
        {
          label: "Search tasks",
          text: "Searches the title, the people and the project.",
        },
        {
          label: "Active filters",
          text: "The From: Project label shows the list is filtered. The × on it, or Reset, brings back all your tasks. The Project filter keeps only the projects you pick.",
        },
        {
          label: "Task list",
          text: "Task, Priority, Status, Given To (you or your department), Given By, Elevator or Project (a link to the project), Due, From and Given. An overdue date is red. Click a title to open the task on its project's board.",
        },
      ],
      howTo: [
        {
          title: "How to complete a project task",
          steps: [
            "Open Projects > My Tasks.",
            "Click the task's title: the project's page opens with the task's card.",
            "Do the work, add a comment or a file if needed, and click “Mark Done”.",
            "The task leaves My Tasks.",
          ],
        },
        {
          title: "How to see all your tasks",
          steps: [
            "Click the × on the From: Project label, or Reset.",
            "The list then shows your ordinary tasks and your project tasks together.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "A project task is missing from the list.",
          fix: "Only open tasks given to you or your department, in active or on-hold projects, are listed. Tasks of finished or cancelled projects, and tasks given to another person, are not.",
        },
        {
          problem: "A project task has no Mark Done button in this list.",
          fix: "Project board tasks are closed on the project's page: click the title and use “Mark Done”.",
        },
      ],
    },
  },
};
