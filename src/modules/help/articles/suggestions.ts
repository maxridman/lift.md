import type { HelpArticle } from "../engine/article";

/** Overview > Suggestions: improvement requests from any staff member (ADR-100, step 3). */
export const suggestions: HelpArticle = {
  id: "suggestions",
  section: "overview",
  routes: ["/suggestions", "/suggestions/[id]"],
  permissions: ["suggestions.submit"],
  related: ["improvement-requests"],
  guides: [
    {
      id: "answer-suggestion-question",
      howTo: 2,
      permissions: ["suggestions.submit"],
      steps: [
        { textStep: 0, page: "/suggestions", target: "suggestions.tab.mine" },
        { textStep: 0, page: "/suggestions", target: "table.suggestions-staff" },
        { textStep: 1, page: "/suggestions/[id]", target: "suggestions.comment" },
        { textStep: 1, page: "/suggestions/[id]", target: "suggestions.comment-add" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Предложения",
      purpose:
        "Здесь любой сотрудник может предложить новую функцию CRM или изменение окна, которое уже есть, или сообщить об ошибке. Вы описываете, как работаете сейчас и как это видите, а главный администратор планирует хорошие идеи в следующее обновление.",
      access: [
        "Отправлять запросы, поддерживать чужие и комментировать свои может любой сотрудник.",
        "Чужой запрос можно открыть и поддержать, но комментировать его могут только автор и главный администратор.",
        "Менять статус запроса может только тот, кто управляет запросами на улучшения (главный администратор).",
      ],
      screen: [
        {
          label: "Все Запросы / Мои Запросы",
          text: "Все запросы сотрудников или только ваши.",
        },
        { label: "Поиск", text: "Ищет по номеру, названию, окну или автору." },
        {
          label: "Сообщить Об Ошибке",
          text: "Открывает ту же форму сразу с типом «Ошибка»: что произошло, что должно было произойти и как это повторить. Эта кнопка тоже есть во вкладке «Справка» каждого окна.",
        },
        {
          label: "Предложить Улучшение",
          text: "Открывает форму нового запроса. Та же кнопка есть во вкладке «Справка» каждого окна: тогда окно уже заполнено.",
        },
        {
          label: "Строка запроса",
          text: "Номер, тип, окно, статус, автор и сколько человек поддерживают запрос. Нажмите, чтобы открыть его.",
        },
        {
          label: "+1",
          text: "Поддержать чужой запрос. Нажмите ещё раз, чтобы снять поддержку. Запросы с большей поддержкой планируют первыми.",
        },
        {
          label: "Страница запроса",
          text: "Полный текст, файлы, статус, запланированная версия и переписка автора с главным администратором.",
        },
      ],
      howTo: [
        {
          title: "Как предложить улучшение",
          steps: [
            "Откройте окно, которое хотите улучшить, и перейдите во вкладку «Справка».",
            "Нажмите «Предложить Улучшение». Окно запишется в запрос само.",
            "Выберите тип: «Новая Функция» или «Изменение Окна». Если что-то работает неправильно, выберите «Ошибка».",
            "Коротко назовите запрос, опишите, как работает сейчас, как вы это видите и чем это поможет.",
            "По желанию приложите скриншоты, файлы или голосовое сообщение и нажмите «Отправить».",
          ],
          note: "О каждой смене статуса и каждом ответе вы получите уведомление в колокольчике и в Telegram, если он подключён.",
        },
        {
          title: "Как сообщить об ошибке",
          steps: [
            "Откройте окно, где случилась ошибка, и перейдите во вкладку «Справка».",
            "Нажмите «Сообщить Об Ошибке». Окно запишется в запрос само.",
            "Коротко назовите ошибку и опишите, что произошло: что вы сделали и что показала CRM.",
            "Напишите, что должно было произойти, и по шагам, как повторить ошибку.",
            "Приложите снимок экрана с ошибкой и нажмите «Отправить».",
          ],
          note: "Если вы нашли ошибку на телефоне, нажмите своё имя вверху и выберите «Сообщить Об Ошибке».",
        },
        {
          title: "Как ответить на вопрос главного администратора",
          steps: [
            "Откройте уведомление или запрос в «Мои Запросы».",
            "Внизу, в «Комментарии», напишите ответ и нажмите «Добавить Комментарий».",
          ],
        },
      ],
      statuses: [
        { label: "Новый", text: "Запрос отправлен, его ещё не смотрели." },
        {
          label: "На Рассмотрении",
          text: "Главный администратор изучает запрос и может задать вопросы.",
        },
        { label: "Запланирован", text: "Запрос войдёт в указанную версию CRM." },
        { label: "В Работе", text: "Изменение сейчас делают." },
        { label: "Сделан", text: "Изменение уже в CRM. О нём будет и в Новостях." },
        { label: "Отклонён", text: "Запрос не будет сделан. Причина указана на странице запроса." },
        {
          label: "Повтор",
          text: "Такой запрос уже есть. Ссылка на него указана на странице запроса.",
        },
      ],
      mistakes: [
        {
          problem: "В одном запросе несколько разных идей.",
          fix: "Отправьте каждую идею отдельным запросом: их планируют и делают по отдельности.",
        },
        {
          problem: "Кнопка +1 не нажимается на моём запросе.",
          fix: "Свой запрос поддержать нельзя: вы уже его автор.",
        },
      ],
    },
    ro: {
      title: "Propuneri",
      purpose:
        "Aici orice angajat poate propune o funcție nouă în CRM sau o schimbare la o fereastră existentă, ori poate raporta o eroare. Descrieți cum lucrați acum și cum vedeți schimbarea, iar Administratorul Global planifică ideile bune în următoarea actualizare.",
      access: [
        "Orice angajat poate trimite cereri, poate susține cererile altora și își poate comenta propriile cereri.",
        "Cererea altcuiva se poate deschide și susține, dar doar autorul și Administratorul Global o pot comenta.",
        "Statusul îl poate schimba doar cine gestionează cererile de îmbunătățire (Administratorul Global).",
      ],
      screen: [
        {
          label: "Toate Cererile / Cererile Mele",
          text: "Toate cererile personalului sau doar ale dvs.",
        },
        { label: "Căutare", text: "Caută după număr, titlu, fereastră sau autor." },
        {
          label: "Raportează O Eroare",
          text: "Deschide același formular direct cu tipul „Eroare”: ce s-a întâmplat, ce trebuia să se întâmple și cum se repetă. Butonul este și în fila Ajutor a fiecărei ferestre.",
        },
        {
          label: "Propune O Îmbunătățire",
          text: "Deschide formularul unei cereri noi. Același buton este în fila Ajutor a fiecărei ferestre: atunci fereastra este deja completată.",
        },
        {
          label: "Rândul cererii",
          text: "Număr, tip, fereastră, status, autor și câte persoane o susțin. Apăsați pentru a o deschide.",
        },
        {
          label: "+1",
          text: "Susțineți cererea altcuiva. Apăsați din nou pentru a retrage susținerea. Cererile cu mai multă susținere se planifică primele.",
        },
        {
          label: "Pagina cererii",
          text: "Textul complet, fișierele, statusul, versiunea planificată și discuția autorului cu Administratorul Global.",
        },
      ],
      howTo: [
        {
          title: "Cum propuneți o îmbunătățire",
          steps: [
            "Deschideți fereastra pe care vreți să o îmbunătățiți și treceți la fila Ajutor.",
            "Apăsați „Propune O Îmbunătățire”. Fereastra se trece singură în cerere.",
            "Alegeți tipul: „Funcție Nouă” sau „Schimbare De Fereastră”. Dacă ceva funcționează greșit, alegeți „Eroare”.",
            "Dați un titlu scurt, descrieți cum funcționează acum, cum o vedeți și de ce ajută.",
            "Dacă vreți, atașați capturi de ecran, fișiere sau un mesaj vocal și apăsați „Trimite”.",
          ],
          note: "Pentru fiecare schimbare de status și fiecare răspuns primiți o notificare în clopoțel și în Telegram, dacă este conectat.",
        },
        {
          title: "Cum raportați o eroare",
          steps: [
            "Deschideți fereastra în care a apărut eroarea și treceți în fila Ajutor.",
            "Apăsați „Raportează O Eroare”. Fereastra se scrie singură în cerere.",
            "Dați un titlu scurt și descrieți ce s-a întâmplat: ce ați făcut și ce a arătat CRM.",
            "Scrieți ce trebuia să se întâmple și, pas cu pas, cum se repetă eroarea.",
            "Atașați o captură de ecran cu eroarea și apăsați „Trimite”.",
          ],
          note: "Dacă ați găsit eroarea pe telefon, apăsați numele dvs. sus și alegeți „Raportează O Eroare”.",
        },
        {
          title: "Cum răspundeți la o întrebare a Administratorului Global",
          steps: [
            "Deschideți notificarea sau cererea din „Cererile Mele”.",
            "Jos, la „Comentarii”, scrieți răspunsul și apăsați „Adaugă Comentariu”.",
          ],
        },
      ],
      statuses: [
        { label: "Nouă", text: "Cererea a fost trimisă și nu a fost încă văzută." },
        {
          label: "În Analiză",
          text: "Administratorul Global studiază cererea și poate pune întrebări.",
        },
        { label: "Planificată", text: "Cererea intră în versiunea CRM indicată." },
        { label: "În Lucru", text: "Schimbarea se face acum." },
        { label: "Realizată", text: "Schimbarea este deja în CRM. Va apărea și în Noutăți." },
        { label: "Respinsă", text: "Cererea nu va fi realizată. Motivul este pe pagina cererii." },
        {
          label: "Duplicat",
          text: "O astfel de cerere există deja. Legătura spre ea este pe pagina cererii.",
        },
      ],
      mistakes: [
        {
          problem: "O cerere conține mai multe idei diferite.",
          fix: "Trimiteți fiecare idee ca cerere separată: se planifică și se fac separat.",
        },
        {
          problem: "Butonul +1 nu merge pe cererea mea.",
          fix: "Nu vă puteți susține propria cerere: sunteți deja autorul ei.",
        },
      ],
    },
    en: {
      title: "Suggestions",
      purpose:
        "Here any staff member can report an error or suggest a new CRM feature or a change to a window that already exists. You describe how you work today and how you see it, and the Global Admin plans good ideas into the next update.",
      access: [
        "Any staff member can send requests, support other people's requests and comment on their own.",
        "Anyone can open and support another person's request, but only its author and the Global Admin can comment on it.",
        "Only whoever manages improvement requests (the Global Admin) can change a request's status.",
      ],
      screen: [
        { label: "All Requests / My Requests", text: "Every staff request, or only yours." },
        { label: "Search", text: "Searches by number, title, window or author." },
        {
          label: "Report an Error",
          text: "Opens the same form already set to the “Error” kind: what happened, what should have happened and how to repeat it. This button is on the Help tab of every window too.",
        },
        {
          label: "Suggest an Improvement",
          text: "Opens the form for a new request. The same button is on the Help tab of every window, and then the window is already filled in.",
        },
        {
          label: "Request row",
          text: "Number, kind, window, status, author and how many people support it. Press it to open the request.",
        },
        {
          label: "+1",
          text: "Support another person's request. Press again to take your support back. Requests with more support are planned first.",
        },
        {
          label: "Request page",
          text: "The full text, files, status, planned version and the conversation between the author and the Global Admin.",
        },
      ],
      howTo: [
        {
          title: "How to suggest an improvement",
          steps: [
            "Open the window you want to improve and go to its Help tab.",
            "Press “Suggest an Improvement”. The window is written into the request for you.",
            "Pick the kind: “New Feature” or “Change to a Window”. If something works wrongly, pick “Error”.",
            "Give it a short title, then describe how it works now, how you see it and why it helps.",
            "If you like, attach screenshots, files or a voice note, then press “Send”.",
          ],
          note: "You get a notice in the bell, and in Telegram if it is connected, for every status change and every reply.",
        },
        {
          title: "How to report an error",
          steps: [
            "Open the window where the error happened and go to its Help tab.",
            "Press “Report an Error”. The window is written into the request for you.",
            "Give it a short title and describe what happened: what you did and what the CRM showed.",
            "Write what should have happened and, step by step, how to repeat the error.",
            "Attach a screenshot of the error, then press “Send”.",
          ],
          note: "If you found the error on your phone, press your name at the top and pick “Report an Error”.",
        },
        {
          title: "How to answer the Global Admin's question",
          steps: [
            "Open the notice, or the request under “My Requests”.",
            "At the bottom, under “Comments”, write your answer and press “Add Comment”.",
          ],
        },
      ],
      statuses: [
        { label: "New", text: "The request was sent and nobody has looked at it yet." },
        { label: "Under Review", text: "The Global Admin is studying it and may ask questions." },
        { label: "Planned", text: "The request goes into the CRM version shown." },
        { label: "In Progress", text: "The change is being made now." },
        { label: "Done", text: "The change is in the CRM. It will also appear in News." },
        {
          label: "Declined",
          text: "The request won't be done. The reason is on the request page.",
        },
        {
          label: "Duplicate",
          text: "The same request already exists. The link to it is on the request page.",
        },
      ],
      mistakes: [
        {
          problem: "One request holds several different ideas.",
          fix: "Send each idea as its own request: they are planned and made separately.",
        },
        {
          problem: "The +1 button does nothing on my request.",
          fix: "You can't support your own request: you are already its author.",
        },
      ],
    },
  },
};
