import type { HelpArticle } from "../engine/article";

/** Contract files (ADR-101): the Documents card of a contract and Register > Import > Contract files. */
export const contractFiles: HelpArticle = {
  id: "contract-files",
  section: "register",
  routes: ["/register/import/contract-files"],
  permissions: ["register.contract.files"],
  related: ["contracts", "clients", "elevators", "register-import"],
  screenshots: ["bulk", "card"],
  guides: [
    {
      id: "import-contract-files",
      howTo: 0,
      permissions: ["register.contract.files"],
      steps: [
        { textStep: 1, page: "/register/import/contract-files", target: "contract-files.choose" },
        { textStep: 3, page: "/register/import/contract-files", target: "contract-files.start" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Файлы договоров",
      captions: [
        "Импорт → Файлы договоров: выбор или перетаскивание файлов, затем предпросмотр.",
        "Карточка «Документы» на странице договора: файлы договора и оранжевое предупреждение, если файла нет.",
      ],
      purpose:
        "Здесь к договорам прикрепляются их файлы: подписанный экземпляр и другие версии. Можно загрузить сразу целую папку: CRM сама находит договор по номеру в начале имени файла. Пока у действующего договора на обслуживание нет файла, договор, его клиент и его лифты подсвечены оранжевым.",
      access: [
        "Вкладку «Файлы договоров» и кнопки добавления, отметки и удаления видят Бухгалтерия, Руководство, Администратор и Главный Администратор.",
        "Сами файлы видят и скачивают все офисные роли. Монтажники и техники файлы договоров не видят.",
        "Каждое добавление, отметка и удаление записывается в историю договора.",
      ],
      screen: [
        {
          label: "Выберите или перетащите файлы",
          text: "Имя каждого файла начинается с номера договора, затем « - »: «708 - APC Ismail 5.pdf». Вместо «/» пишите «_»: «526_2 - ....pdf» — это договор 526/2. PDF со словом «semnat» в имени станет подписанным экземпляром. После выбора CRM показывает, какой файл к какому договору пойдёт; ничего не загружается до подтверждения.",
        },
        {
          label: "Документы",
          text: "Карточка на странице договора. Подписанный экземпляр сверху с отметкой «Подписанный Экземпляр». PDF и фото открываются прямо в окне, Word скачивается. Звёздочка отмечает или снимает подписанный экземпляр (он может быть только один), корзина убирает файл. Оранжевое «Нет файла договора» видно, пока у действующего договора на обслуживание нет ни одного файла.",
        },
      ],
      howTo: [
        {
          title: "Как загрузить все договоры сразу",
          steps: [
            "Откройте «Импорт» и вкладку «Файлы договоров».",
            "Нажмите «Выберите или перетащите файлы», откройте папку с договорами, выделите все файлы (Ctrl+A) и нажмите «Открыть». Можно и перетащить файлы на карточку.",
            "Проверьте предпросмотр: «Будет прикреплён» — файл нашёл свой договор; «Нет такого договора» и «Нет номера в имени» — исправьте имя файла и выберите его ещё раз.",
            "Нажмите «Загрузить и прикрепить». Не закрывайте страницу, пока не появится итог: файлы загружаются по очереди.",
          ],
          note: "Если выбрать ту же папку ещё раз, уже прикреплённые файлы получат «Уже есть у договора» и не загрузятся второй раз.",
        },
        {
          title: "Как добавить файл к одному договору",
          steps: [
            "Откройте договор (из клиента или из лифта).",
            "В карточке «Документы» нажмите «Добавить файлы», выберите файлы и дождитесь, пока они загрузятся.",
            "Нажмите «Добавить». Чтобы сделать файл подписанным экземпляром, нажмите звёздочку в его строке.",
          ],
        },
        {
          title: "Как найти договоры без файла",
          steps: [
            "Откройте «Клиенты» или «Лифты».",
            "В фильтре «Файл Договора» выберите «Нет Файла Договора»: останутся только оранжевые строки.",
            "Значение «Нет в Актах: Уточнить» показывает договоры-черновики, которых нет в актах выполненных работ: по ним не делаются начисления, пока их не проверят.",
          ],
        },
      ],
      statuses: [
        { label: "Будет прикреплён", text: "Файл нашёл договор и загрузится после подтверждения." },
        {
          label: "Уже есть у договора",
          text: "Файл с таким именем уже прикреплён, он пропускается.",
        },
        { label: "Нет такого договора", text: "Номера из имени файла нет в CRM. Проверьте номер." },
        {
          label: "Этот номер у двух договоров",
          text: "Два договора в CRM отличаются только пробелами или регистром букв, поэтому файл не прикрепляется. Сначала исправьте один из номеров.",
        },
        { label: "Нет номера в имени", text: "Имя файла не начинается с номера договора." },
        { label: "Тот же файл дважды", text: "Файл выбран два раза; загрузится один." },
        {
          label: "Прикреплён / Ошибка",
          text: "Итог загрузки. Файлы с ошибкой можно выбрать ещё раз.",
        },
      ],
      mistakes: [
        {
          problem: "Старый файл Word .doc не загружается.",
          fix: "Откройте его в Word и сохраните как .docx или PDF. Принимаются PDF, .docx, JPG и PNG.",
        },
        {
          problem: "Договор 526/2 показан как «Нет такого договора».",
          fix: "В имени файла «/» нельзя: назовите файл «526_2 - ....pdf».",
        },
      ],
    },
    ro: {
      title: "Fișierele Contractelor",
      captions: [
        "Import → Fișiere contracte: alegerea sau tragerea fișierelor, apoi previzualizarea.",
        "Cardul Documente pe pagina contractului: fișierele contractului și avertismentul portocaliu când lipsește fișierul.",
      ],
      purpose:
        "Aici se atașează la contracte fișierele lor: exemplarul semnat și alte versiuni. Se poate încărca un dosar întreg odată: CRM găsește contractul după numărul de la începutul numelui fișierului. Cât timp un contract de deservire în vigoare nu are fișier, contractul, clientul și ascensoarele lui sunt marcate cu portocaliu.",
      access: [
        "Fila Fișiere contracte și butoanele de adăugare, marcare și ștergere le văd Contabilitatea, Conducerea, Administratorul și Administratorul Global.",
        "Fișierele le văd și le descarcă toate rolurile de birou. Montatorii și tehnicienii nu văd fișierele contractelor.",
        "Fiecare adăugare, marcare și ștergere se înregistrează în istoricul contractului.",
      ],
      screen: [
        {
          label: "Alegeți sau trageți fișiere",
          text: "Numele fiecărui fișier începe cu numărul contractului, apoi „ - ”: „708 - APC Ismail 5.pdf”. În loc de „/” scrieți „_”: „526_2 - ....pdf” este contractul 526/2. Un PDF cu „semnat” în nume devine exemplarul semnat. După alegere CRM arată la ce contract merge fiecare fișier; nimic nu se încarcă până la confirmare.",
        },
        {
          label: "Documente",
          text: "Cardul de pe pagina contractului. Exemplarul semnat este sus, cu eticheta „Exemplar Semnat”. PDF-urile și pozele se deschid în fereastră, Word se descarcă. Steluța marchează sau scoate exemplarul semnat (poate fi unul singur), coșul șterge fișierul. Mesajul portocaliu „Lipsește fișierul contractului” se vede cât timp contractul de deservire în vigoare nu are niciun fișier.",
        },
      ],
      howTo: [
        {
          title: "Cum încărcați toate contractele odată",
          steps: [
            "Deschideți Import și fila Fișiere contracte.",
            "Apăsați „Alegeți sau trageți fișiere”, deschideți dosarul cu contracte, selectați toate fișierele (Ctrl+A) și apăsați Deschide. Puteți și trage fișierele pe card.",
            "Verificați previzualizarea: „Se va atașa” înseamnă că fișierul și-a găsit contractul; „Nu există așa contract” și „Fără număr în nume”: corectați numele și alegeți fișierul din nou.",
            "Apăsați „Încărcați și atașați”. Nu închideți pagina până la rezultat: fișierele se încarcă pe rând.",
          ],
          note: "Dacă alegeți același dosar din nou, fișierele deja atașate apar „Deja la contract” și nu se încarcă a doua oară.",
        },
        {
          title: "Cum adăugați un fișier la un contract",
          steps: [
            "Deschideți contractul (din client sau din ascensor).",
            "În cardul Documente apăsați „Adăugați fișiere”, alegeți fișierele și așteptați să se încarce.",
            "Apăsați „Adăugați”. Ca un fișier să devină exemplarul semnat, apăsați steluța din rândul lui.",
          ],
        },
        {
          title: "Cum găsiți contractele fără fișier",
          steps: [
            "Deschideți Clienți sau Ascensoare.",
            "În filtrul „Fișier Contract” alegeți „Fără Fișier de Contract”: rămân doar rândurile portocalii.",
            "Valoarea „Nu e în Acte: de Verificat” arată contractele-ciornă care nu sunt în actele de lucrări: nu se facturează până nu sunt verificate.",
          ],
        },
      ],
      statuses: [
        {
          label: "Se va atașa",
          text: "Fișierul și-a găsit contractul și se încarcă după confirmare.",
        },
        {
          label: "Deja la contract",
          text: "Un fișier cu același nume este deja atașat; se omite.",
        },
        {
          label: "Nu există așa contract",
          text: "Numărul din numele fișierului nu este în CRM. Verificați numărul.",
        },
        {
          label: "Două contracte au acest număr",
          text: "Două contracte din CRM diferă doar prin spații sau litere mari, deci fișierul nu se atașează. Corectați întâi unul dintre numere.",
        },
        {
          label: "Fără număr în nume",
          text: "Numele fișierului nu începe cu numărul contractului.",
        },
        {
          label: "Același fișier de două ori",
          text: "Fișierul a fost ales de două ori; se încarcă o dată.",
        },
        {
          label: "Atașat / Eșuat",
          text: "Rezultatul încărcării. Fișierele eșuate pot fi alese din nou.",
        },
      ],
      mistakes: [
        {
          problem: "Un fișier vechi Word .doc nu se încarcă.",
          fix: "Deschideți-l în Word și salvați-l ca .docx sau PDF. Se acceptă PDF, .docx, JPG și PNG.",
        },
        {
          problem: "Contractul 526/2 apare „Nu există așa contract”.",
          fix: "În numele fișierului „/” nu se poate: numiți fișierul „526_2 - ....pdf”.",
        },
      ],
    },
    en: {
      title: "Contract Files",
      captions: [
        "Import → Contract files: choose or drop the files, then the preview.",
        "The Documents card on a contract page: its files, and the orange warning when there is none.",
      ],
      purpose:
        "Here contracts get their files: the signed copy and other versions. A whole folder can be loaded at once: the CRM finds each contract by the number at the start of the file name. While a live maintenance contract has no file, the contract, its client and its elevators are marked orange.",
      access: [
        "The Contract files tab and the add, mark and remove buttons are for Accounting, Management, Admin and the Global Admin.",
        "Every office role sees and downloads the files. Installers and technicians don't see contract files.",
        "Every add, mark and remove is recorded in the contract's history.",
      ],
      screen: [
        {
          label: "Choose or drop files",
          text: 'Each file name starts with the contract number, then " - ": "708 - APC Ismail 5.pdf". Write "_" for "/": "526_2 - ....pdf" is contract 526/2. A PDF with "semnat" in its name becomes the signed copy. After choosing, the CRM shows which contract each file goes to; nothing is uploaded before you confirm.',
        },
        {
          label: "Documents",
          text: 'The card on a contract page. The signed copy is on top, labelled "Signed Copy". PDFs and pictures open in place, Word files download. The star marks or unmarks the signed copy (there can be only one), the bin removes a file. The orange "Contract file missing" shows while a live maintenance contract has no file at all.',
        },
      ],
      howTo: [
        {
          title: "How to load all the contracts at once",
          steps: [
            "Open Import and the Contract files tab.",
            'Press "Choose or drop files", open the folder of contracts, select every file (Ctrl+A) and press Open. You can also drag the files onto the card.',
            'Check the preview: "Will attach" means the file found its contract; for "No such contract" and "No number in the name", fix the file name and choose it again.',
            'Press "Upload and attach". Keep the page open until the result shows: files upload one after another.',
          ],
          note: 'Choosing the same folder again shows the files already attached as "Already on the contract"; they are not uploaded twice.',
        },
        {
          title: "How to add a file to one contract",
          steps: [
            "Open the contract (from its client or elevator).",
            'In the Documents card press "Add files", choose the files and wait for them to upload.',
            'Press "Add". To make a file the signed copy, press the star on its row.',
          ],
        },
        {
          title: "How to find contracts without a file",
          steps: [
            "Open Clients or Elevators.",
            'In the "Contract File" filter pick "No Contract File": only the orange rows stay.',
            '"Not In Acts: Check" shows draft contracts that are not in the statements of works: they are never billed until someone checks them.',
          ],
        },
      ],
      statuses: [
        {
          label: "Will attach",
          text: "The file found its contract and uploads after you confirm.",
        },
        {
          label: "Already on the contract",
          text: "A file with this name is already attached; it is skipped.",
        },
        {
          label: "No such contract",
          text: "The number in the file name is not in the CRM. Check it.",
        },
        {
          label: "Two contracts have this number",
          text: "Two CRM contracts differ only in spaces or letter case, so the file is not attached. Correct one of the numbers first.",
        },
        {
          label: "No number in the name",
          text: "The file name doesn't start with a contract number.",
        },
        { label: "Same file twice", text: "The file was chosen twice; it uploads once." },
        {
          label: "Attached / Failed",
          text: "The upload's result. Failed files can be chosen again.",
        },
      ],
      mistakes: [
        {
          problem: "An old Word .doc file doesn't upload.",
          fix: "Open it in Word and save it as .docx or PDF. PDF, .docx, JPG and PNG are accepted.",
        },
        {
          problem: 'Contract 526/2 shows "No such contract".',
          fix: 'A file name can\'t hold "/": name the file "526_2 - ....pdf".',
        },
      ],
    },
  },
};
