import type { HelpArticle } from "../engine/article";

/** Administration > State Register: imports of the ASP company register (ADR-046, ADR-062). */
export const companyRegister: HelpArticle = {
  id: "company-register",
  section: "administration",
  routes: ["/admin/company-register"],
  permissions: ["companydir.sync"],
  related: ["companies", "register-changes"],
  screenshots: ["imports", "upload"],
  guides: [
    {
      id: "update-company-register",
      howTo: 0,
      permissions: ["companydir.sync"],
      steps: [{ textStep: 0, page: "/admin/company-register", target: "company-register.run" }],
    },
    {
      id: "upload-company-register",
      howTo: 1,
      permissions: ["companydir.sync"],
      steps: [
        { textStep: 1, page: "/admin/company-register", target: "company-register.upload" },
        { textStep: 2, page: "/admin/company-register", target: "company-register.start" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Госреестр",
      captions: [
        "Госреестр: кнопки запуска, текущий или последний импорт и список запусков.",
        "Окно «Загрузить Файл Реестра» для файла, скачанного вручную с сайта ASP.",
      ],
      purpose:
        "Здесь CRM загружает государственный реестр компаний ASP, из которого берутся данные в окне «Компании». Импорт идёт сам по расписанию каждый день, а здесь его можно запустить вручную, загрузить файл и посмотреть, чем закончился каждый запуск.",
      access: [
        "Окно видят Главный Администратор и Администратор.",
        "Кто запустил импорт, видно по имени только тем, у кого есть доступ к журналу аудита; остальные видят «администратор».",
      ],
      screen: [
        {
          label: "Загрузить Файл Реестра",
          text: "Открывает окно для файла .xlsx, скачанного вручную со страницы открытых данных ASP (до 200 МБ).",
        },
        {
          label: "Запустить Импорт",
          text: "Проверяет страницу ASP и скачивает файл, только если опубликован новый. Пока идёт импорт, обе кнопки неактивны.",
        },
        {
          label: "Текущий Импорт / Последний Импорт",
          text: "Кто и когда запросил импорт, его этап, ход (скачано или сохранено компаний), итог, причина ошибки, дата реестра и сколько прошло времени. Пока импорт идёт, страница обновляется сама.",
        },
        {
          label: "Запуски импорта",
          text: "Все запуски: Запрошен, Результат, Кем Запущен, Реестр На, Строк, Новых, Изменено, Удалено и Предупреждения.",
        },
        {
          label: "Окно загрузки файла",
          text: "Выберите файл реестра и нажмите «Начать Импорт». Файл проходит те же проверки, что и импорт по расписанию: листы, заголовки, более новая дата реестра и число строк.",
        },
      ],
      howTo: [
        {
          title: "Как обновить реестр сейчас",
          steps: [
            "Нажмите «Запустить Импорт».",
            "Следите за ходом в карточке «Текущий Импорт». Импорт всего реестра занимает несколько минут.",
            "Если нового файла нет, результат будет «Без Изменений»: реестр уже актуален.",
          ],
        },
        {
          title: "Как загрузить файл вручную",
          steps: [
            "Скачайте файл .xlsx со страницы открытых данных ASP.",
            "Нажмите «Загрузить Файл Реестра» и выберите файл.",
            "Нажмите «Начать Импорт» и следите за ходом в карточке.",
          ],
          note: "Так делают, если автоматическое скачивание с сайта ASP не работает.",
        },
      ],
      statuses: [
        { label: "В Очереди", text: "Импорт ждёт запуска обработчиком." },
        { label: "Проверка", text: "Проверяется страница ASP: есть ли новый файл." },
        { label: "Скачивание", text: "Скачивается файл реестра." },
        { label: "Чтение", text: "Файл читается и проверяется." },
        { label: "Сохранение", text: "Компании сохраняются в CRM." },
        {
          label: "Готово",
          text: "Импорт завершён; видно, сколько компаний новых, изменённых и удалённых.",
        },
        { label: "Без Изменений", text: "Нового файла нет, реестр актуален." },
        { label: "Ошибка", text: "Импорт не удался. Ничего не изменено, причина указана." },
        { label: "Отклонён", text: "Файл не прошёл проверку. Ничего не изменено." },
      ],
      mistakes: [
        {
          problem: "Импорт по расписанию не прошёл в первые дни месяца.",
          fix: "С 1 по 3 число идёт закрытие биллинга, и импорт по расписанию пропускается. Ручной запуск работает в любой день.",
        },
        {
          problem: "Загруженный файл «Отклонён».",
          fix: "Скорее всего, это не тот файл или реестр не новее уже загруженного. Скачайте последний файл реестра со страницы ASP и загрузите снова.",
        },
      ],
    },
    ro: {
      title: "Registrul De Stat",
      captions: [
        "Registrul De Stat: butoanele de pornire, importul curent sau ultimul și lista importurilor.",
        "Fereastra „Încarcă Fișierul Registrului” pentru un fișier descărcat manual de pe site-ul ASP.",
      ],
      purpose:
        "Aici CRM-ul încarcă registrul de stat al companiilor ASP, din care vin datele din fereastra Companii. Importul rulează singur, zilnic, după programare, iar aici îl puteți porni manual, puteți încărca un fișier și vedeți cum s-a încheiat fiecare import.",
      access: [
        "Fereastra o văd Administratorul Global și Administratorul.",
        "Numele celui care a pornit importul îl văd doar cei cu acces la jurnalul de audit; ceilalți văd „un administrator”.",
      ],
      screen: [
        {
          label: "Încarcă Fișierul Registrului",
          text: "Deschide fereastra pentru un fișier .xlsx descărcat manual de pe pagina de date deschise ASP (până la 200 MB).",
        },
        {
          label: "Pornește Importul Acum",
          text: "Verifică pagina ASP și descarcă fișierul doar când a apărut unul nou. Cât rulează un import, ambele butoane sunt inactive.",
        },
        {
          label: "Importul Curent / Ultimul Import",
          text: "Cine și când a solicitat importul, etapa, progresul (descărcat sau companii salvate), rezultatul, motivul erorii, data registrului și durata. Cât rulează importul, pagina se actualizează singură.",
        },
        {
          label: "Importuri",
          text: "Toate importurile: Solicitat, Rezultat, Pornit De, Registrul Din, Rânduri, Noi, Modificate, Eliminate și Avertismente.",
        },
        {
          label: "Fereastra de încărcare",
          text: "Alegeți fișierul registrului și apăsați „Pornește Importul”. Fișierul trece aceleași verificări ca importul programat: foi, antete, o dată mai nouă a registrului și numărul de rânduri.",
        },
      ],
      howTo: [
        {
          title: "Cum actualizați registrul acum",
          steps: [
            "Apăsați „Pornește Importul Acum”.",
            "Urmăriți progresul în cardul „Importul Curent”. Importul întregului registru durează câteva minute.",
            "Dacă nu există un fișier nou, rezultatul este „Neschimbat”: registrul e deja la zi.",
          ],
        },
        {
          title: "Cum încărcați manual un fișier",
          steps: [
            "Descărcați fișierul .xlsx de pe pagina de date deschise ASP.",
            "Apăsați „Încarcă Fișierul Registrului” și alegeți fișierul.",
            "Apăsați „Pornește Importul” și urmăriți progresul în card.",
          ],
          note: "Așa se procedează când descărcarea automată de pe site-ul ASP nu merge.",
        },
      ],
      statuses: [
        { label: "În Așteptare", text: "Importul așteaptă să fie pornit de worker." },
        { label: "Verificare", text: "Se verifică pagina ASP pentru un fișier nou." },
        { label: "Descărcare", text: "Se descarcă fișierul registrului." },
        { label: "Citire", text: "Fișierul se citește și se verifică." },
        { label: "Salvare", text: "Companiile se salvează în CRM." },
        {
          label: "Finalizat",
          text: "Importul s-a încheiat; se vede câte companii sunt noi, modificate și eliminate.",
        },
        { label: "Neschimbat", text: "Nu există fișier nou, registrul e la zi." },
        { label: "Eșuat", text: "Importul a eșuat. Nu s-a modificat nimic, motivul este afișat." },
        { label: "Respins", text: "Fișierul nu a trecut o verificare. Nu s-a modificat nimic." },
      ],
      mistakes: [
        {
          problem: "Importul programat nu a rulat în primele zile ale lunii.",
          fix: "Între 1 și 3 ale lunii are loc închiderea facturării și importul programat se sare. Pornirea manuală merge în orice zi.",
        },
        {
          problem: "Fișierul încărcat este „Respins”.",
          fix: "Cel mai probabil nu este fișierul potrivit sau registrul nu e mai nou decât cel deja încărcat. Descărcați ultimul fișier de pe pagina ASP și încărcați-l din nou.",
        },
      ],
    },
    en: {
      title: "State Register",
      captions: [
        "State Register: the start buttons, the current or last import and the list of runs.",
        "The “Upload Register File” window for a file downloaded by hand from the ASP site.",
      ],
      purpose:
        "Here the CRM loads the ASP state company register, which feeds the Companies window. The import runs by itself every day on a schedule; here you can run it by hand, upload a file and see how each run ended.",
      access: [
        "The Global Admin and the Administrator see this window.",
        "Who started a run is shown by name only to those with access to the audit log; others see “an admin”.",
      ],
      screen: [
        {
          label: "Upload Register File",
          text: "Opens the window for an .xlsx file downloaded by hand from the ASP open-data page (up to 200 MB).",
        },
        {
          label: "Run Import Now",
          text: "Checks the ASP page and downloads the file only when a new one is published. While an import runs, both buttons are off.",
        },
        {
          label: "Current Import / Last Import",
          text: "Who requested the run and when, its phase, progress (downloaded or companies saved), the outcome, the reason of a failure, the register date and the elapsed time. While it runs, the page refreshes itself.",
        },
        {
          label: "Import runs",
          text: "Every run: Requested, Outcome, Started By, Register Of, Rows, New, Changed, Removed and Warnings.",
        },
        {
          label: "Upload window",
          text: "Choose the register file and press “Start Import”. The file gets the same checks as the scheduled import: sheets, headers, a newer register date and the row count.",
        },
      ],
      howTo: [
        {
          title: "How to update the register now",
          steps: [
            "Press “Run Import Now”.",
            "Follow the progress on the “Current Import” card. A whole-register import takes a few minutes.",
            "If there is no new file, the outcome is “Unchanged”: the register is already up to date.",
          ],
        },
        {
          title: "How to upload a file by hand",
          steps: [
            "Download the .xlsx file from the ASP open-data page.",
            "Press “Upload Register File” and choose the file.",
            "Press “Start Import” and follow the progress on the card.",
          ],
          note: "Do this when the automatic download from the ASP site doesn't work.",
        },
      ],
      statuses: [
        { label: "Queued", text: "The import waits for the worker to start it." },
        { label: "Checking", text: "The ASP page is checked for a new file." },
        { label: "Downloading", text: "The register file is downloading." },
        { label: "Reading", text: "The file is read and checked." },
        { label: "Saving", text: "The companies are saved into the CRM." },
        {
          label: "Done",
          text: "The import finished; it shows how many companies are new, changed and removed.",
        },
        { label: "Unchanged", text: "No new file: the register is up to date." },
        { label: "Failed", text: "The import failed. Nothing was changed; the reason is shown." },
        { label: "Rejected", text: "The file failed a check. Nothing was changed." },
      ],
      mistakes: [
        {
          problem: "The scheduled import didn't run in the first days of the month.",
          fix: "Days 1 to 3 are the billing close, and the scheduled import is skipped. A run by hand works on any day.",
        },
        {
          problem: "An uploaded file is “Rejected”.",
          fix: "Most likely it is the wrong file, or its register is not newer than the one already loaded. Download the latest file from the ASP page and upload it again.",
        },
      ],
    },
  },
};
