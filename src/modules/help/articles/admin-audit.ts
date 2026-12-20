import type { HelpArticle } from "../engine/article";

/** Administration > Audit: the whole audit log, newest first (plan audit-log-page). */
export const adminAudit: HelpArticle = {
  id: "admin-audit",
  section: "administration",
  routes: ["/admin/audit"],
  permissions: ["audit.read"],
  related: ["users", "roles", "backups"],
  screenshots: ["log"],
  text: {
    ru: {
      title: "Аудит",
      captions: ["Аудит: поиск, фильтры и журнал изменений."],
      purpose:
        "Аудит — журнал всех записанных изменений и скачиваний в CRM: кто, что и когда сделал. Сюда смотрят, чтобы выяснить, кто изменил клиента, договор, права пользователя или скачал бэкап. Записи нельзя изменить или удалить.",
      access: [
        "Окно видят Администратор, Руководство, Бухгалтерия и Главный Администратор.",
        "Журнал только для чтения: здесь ничего нельзя изменить, ни у кого нет права править или удалять записи.",
        "Историю одного объекта, например клиента или пользователя, удобнее смотреть в карточке «История» на его странице.",
      ],
      screen: [
        {
          label: "Поиск по id объекта или примечанию",
          text: "Ищет по идентификатору объекта или по тексту примечания (например, причине деактивации).",
        },
        {
          label: "Кто",
          text: "Фильтр по человеку. В списке все, кто что-то делал в CRM, и «Система» — автоматические действия.",
        },
        {
          label: "Раздел",
          text: "Фильтр по одному или нескольким разделам CRM: Биллинг, Реестр, Пользователи и доступ, Резервные копии и другие.",
        },
        {
          label: "Период",
          text: "Фильтр по датам: с какого и по какой день.",
        },
        {
          label: "Журнал",
          text: "Колонки Когда, Кто, Действие, Объект и Примечание, новые записи сверху. «Система, от имени …» — действие, которое система сделала по поручению человека; «(Telegram)» — действие из сообщения в Telegram.",
        },
        {
          label: "Объект",
          text: "Тип объекта и его id. Пользователь, клиент, договор, лифт, банковская операция, проект и тендер открываются по ссылке.",
        },
      ],
      howTo: [
        {
          title: "Как узнать, кто изменил клиента",
          steps: [
            "Откройте клиента в реестре и скопируйте id из адреса страницы.",
            "В «Аудите» вставьте id в поиск.",
            "В колонках «Кто» и «Когда» видно, кто и когда делал каждое изменение.",
          ],
        },
        {
          title: "Как посмотреть всё, что сотрудник сделал за период",
          steps: [
            "В фильтре «Кто» выберите сотрудника.",
            "В «Период» задайте даты.",
            "При желании сузьте список фильтром «Раздел».",
          ],
        },
        {
          title: "Как проверить изменения прав доступа",
          steps: [
            "В фильтре «Раздел» выберите «Пользователи и доступ».",
            "Смотрите действия «Право выдано», «Право отозвано», «Роль изменена» и «Пользователь деактивирован». В «Примечании» — причина, если её указали.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "«Записей не найдено».",
          fix: "Измените или сбросьте фильтры: чаще всего мешает слишком узкий период или забытый фильтр «Кто».",
        },
        {
          problem: "В колонке «Кто» стоит «Бывший пользователь».",
          fix: "Учётная запись этого человека больше не найдена. Сама запись журнала при этом сохраняется.",
        },
      ],
    },
    ro: {
      title: "Audit",
      captions: ["Audit: căutare, filtre și jurnalul modificărilor."],
      purpose:
        "Auditul este jurnalul tuturor modificărilor și descărcărilor înregistrate în CRM: cine, ce și când a făcut. Aici aflați cine a schimbat un client, un contract, drepturile unui utilizator sau cine a descărcat o copie de rezervă. Înregistrările nu pot fi modificate sau șterse.",
      access: [
        "Fereastra o văd Administratorul, Conducerea, Contabilitatea și Administratorul Global.",
        "Jurnalul este doar pentru citire: aici nu se schimbă nimic și nimeni nu poate edita sau șterge înregistrări.",
        "Istoricul unui singur obiect, de exemplu al unui client sau utilizator, se vede mai ușor în cardul „Istoric” de pe pagina lui.",
      ],
      screen: [
        {
          label: "Căutare după id-ul obiectului sau notă",
          text: "Caută după identificatorul obiectului sau după textul notei (de exemplu, motivul dezactivării).",
        },
        {
          label: "Cine",
          text: "Filtru după persoană. În listă sunt toți cei care au făcut ceva în CRM și „Sistem” pentru acțiunile automate.",
        },
        {
          label: "Modul",
          text: "Filtru după una sau mai multe secțiuni ale CRM: Facturare, Registru, Utilizatori și acces, Copii de rezervă și altele.",
        },
        {
          label: "Perioadă",
          text: "Filtru după date: de la ce zi și până la ce zi.",
        },
        {
          label: "Jurnalul",
          text: "Coloanele Când, Cine, Acțiune, Obiect și Notă, cele noi sus. „Sistem, pentru …” este o acțiune făcută de sistem în numele unei persoane; „(Telegram)” este o acțiune venită dintr-un mesaj Telegram.",
        },
        {
          label: "Obiect",
          text: "Tipul obiectului și id-ul lui. Utilizatorul, clientul, contractul, ascensorul, tranzacția bancară, proiectul și licitația se deschid prin link.",
        },
      ],
      howTo: [
        {
          title: "Cum aflați cine a modificat un client",
          steps: [
            "Deschideți clientul în registru și copiați id-ul din adresa paginii.",
            "În Audit lipiți id-ul în căutare.",
            "Coloanele „Cine” și „Când” arată cine și când a făcut fiecare modificare.",
          ],
        },
        {
          title: "Cum vedeți tot ce a făcut un angajat într-o perioadă",
          steps: [
            "La filtrul „Cine” alegeți angajatul.",
            "La „Perioadă” alegeți datele.",
            "Dacă vreți, restrângeți lista cu filtrul „Modul”.",
          ],
        },
        {
          title: "Cum verificați schimbările de acces",
          steps: [
            "La filtrul „Modul” alegeți „Utilizatori și acces”.",
            "Urmăriți acțiunile „Permisiune acordată”, „Permisiune retrasă”, „Rol schimbat” și „Utilizator dezactivat”. În „Notă” este motivul, dacă a fost scris.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "„Nicio înregistrare găsită”.",
          fix: "Schimbați sau ștergeți filtrele: de obicei încurcă o perioadă prea scurtă sau un filtru „Cine” uitat.",
        },
        {
          problem: "În coloana „Cine” scrie „Fost utilizator”.",
          fix: "Contul acelei persoane nu mai este găsit. Înregistrarea din jurnal rămâne totuși.",
        },
      ],
    },
    en: {
      title: "Audit",
      captions: ["Audit: search, filters and the change log."],
      purpose:
        "Audit is the log of every recorded change and download in the CRM: who did what and when. Look here to find out who changed a client, a contract or a user's permissions, or who downloaded a backup. Entries can't be changed or deleted.",
      access: [
        "The Administrator, Management, Accounting and the Global Admin see this window.",
        "The log is read-only: nothing is changed here, and nobody can edit or delete an entry.",
        "The history of one object, such as a client or a user, is easier to read in the “History” card on its own page.",
      ],
      screen: [
        {
          label: "Search by object id or note",
          text: "Searches by the object's identifier or by the text of the note (for example, the reason for a deactivation).",
        },
        {
          label: "Who",
          text: "Filter by person. The list holds everyone who has done something in the CRM, and “System” for automatic actions.",
        },
        {
          label: "Module",
          text: "Filter by one or more parts of the CRM: Billing, Register, Users and Access, Backups and others.",
        },
        {
          label: "Period",
          text: "Filter by dates: from which day to which day.",
        },
        {
          label: "The log",
          text: "The columns When, Who, Action, Object and Note, newest first. “System, for …” is an action the system made on a person's behalf; “(Telegram)” is an action that came from a Telegram message.",
        },
        {
          label: "Object",
          text: "The object's type and id. A user, client, contract, elevator, bank transaction, project or tender opens from its link.",
        },
      ],
      howTo: [
        {
          title: "How to find out who changed a client",
          steps: [
            "Open the client in the register and copy the id from the page address.",
            "In Audit, paste the id into the search.",
            "The “Who” and “When” columns show who made each change and when.",
          ],
        },
        {
          title: "How to see everything a staff member did in a period",
          steps: [
            "Pick the staff member in the “Who” filter.",
            "Set the dates in “Period”.",
            "If you like, narrow the list with the “Module” filter.",
          ],
        },
        {
          title: "How to check access changes",
          steps: [
            "In the “Module” filter pick “Users and Access”.",
            "Look for “Permission granted”, “Permission revoked”, “Role changed” and “User deactivated”. The “Note” holds the reason, if one was given.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "“No entries match”.",
          fix: "Change or clear the filters: usually the period is too short or a “Who” filter was left on.",
        },
        {
          problem: "The “Who” column says “Former user”.",
          fix: "That person's account can no longer be found. The log entry itself stays.",
        },
      ],
    },
  },
};
