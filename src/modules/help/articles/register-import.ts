import type { HelpArticle } from "../engine/article";

/** Register > Import: the register from an Excel workbook, dry run then commit (M1 phase 10). */
export const registerImport: HelpArticle = {
  id: "register-import",
  section: "register",
  routes: ["/register/import", "/register/import/[id]"],
  permissions: ["register.import"],
  related: ["clients", "elevators", "contracts"],
  screenshots: ["upload", "recent", "detail"],
  guides: [
    {
      id: "import-register",
      howTo: 0,
      permissions: ["register.import"],
      steps: [
        { textStep: 1, page: "/register/import", target: "import.file" },
        { textStep: 1, page: "/register/import", target: "import.upload" },
        { textStep: 3, page: "/register/import/[id]", target: "import.commit" },
        { textStep: 3, page: "/register/import/[id]", target: "import.commit-yes" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Импорт из Excel",
      captions: [
        "Импорт из Excel: шаблон, загрузка книги и описание листов.",
        "Недавние импорты: дата, результат, строки и ошибки.",
        "Страница одного импорта: статус, что изменится и ошибки для исправления.",
      ],
      purpose:
        "Здесь клиенты, здания, лифты, договоры и тарифы загружаются в реестр из книги Excel. Каждый файл сначала проверяется без изменений в реестре, и вы видите, что изменится. В реестр всё записывается только после вашего подтверждения, и только если ошибок нет.",
      access: [
        "Окно видят Бухгалтерия, Администратор и Главный Администратор.",
        "Импорт выполняется с правами того, кто его запустил: строкам с договорами и тарифами нужны права на договоры и тарифы. Если какого-то права не хватает, не записывается ничего.",
      ],
      screen: [
        {
          label: "Скачать шаблон",
          text: "Книга Excel с листами Clienti, Cladiri, Ascensoare, Contracte и Unitati и нужными колонками.",
        },
        {
          label: "Загрузите книгу",
          text: "Выберите файл .xlsx до 10 МБ и нажмите «Загрузить и проверить». Откроется страница этого импорта.",
        },
        {
          label: "Как устроен шаблон",
          text: "Какие листы есть, по какой колонке сопоставляется каждая строка и какие колонки обязательны (со *).",
        },
        {
          label: "Недавние импорты",
          text: "Колонки Загружено, Результат, Строк и Ошибок. Нажмите на строку, чтобы открыть импорт.",
        },
        {
          label: "Заголовок импорта",
          text: "Дата загрузки, статус импорта и кнопки «Скачать исходный файл» и «Импортировать в реестр». Кнопка импорта активна, только когда файл проверен и ошибок нет.",
        },
        {
          label: "Что изменится / Что изменилось",
          text: "По каждому листу: сколько записей Новые, Изменённые, Без изменений и с Ошибками.",
        },
        {
          label: "Ошибки для исправления",
          text: "Лист, Строка, Ссылка, Результат и Проблема для каждой строки. Кнопки «Только ошибки» и «Все строки» переключают, какие строки видны.",
        },
      ],
      howTo: [
        {
          title: "Как загрузить реестр из Excel",
          steps: [
            "Нажмите «Скачать шаблон» и заполните нужные листы. Ненужные листы можно удалить.",
            "В блоке «Загрузите книгу» выберите файл и нажмите «Загрузить и проверить».",
            "Подождите, пока статус станет «Проверено»: страница обновляется сама.",
            "Посмотрите «Что изменится». Если ошибок нет, нажмите «Импортировать в реестр» и подтвердите.",
          ],
          note: "Каждое изменение записывается в историю записи, как будто его сделали в окне.",
        },
        {
          title: "Как исправить ошибки в файле",
          steps: [
            "Откройте импорт и посмотрите «Ошибки для исправления»: лист, номер строки, колонку и проблему.",
            "Исправьте эти строки в Excel.",
            "Загрузите файл заново: это будет новый импорт с новой проверкой.",
          ],
        },
        {
          title: "Как обновить уже загруженные данные",
          steps: [
            "Измените нужные ячейки в том же файле, не меняя ссылки (колонки external_ref и number).",
            "Загрузите файл снова: строки без изменений останутся «Без изменений», а изменённые ячейки обновят только свои записи.",
          ],
        },
      ],
      statuses: [
        { label: "В очереди", text: "Файл загружен и ждёт проверки." },
        {
          label: "Проверяется",
          text: "Файл читается и сравнивается с реестром; реестр не меняется.",
        },
        {
          label: "Проверено",
          text: "Проверка закончена. Если ошибок нет, файл можно импортировать.",
        },
        { label: "Импортируется", text: "Изменения записываются в реестр." },
        { label: "Импортировано", text: "Всё записано; видна дата импорта." },
        {
          label: "Ошибка",
          text: "Файл не удалось прочитать или проверить; причина написана на странице.",
        },
      ],
      mistakes: [
        {
          problem: "Кнопка «Импортировать в реестр» неактивна.",
          fix: "В файле есть ошибки или проверка ещё идёт. Исправьте строки из «Ошибки для исправления» и загрузите файл заново.",
        },
        {
          problem: "«Реестр изменился после проверки, поэтому ничего не импортировано».",
          fix: "Пока файл ждал, кто-то изменил реестр в окне. Посмотрите новые ошибки, исправьте файл и загрузите его заново.",
        },
        {
          problem: "Ошибка «Измените это в приложении, не импортом».",
          fix: "Это поле импорт не меняет у существующей записи. Измените его на странице клиента, лифта или договора.",
        },
      ],
    },
    ro: {
      title: "Import din Excel",
      captions: [
        "Import din Excel: șablonul, încărcarea registrului și descrierea foilor.",
        "Importuri recente: data, rezultatul, rândurile și erorile.",
        "Pagina unui import: starea, ce se va schimba și erorile de corectat.",
      ],
      purpose:
        "Aici clienții, clădirile, ascensoarele, contractele și tarifele se încarcă în registru dintr-un registru Excel. Fiecare fișier se verifică întâi fără să schimbe registrul, iar dvs. vedeți ce se va schimba. Totul se scrie în registru doar după confirmarea dvs. și doar dacă nu sunt erori.",
      access: [
        "Fereastra o văd Contabilitate, Administrator și Administrator Global.",
        "Importul se face cu drepturile celui care l-a pornit: rândurile cu contracte și tarife cer drepturi pe contracte și tarife. Dacă lipsește un drept, nu se scrie nimic.",
      ],
      screen: [
        {
          label: "Descarcă șablonul",
          text: "Registrul Excel cu foile Clienti, Cladiri, Ascensoare, Contracte și Unitati și coloanele necesare.",
        },
        {
          label: "Încărcați un registru",
          text: "Alegeți un fișier .xlsx de până la 10 MB și apăsați „Încarcă și verifică”. Se deschide pagina acestui import.",
        },
        {
          label: "Cum funcționează șablonul",
          text: "Ce foi există, după ce coloană se potrivește fiecare rând și ce coloane sunt obligatorii (cu *).",
        },
        {
          label: "Importuri recente",
          text: "Coloanele Încărcat, Rezultat, Rânduri și Erori. Apăsați pe un rând pentru a deschide importul.",
        },
        {
          label: "Antetul importului",
          text: "Data încărcării, starea importului și butoanele „Descarcă fișierul original” și „Importă în registru”. Butonul de import e activ doar când fișierul e verificat și nu are erori.",
        },
        {
          label: "Ce se va schimba / Ce s-a schimbat",
          text: "Pentru fiecare foaie: câte înregistrări sunt Noi, Modificate, Neschimbate și cu Erori.",
        },
        {
          label: "Erori de corectat",
          text: "Foaie, Rând, Referință, Rezultat și Problemă pentru fiecare rând. Butoanele „Doar erorile” și „Toate rândurile” schimbă ce rânduri se văd.",
        },
      ],
      howTo: [
        {
          title: "Cum încărcați registrul din Excel",
          steps: [
            "Apăsați „Descarcă șablonul” și completați foile necesare. Foile de care nu aveți nevoie pot fi șterse.",
            "În blocul „Încărcați un registru” alegeți fișierul și apăsați „Încarcă și verifică”.",
            "Așteptați până starea devine „Verificat”: pagina se actualizează singură.",
            "Citiți „Ce se va schimba”. Dacă nu sunt erori, apăsați „Importă în registru” și confirmați.",
          ],
          note: "Fiecare schimbare rămâne în istoricul înregistrării, ca și cum ar fi fost făcută în fereastră.",
        },
        {
          title: "Cum corectați erorile din fișier",
          steps: [
            "Deschideți importul și citiți „Erori de corectat”: foaia, numărul rândului, coloana și problema.",
            "Corectați aceste rânduri în Excel.",
            "Încărcați fișierul din nou: va fi un import nou, cu o verificare nouă.",
          ],
        },
        {
          title: "Cum actualizați datele deja încărcate",
          steps: [
            "Modificați celulele necesare în același fișier, fără să schimbați referințele (coloanele external_ref și number).",
            "Încărcați fișierul din nou: rândurile neschimbate rămân „Neschimbate”, iar celulele modificate actualizează doar înregistrările lor.",
          ],
        },
      ],
      statuses: [
        { label: "În așteptare", text: "Fișierul e încărcat și așteaptă verificarea." },
        {
          label: "Se verifică",
          text: "Fișierul se citește și se compară cu registrul; registrul nu se schimbă.",
        },
        {
          label: "Verificat",
          text: "Verificarea s-a terminat. Dacă nu sunt erori, fișierul poate fi importat.",
        },
        { label: "Se importă", text: "Schimbările se scriu în registru." },
        { label: "Importat", text: "Totul e scris; se vede data importului." },
        {
          label: "Eșuat",
          text: "Fișierul nu a putut fi citit sau verificat; motivul e scris pe pagină.",
        },
      ],
      mistakes: [
        {
          problem: "Butonul „Importă în registru” nu e activ.",
          fix: "Fișierul are erori sau verificarea încă merge. Corectați rândurile din „Erori de corectat” și încărcați fișierul din nou.",
        },
        {
          problem: "„Registrul s-a schimbat după verificare, așa că nu s-a importat nimic”.",
          fix: "Cât a așteptat fișierul, cineva a schimbat registrul în fereastră. Citiți erorile noi, corectați fișierul și încărcați-l din nou.",
        },
        {
          problem: "Eroarea „Modificați acest lucru în aplicație, nu prin import”.",
          fix: "Importul nu schimbă acest câmp la o înregistrare existentă. Schimbați-l pe pagina clientului, ascensorului sau contractului.",
        },
      ],
    },
    en: {
      title: "Import from Excel",
      captions: [
        "Import from Excel: the template, the workbook upload and how the sheets work.",
        "Recent imports: the date, the result, the rows and the errors.",
        "One import's page: its status, what will change and the errors to fix.",
      ],
      purpose:
        "Load clients, buildings, elevators, contracts and fees into the register from an Excel workbook. Every file is checked first without touching the register, and you see what will change. Nothing is written until you confirm, and only when there are no errors.",
      access: [
        "Accounting, the Administrator and the Global Admin see it.",
        "An import runs with the permissions of the person who started it: rows with contracts and fees need the rights to change contracts and fees. If one right is missing, nothing is written.",
      ],
      screen: [
        {
          label: "Download template",
          text: "A workbook with the Clienti, Cladiri, Ascensoare, Contracte and Unitati sheets and their columns.",
        },
        {
          label: "Upload a workbook",
          text: "Choose an .xlsx file of up to 10 MB and click “Upload and check”. The import's page opens.",
        },
        {
          label: "How the template works",
          text: "Which sheets exist, which column matches each row, and which columns are required (marked *).",
        },
        {
          label: "Recent imports",
          text: "The Uploaded, Result, Rows and Errors columns. Click a row to open the import.",
        },
        {
          label: "Import header",
          text: "The upload date, the import's status, and the “Download original file” and “Import into the register” buttons. The import button works only when the file is checked and has no errors.",
        },
        {
          label: "What will change / What changed",
          text: "For each sheet: how many records are New, Changed, Unchanged and with Errors.",
        },
        {
          label: "Errors to fix",
          text: "Sheet, Row, Reference, Result and Problem for each row. The “Only errors” and “All rows” buttons switch which rows show.",
        },
      ],
      howTo: [
        {
          title: "How to load the register from Excel",
          steps: [
            "Click “Download template” and fill in the sheets you need. Leave out the sheets you don't need.",
            "In “Upload a workbook”, choose the file and click “Upload and check”.",
            "Wait until the status is “Checked”: the page updates by itself.",
            "Read “What will change”. If there are no errors, click “Import into the register” and confirm.",
          ],
          note: "Every change is recorded in the record's history, as if it had been made in the window.",
        },
        {
          title: "How to fix errors in the file",
          steps: [
            "Open the import and read “Errors to fix”: the sheet, the row number, the column and the problem.",
            "Fix those rows in Excel.",
            "Upload the file again: it becomes a new import with a new check.",
          ],
        },
        {
          title: "How to update data you already loaded",
          steps: [
            "Change the cells you need in the same file without changing the references (the external_ref and number columns).",
            "Upload it again: rows with no change stay “Unchanged”, and a changed cell updates only its own record.",
          ],
        },
      ],
      statuses: [
        { label: "Queued", text: "The file is uploaded and waits for its check." },
        {
          label: "Checking",
          text: "The file is read and compared with the register; the register does not change.",
        },
        { label: "Checked", text: "The check is done. With no errors, the file can be imported." },
        { label: "Importing", text: "The changes are being written to the register." },
        { label: "Imported", text: "Everything is written; the import date shows." },
        {
          label: "Failed",
          text: "The file could not be read or checked; the reason is on the page.",
        },
      ],
      mistakes: [
        {
          problem: "“Import into the register” cannot be clicked.",
          fix: "The file has errors or the check is still running. Fix the rows listed in “Errors to fix” and upload the file again.",
        },
        {
          problem: "“The register changed after the check, so nothing was imported.”",
          fix: "Someone changed the register in a window while the file waited. Read the new errors, fix the file and upload it again.",
        },
        {
          problem: "The error “Change this in the app, not by import”.",
          fix: "The import does not change this field on an existing record. Change it on the client's, elevator's or contract's page.",
        },
      ],
    },
  },
};
