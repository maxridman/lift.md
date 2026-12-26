import type { HelpArticle } from "../engine/article";

/** Administration > Improvement Requests: the Global Admin's planning window (ADR-100, step 3). */
export const improvementRequests: HelpArticle = {
  id: "improvement-requests",
  section: "administration",
  routes: ["/admin/suggestions"],
  permissions: ["suggestions.manage"],
  related: ["suggestions"],
  guides: [
    {
      id: "review-suggestion",
      howTo: 0,
      permissions: ["suggestions.manage"],
      steps: [
        { textStep: 0, page: "/admin/suggestions", target: "suggestions.tab.new" },
        { textStep: 0, page: "/admin/suggestions", target: "table.suggestions-manage" },
        { textStep: 2, page: "/suggestions/[id]", target: "suggestions.status" },
        { textStep: 2, page: "/suggestions/[id]", target: "suggestion-status.status" },
        { textStep: 2, page: "/suggestions/[id]", target: "suggestion-status.submit" },
      ],
    },
    {
      id: "mark-duplicate",
      howTo: 1,
      permissions: ["suggestions.manage"],
      steps: [
        { textStep: 1, page: "/admin/suggestions", target: "table.suggestions-manage" },
        { textStep: 1, page: "/suggestions/[id]", target: "suggestions.status" },
        { textStep: 1, page: "/suggestions/[id]", target: "suggestion-status.status" },
        {
          textStep: 1,
          page: "/suggestions/[id]",
          target: "suggestion-status.duplicateOfNumber",
          optional: true,
        },
        { textStep: 1, page: "/suggestions/[id]", target: "suggestion-status.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Запросы На Улучшения",
      purpose:
        "Сюда приходят все запросы сотрудников на новые функции и изменения CRM. Здесь вы их рассматриваете, планируете в следующее обновление и отвечаете авторам.",
      access: [
        "Окно видит тот, у кого есть право управлять запросами на улучшения (главный администратор).",
        "О каждом новом запросе и каждом ответе автора приходит уведомление в колокольчик и в Telegram.",
      ],
      screen: [
        {
          label: "Новые, На Рассмотрении, Запланированы, В Работе, Закрытые",
          text: "Запросы по этапам. Число рядом показывает, сколько запросов на этапе. В «Закрытые» попадают сделанные, отклонённые и повторы.",
        },
        { label: "Поиск", text: "Ищет по номеру, названию, окну или автору." },
        {
          label: "Тип",
          text: "Фильтр по типу: «Ошибка», «Новая Функция», «Изменение Окна». Ошибки удобно смотреть первыми: у них есть шаги, как повторить.",
        },
        {
          label: "Поддержка",
          text: "Сколько сотрудников поддержали запрос. Список отсортирован так, что самые поддержанные выше.",
        },
        {
          label: "Скопировать Как Список Задач",
          text: "Есть на вкладке «Запланированы». Копирует запланированные запросы текстом, с версией и поддержкой, чтобы отдать их в разработку.",
        },
        {
          label: "Сменить Статус",
          text: "На странице запроса. Автор получит уведомление о новом статусе.",
        },
      ],
      howTo: [
        {
          title: "Как рассмотреть новый запрос",
          steps: [
            "Откройте вкладку «Новые» и нажмите на запрос.",
            "Если что-то непонятно, задайте вопрос в «Комментарии». Автор получит уведомление.",
            "Нажмите «Сменить Статус» и выберите «На Рассмотрении», «Запланирован» с версией, или «Отклонён» с причиной.",
          ],
        },
        {
          title: "Как отметить повтор",
          steps: [
            "Найдите номер похожего запроса поиском.",
            "В запросе-повторе нажмите «Сменить Статус», выберите «Повтор» и укажите номер другого запроса.",
          ],
        },
        {
          title: "Как отдать запланированное в разработку",
          steps: [
            "Откройте вкладку «Запланированы».",
            "Нажмите «Скопировать Как Список Задач» и вставьте текст в задачу для разработки.",
            "Когда работа начнётся, переведите запросы в «В Работе», а после обновления в «Сделан».",
          ],
        },
      ],
      mistakes: [
        {
          problem: "Статус не сохраняется: «Кто-то уже изменил этот запрос».",
          fix: "Запрос изменили в другой вкладке или другой человек. Обновите страницу и повторите.",
        },
        {
          problem: "«Отклонён» не сохраняется.",
          fix: "Напишите причину: автор увидит её на странице запроса.",
        },
      ],
    },
    ro: {
      title: "Cereri De Îmbunătățire",
      purpose:
        "Aici ajung toate cererile personalului pentru funcții noi și schimbări în CRM. Aici le analizați, le planificați în următoarea actualizare și răspundeți autorilor.",
      access: [
        "Fereastra o vede cine are dreptul să gestioneze cererile de îmbunătățire (Administratorul Global).",
        "Pentru fiecare cerere nouă și fiecare răspuns al autorului vine o notificare în clopoțel și în Telegram.",
      ],
      screen: [
        {
          label: "Noi, În Analiză, Planificate, În Lucru, Închise",
          text: "Cererile pe etape. Numărul de alături arată câte cereri sunt în etapă. La „Închise” ajung cele realizate, respinse și duplicatele.",
        },
        { label: "Căutare", text: "Caută după număr, titlu, fereastră sau autor." },
        {
          label: "Tip",
          text: "Filtru după tip: „Eroare”, „Funcție Nouă”, „Schimbare De Fereastră”. Erorile e bine să le vedeți primele: au pașii pentru a le repeta.",
        },
        {
          label: "Susținere",
          text: "Câți angajați au susținut cererea. Cele mai susținute sunt sus.",
        },
        {
          label: "Copiază Ca Listă De Sarcini",
          text: "Pe fila „Planificate”. Copiază cererile planificate ca text, cu versiunea și susținerea, pentru a le da la dezvoltare.",
        },
        {
          label: "Schimbă Statusul",
          text: "Pe pagina cererii. Autorul primește o notificare despre noul status.",
        },
      ],
      howTo: [
        {
          title: "Cum analizați o cerere nouă",
          steps: [
            "Deschideți fila „Noi” și apăsați pe cerere.",
            "Dacă ceva nu e clar, întrebați la „Comentarii”. Autorul primește o notificare.",
            "Apăsați „Schimbă Statusul” și alegeți „În Analiză”, „Planificată” cu versiunea, sau „Respinsă” cu motivul.",
          ],
        },
        {
          title: "Cum marcați un duplicat",
          steps: [
            "Găsiți prin căutare numărul cererii asemănătoare.",
            "În cererea duplicat apăsați „Schimbă Statusul”, alegeți „Duplicat” și introduceți numărul celeilalte cereri.",
          ],
        },
        {
          title: "Cum dați la dezvoltare ce e planificat",
          steps: [
            "Deschideți fila „Planificate”.",
            "Apăsați „Copiază Ca Listă De Sarcini” și lipiți textul în sarcina pentru dezvoltare.",
            "Când începe lucrul, treceți cererile la „În Lucru”, iar după actualizare la „Realizată”.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "Statusul nu se salvează: „Altcineva a modificat între timp cererea”.",
          fix: "Cererea a fost schimbată în altă filă sau de altă persoană. Reîncărcați pagina și repetați.",
        },
        {
          problem: "„Respinsă” nu se salvează.",
          fix: "Scrieți motivul: autorul îl va vedea pe pagina cererii.",
        },
      ],
    },
    en: {
      title: "Improvement Requests",
      purpose:
        "Every staff request for a new CRM feature or a change arrives here. You review them, plan them into the next update and answer their authors.",
      access: [
        "Whoever may manage improvement requests (the Global Admin) sees this window.",
        "Every new request and every reply from an author sends a notice to the bell and to Telegram.",
      ],
      screen: [
        {
          label: "New, Under Review, Planned, In Progress, Closed",
          text: "The requests by stage. The number beside each shows how many are at that stage. Closed holds done, declined and duplicate requests.",
        },
        { label: "Search", text: "Searches by number, title, window or author." },
        {
          label: "Kind",
          text: "Filter by kind: “Error”, “New Feature”, “Change to a Window”. Look at errors first: they come with the steps to repeat them.",
        },
        {
          label: "Support",
          text: "How many staff members support the request. The most supported are at the top.",
        },
        {
          label: "Copy as Task List",
          text: "On the Planned tab. Copies the planned requests as text, with their version and support, to hand over for development.",
        },
        {
          label: "Change Status",
          text: "On the request page. The author gets a notice of the new status.",
        },
      ],
      howTo: [
        {
          title: "How to review a new request",
          steps: [
            "Open the New tab and press the request.",
            "If something is unclear, ask under Comments. The author gets a notice.",
            "Press “Change Status” and pick Under Review, Planned with a version, or Declined with a reason.",
          ],
        },
        {
          title: "How to mark a duplicate",
          steps: [
            "Find the similar request's number with the search.",
            "On the duplicate, press “Change Status”, pick Duplicate and enter the other request's number.",
          ],
        },
        {
          title: "How to hand the planned requests over for development",
          steps: [
            "Open the Planned tab.",
            "Press “Copy as Task List” and paste the text into the development task.",
            "When work starts, move the requests to In Progress, and after the update to Done.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "The status won't save: “Someone changed this request meanwhile”.",
          fix: "The request was changed in another tab or by someone else. Reload the page and try again.",
        },
        {
          problem: "Declined won't save.",
          fix: "Write the reason: the author sees it on the request page.",
        },
      ],
    },
  },
};
