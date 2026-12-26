import type { HelpArticle } from "../engine/article";

/** Administration > Settings > Tenders: what the daily read of MTender looks for (ADR-095). */
export const tenderSettings: HelpArticle = {
  id: "tender-settings",
  section: "projects",
  routes: ["/procurement/tenders/settings"],
  permissions: ["tenders.settings"],
  related: ["tenders"],
  screenshots: ["settings"],
  guides: [
    {
      id: "add-tender-rule",
      howTo: 0,
      permissions: ["tenders.settings"],
      steps: [
        { textStep: 0, page: "/procurement/tenders/settings", target: "tenders.rule-new" },
        { textStep: 1, page: "/procurement/tenders/settings", target: "tender-rule.kind" },
        { textStep: 1, page: "/procurement/tenders/settings", target: "tender-rule.value" },
        { textStep: 2, page: "/procurement/tenders/settings", target: "tender-rule.submit" },
      ],
    },
    {
      id: "switch-tender-rule",
      howTo: 1,
      permissions: ["tenders.settings"],
      steps: [
        { textStep: 1, page: "/procurement/tenders/settings", target: "tenders.rule-switch" },
      ],
    },
    {
      id: "add-bid-platform",
      howTo: 2,
      permissions: ["tenders.settings"],
      steps: [
        { textStep: 0, page: "/procurement/tenders/settings", target: "tenders.settings-edit" },
        { textStep: 1, page: "/procurement/tenders/settings", target: "tender-settings.platforms" },
        { textStep: 2, page: "/procurement/tenders/settings", target: "tender-settings.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Настройки тендеров",
      captions: [
        "Настройки тендеров: «Запустить сейчас», последнее чтение, период и площадки, правила поиска.",
      ],
      purpose:
        "Здесь задают, что CRM ищет при ежедневном чтении MTender: коды CPV и ключевые слова. Тут же видно, как прошло последнее чтение, и задаётся список площадок для формы участия.",
      access: [
        "Окно видят и меняют Администратор и Главный Администратор.",
        "Сами тендеры и решения по ним — в окне «Тендеры» у отдела закупок.",
      ],
      screen: [
        {
          label: "Запустить сейчас",
          text: "Начинает чтение MTender в течение минуты, не дожидаясь ежедневного. Неактивна, пока чтение идёт или если чтение выключено на сервере.",
        },
        {
          label: "Последнее чтение",
          text: "Последнее удачное чтение, когда оно завершилось и результат: сколько прочитано, подошло, новых, обновлено и ошибок. Если чтение не удалось, сверху видна ошибка.",
        },
        {
          label: "Период и площадки",
          text: "«Первое чтение назад на» — сколько дней назад смотрит первое чтение (до 365). «Площадки для подачи» — список для формы участия, на поиск он не влияет. Кнопка «Изменить» открывает оба поля.",
        },
        {
          label: "Добавить правило",
          text: "Новое правило: тип (Код CPV или Ключевое слово) и значение. Действует со следующего чтения.",
        },
        {
          label: "Строка правила",
          text: "Код или слово, тип и переключатель «Используется». Выключенное правило остаётся в списке, но не ищет.",
        },
      ],
      howTo: [
        {
          title: "Как добавить слово для поиска",
          steps: [
            "Нажмите «Добавить правило».",
            "Выберите «Ключевое слово» и введите слово на румынском или русском. Диакритика не важна, * в конце означает любое окончание (например, ascensor*).",
            "Сохраните и при желании нажмите «Запустить сейчас».",
          ],
        },
        {
          title: "Как временно отключить правило",
          steps: [
            "Найдите правило в таблице.",
            "Выключите переключатель «Используется». Включите его снова, когда понадобится.",
          ],
        },
        {
          title: "Как добавить площадку подачи",
          steps: [
            "Нажмите «Изменить» в карточке «Период и площадки».",
            "Допишите площадку в «Площадки для подачи», по одной в строке.",
            "Сохраните: она появится в форме «Заполнить участие».",
          ],
        },
      ],
      mistakes: [
        {
          problem: "«Запустить сейчас» неактивна и видно предупреждение про TENDER_FEED.",
          fix: "Чтение MTender выключено на этом сервере. Это настройка сервера, обратитесь к администратору системы.",
        },
        {
          problem: "Подходящий тендер не появился.",
          fix: "Проверьте, что есть включённое правило с его кодом CPV или словом из названия, и запустите чтение заново.",
        },
      ],
    },
    ro: {
      title: "Setări licitații",
      captions: [
        "Setările licitațiilor: „Rulează acum”, ultima citire, perioada și platformele, regulile de căutare.",
      ],
      purpose:
        "Aici se stabilește ce caută CRM-ul la citirea zilnică din MTender: coduri CPV și cuvinte cheie. Tot aici se vede cum a decurs ultima citire și se ține lista platformelor pentru formularul de participare.",
      access: [
        "Fereastra o văd și o schimbă Administratorul și Administratorul Global.",
        "Licitațiile și deciziile sunt în fereastra Licitații, la departamentul de achiziții.",
      ],
      screen: [
        {
          label: "Rulează acum",
          text: "Pornește citirea MTender într-un minut, fără să aștepte citirea zilnică. E inactiv cât timp o citire e în curs sau dacă citirea e oprită pe server.",
        },
        {
          label: "Ultima citire",
          text: "Ultima citire reușită, când s-a încheiat și rezultatul: câte citite, potrivite, noi, actualizate și eșuate. Dacă citirea a eșuat, eroarea apare deasupra.",
        },
        {
          label: "Perioadă și platforme",
          text: "„Prima citire în urmă” spune câte zile în urmă privește prima citire (până la 365). „Platforme de depunere” e lista pentru formularul de participare și nu influențează căutarea. Butonul „Editează” deschide ambele câmpuri.",
        },
        {
          label: "Adaugă regulă",
          text: "O regulă nouă: tipul (Cod CPV sau Cuvânt cheie) și valoarea. Se folosește de la următoarea citire.",
        },
        {
          label: "Rândul regulii",
          text: "Codul sau cuvântul, tipul și comutatorul „Folosită”. O regulă oprită rămâne în listă, dar nu mai caută.",
        },
      ],
      howTo: [
        {
          title: "Cum adăugați un cuvânt de căutare",
          steps: [
            "Apăsați „Adaugă regulă”.",
            "Alegeți „Cuvânt cheie” și scrieți cuvântul în română sau rusă. Diacriticele nu contează, * la sfârșit acceptă orice terminație (de exemplu, ascensor*).",
            "Salvați și, dacă doriți, apăsați „Rulează acum”.",
          ],
        },
        {
          title: "Cum opriți temporar o regulă",
          steps: [
            "Găsiți regula în tabel.",
            "Opriți comutatorul „Folosită”. Porniți-l din nou când e nevoie.",
          ],
        },
        {
          title: "Cum adăugați o platformă de depunere",
          steps: [
            "Apăsați „Editează” în cardul „Perioadă și platforme”.",
            "Adăugați platforma în „Platforme de depunere”, câte una pe rând.",
            "Salvați: apare în formularul „Completează participarea”.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "„Rulează acum” e inactiv și apare un avertisment despre TENDER_FEED.",
          fix: "Citirea MTender e oprită pe acest server. E o setare a serverului; adresați-vă administratorului de sistem.",
        },
        {
          problem: "O licitație potrivită nu a apărut.",
          fix: "Verificați că există o regulă pornită cu codul ei CPV sau cu un cuvânt din titlu și rulați din nou citirea.",
        },
      ],
    },
    en: {
      title: "Tender Settings",
      captions: [
        "Tender settings: Run Now, the last read, the look-back and platforms, and the search rules.",
      ],
      purpose:
        "What the CRM looks for in its daily read of MTender: CPV codes and keywords. It also shows how the last read went, and keeps the list of bid platforms for the participation form.",
      access: [
        "The Administrator and the Global Admin see and change it.",
        "The tenders themselves and the decisions are in the Tenders window, with procurement.",
      ],
      screen: [
        {
          label: "Run Now",
          text: "Starts a read of MTender within a minute, without waiting for the daily one. Disabled while a read is running or when reading is switched off on the server.",
        },
        {
          label: "Last Read",
          text: "The last successful read, when it finished and its result: read, matched, new, updated and failed. A failed read shows its error above.",
        },
        {
          label: "Look-back and Platforms",
          text: "“First Read Looks Back” is how many days back the first read goes (up to 365). “Bid Platforms” is the list for the participation form; it does not change the search. “Edit” opens both.",
        },
        {
          label: "Add Rule",
          text: "A new rule: its kind (CPV code or Keyword) and value. It is used from the next read.",
        },
        {
          label: "Rule row",
          text: "The code or word, its kind and the “In Use” switch. A switched-off rule stays listed but doesn't search.",
        },
      ],
      howTo: [
        {
          title: "How to add a search word",
          steps: [
            "Click “Add Rule”.",
            "Choose Keyword and type the word in Romanian or Russian. Diacritics don't matter; a * at the end matches any ending (for example ascensor*).",
            "Save, and click “Run Now” if you want results today.",
          ],
        },
        {
          title: "How to switch a rule off for a while",
          steps: [
            "Find the rule in the table.",
            "Turn off its “In Use” switch. Turn it on again when needed.",
          ],
        },
        {
          title: "How to add a bid platform",
          steps: [
            "Click “Edit” on the Look-back and Platforms card.",
            "Add the platform to “Bid Platforms”, one per line.",
            "Save: it appears in the “Fill In Participation” form.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "“Run Now” is disabled and a TENDER_FEED warning shows.",
          fix: "Reading MTender is switched off on this server. That is a server setting; ask the system administrator.",
        },
        {
          problem: "A matching tender did not appear.",
          fix: "Check that a switched-on rule has its CPV code or a word from its title, then run the read again.",
        },
      ],
    },
  },
};
