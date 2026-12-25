import type { HelpArticle } from "../engine/article";

/** Settings > Notification Templates: SMS and email texts for clients (CRM revision 2 PR H2, ADR-086). */
export const notificationTemplates: HelpArticle = {
  id: "notification-templates",
  section: "administration",
  routes: ["/admin/notification-templates"],
  permissions: ["notifications.template.manage", "notifications.client.send"],
  related: ["receivables", "clients", "projects", "sms"],
  screenshots: ["list", "form"],
  guides: [
    {
      id: "create-template",
      howTo: 0,
      permissions: ["notifications.template.manage"],
      steps: [
        { textStep: 0, page: "/admin/notification-templates", target: "templates.new" },
        { textStep: 1, page: "/admin/notification-templates", target: "add-client-template.name" },
        {
          textStep: 1,
          page: "/admin/notification-templates",
          target: "add-client-template.purpose",
        },
        {
          textStep: 3,
          page: "/admin/notification-templates",
          target: "add-client-template.channel",
        },
        {
          textStep: 5,
          page: "/admin/notification-templates",
          target: "add-client-template.submit",
        },
      ],
    },
    {
      id: "retire-template",
      howTo: 1,
      permissions: ["notifications.template.manage"],
      steps: [
        { textStep: 0, page: "/admin/notification-templates", target: "templates.edit" },
        {
          textStep: 1,
          page: "/admin/notification-templates",
          target: "edit-client-template.archived",
        },
        {
          textStep: 1,
          page: "/admin/notification-templates",
          target: "edit-client-template.submit",
        },
      ],
    },
  ],
  text: {
    ru: {
      title: "Шаблоны уведомлений",
      captions: [
        "Список шаблонов уведомлений с назначением, каналом и статусом.",
        "Форма нового шаблона: назначение, канал и тексты на румынском и русском.",
      ],
      purpose:
        "Здесь хранятся тексты SMS и писем, которые CRM отправляет клиентам: напоминания о долге, уведомления об оплате и об этапе проекта. Каждый текст есть на румынском и русском, а при отправке CRM сама выбирает язык клиента.",
      access: [
        "Создавать и менять шаблоны могут Главный Администратор, Администратор и Бухгалтерия.",
        "Те, кто отправляет сообщения клиентам (Руководство, Руководитель Проектов), видят шаблоны только для чтения.",
        "Сами сообщения отправляются не здесь, а из окон, где работают с клиентом: дебиторка, карточка клиента, проект.",
      ],
      screen: [
        {
          label: "Добавить шаблон",
          text: "Открывает форму нового шаблона. Кнопка видна только тем, кто может менять шаблоны.",
        },
        {
          label: "Список шаблонов",
          text: "Название, Назначение (для уведомления об этапе — и сам этап), Канал, Статус и кнопка «Изменить». Шаблоны в архиве стоят в конце.",
        },
        {
          label: "Форма шаблона",
          text: "Название, Назначение, Этап проекта (только для уведомления об этапе), Канал, Тема письма и Текст на румынском и русском. При изменении есть ещё галочка «В архиве».",
        },
      ],
      howTo: [
        {
          title: "Как создать шаблон",
          steps: [
            "Нажмите «Добавить шаблон».",
            "Дайте название и выберите назначение: «Напоминание о долге», «Уведомление об оплате» или «Уведомление об этапе».",
            "Для уведомления об этапе выберите этап проекта или оставьте «Любой этап».",
            "Выберите канал: SMS, Email или «SMS и email». Для писем заполните тему на обоих языках: без неё темой письма станет название шаблона.",
            "Напишите текст на румынском и русском. Подставляемые поля пишутся в фигурных скобках: {client}, {amount}, {dueDate}, {reference}, {project}, {stage}, {company}.",
            "Сохраните.",
          ],
          note: "Поле, которого нет в этом списке, CRM не примет при сохранении.",
        },
        {
          title: "Как убрать старый шаблон",
          steps: ["Нажмите «Изменить» в строке шаблона.", "Отметьте «В архиве» и сохраните."],
          note: "Шаблоны не удаляются: журнал отправленных сообщений продолжает на них ссылаться. Архивный шаблон можно вернуть, сняв галочку.",
        },
      ],
      statuses: [
        { label: "Активен", text: "Шаблон можно выбрать при отправке сообщения клиенту." },
        { label: "В архиве", text: "Шаблон больше не предлагается, но сохранён для истории." },
      ],
      mistakes: [
        {
          problem: "Шаблон не сохраняется из-за поля в скобках.",
          fix: "Проверьте написание: допустимы только {client}, {amount}, {dueDate}, {reference}, {project}, {stage} и {company}, с теми же большими и маленькими буквами.",
        },
        {
          problem: "SMS по шаблону не уходит.",
          fix: "Для SMS нужна учётная запись sms.md в окне «SMS». Пока её нет, отправлять можно только письма.",
        },
      ],
    },
    ro: {
      title: "Șabloane de notificare",
      captions: [
        "Lista șabloanelor de notificare, cu scopul, canalul și starea fiecăruia.",
        "Formularul unui șablon nou: scopul, canalul și textele în română și rusă.",
      ],
      purpose:
        "Aici sunt textele SMS și e-mail pe care CRM-ul le trimite clienților: memento-uri de datorie, notificări de plată și notificări despre etapa proiectului. Fiecare text există în română și rusă, iar la trimitere CRM-ul alege singur limba clientului.",
      access: [
        "Șabloanele le creează și le modifică Administratorul Global, Administratorul și Contabilitatea.",
        "Cei care trimit mesaje clienților (Conducerea, Managerul De Proiect) văd șabloanele doar pentru citire.",
        "Mesajele nu se trimit de aici, ci din ferestrele în care lucrați cu clientul: creanțe, pagina clientului, proiect.",
      ],
      screen: [
        {
          label: "Adaugă șablon",
          text: "Deschide formularul unui șablon nou. Butonul se vede doar celor care pot modifica șabloanele.",
        },
        {
          label: "Lista șabloanelor",
          text: "Denumire, Scop (la notificarea de etapă și etapa), Canal, Stare și butonul „Editare”. Șabloanele arhivate sunt la sfârșit.",
        },
        {
          label: "Formularul șablonului",
          text: "Denumire, Scop, Etapa proiectului (doar la notificarea de etapă), Canal, Subiect e-mail și Text în română și rusă. La editare mai este bifa „Arhivat”.",
        },
      ],
      howTo: [
        {
          title: "Cum creați un șablon",
          steps: [
            "Apăsați „Adaugă șablon”.",
            "Dați o denumire și alegeți scopul: „Memento datorie”, „Notificare de plată” sau „Notificare de etapă”.",
            "La notificarea de etapă alegeți etapa proiectului sau lăsați „Orice etapă”.",
            "Alegeți canalul: SMS, E-mail sau „SMS și e-mail”. La e-mail completați subiectul în ambele limbi: fără el, subiectul e-mailului va fi denumirea șablonului.",
            "Scrieți textul în română și rusă. Câmpurile care se completează singure se scriu între acolade: {client}, {amount}, {dueDate}, {reference}, {project}, {stage}, {company}.",
            "Salvați.",
          ],
          note: "Un câmp care nu e în această listă nu este acceptat la salvare.",
        },
        {
          title: "Cum scoateți din uz un șablon vechi",
          steps: ["Apăsați „Editare” în rândul șablonului.", "Bifați „Arhivat” și salvați."],
          note: "Șabloanele nu se șterg: jurnalul mesajelor trimise continuă să trimită la ele. Un șablon arhivat se poate reactiva scoțând bifa.",
        },
      ],
      statuses: [
        { label: "Activ", text: "Șablonul poate fi ales la trimiterea unui mesaj către client." },
        { label: "Arhivat", text: "Șablonul nu mai este propus, dar se păstrează pentru istoric." },
      ],
      mistakes: [
        {
          problem: "Șablonul nu se salvează din cauza unui câmp între acolade.",
          fix: "Verificați scrierea: sunt permise doar {client}, {amount}, {dueDate}, {reference}, {project}, {stage} și {company}, cu aceleași litere mari și mici.",
        },
        {
          problem: "SMS-ul după șablon nu pleacă.",
          fix: "Pentru SMS e nevoie de contul sms.md din fereastra SMS. Până atunci se pot trimite doar e-mailuri.",
        },
      ],
    },
    en: {
      title: "Notification Templates",
      captions: [
        "The list of notification templates with their purpose, channel and status.",
        "The form of a new template: purpose, channel and the Romanian and Russian texts.",
      ],
      purpose:
        "These are the SMS and email texts the CRM sends to clients: debt reminders, payment notices and project stage notices. Each text exists in Romanian and Russian, and when sending the CRM picks the client's language itself.",
      access: [
        "The Global Admin, the Administrator and Accounting create and change templates.",
        "Those who send messages to clients (Management, the Project Manager) see the templates read-only.",
        "Messages are not sent from here but from the windows where you work with the client: receivables, the client's page, a project.",
      ],
      screen: [
        {
          label: "Add template",
          text: "Opens the form for a new template. Only those who may change templates see it.",
        },
        {
          label: "Template list",
          text: "Name, Purpose (for a stage notice, also the stage), Channel, Status and the “Edit” button. Archived templates come last.",
        },
        {
          label: "Template form",
          text: "Name, Purpose, Project stage (stage notices only), Channel, Email subject and Text in Romanian and Russian. When editing there is also the “Archived” tick.",
        },
      ],
      howTo: [
        {
          title: "How to create a template",
          steps: [
            "Press “Add template”.",
            "Give it a name and pick the purpose: “Debt reminder”, “Payment notice” or “Stage notice”.",
            "For a stage notice, pick the project stage or leave “Any stage”.",
            "Pick the channel: SMS, Email or “SMS and email”. For email, fill in the subject in both languages: without it, the template's name becomes the email's subject.",
            "Write the text in Romanian and Russian. Fields filled in for you go in curly braces: {client}, {amount}, {dueDate}, {reference}, {project}, {stage}, {company}.",
            "Save.",
          ],
          note: "A field not on this list is refused when you save.",
        },
        {
          title: "How to retire an old template",
          steps: ["Press “Edit” in the template's row.", "Tick “Archived” and save."],
          note: "Templates are never deleted: the log of sent messages keeps pointing at them. Untick “Archived” to bring one back.",
        },
      ],
      statuses: [
        { label: "Active", text: "The template can be picked when sending a message to a client." },
        { label: "Archived", text: "No longer offered, but kept for the history." },
      ],
      mistakes: [
        {
          problem: "The template won't save because of a field in braces.",
          fix: "Check the spelling: only {client}, {amount}, {dueDate}, {reference}, {project}, {stage} and {company} are allowed, with the same capital and small letters.",
        },
        {
          problem: "An SMS from a template doesn't go out.",
          fix: "SMS needs the sms.md account in the SMS window. Until it is added, only emails can be sent.",
        },
      ],
    },
  },
};
