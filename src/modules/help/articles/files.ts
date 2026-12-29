import type { HelpArticle } from "../engine/article";

/** Overview > Files: a folder tree with My Files and Shared Files, and the open folder beside it (M9, ADR-070, ADR-111). */
export const files: HelpArticle = {
  id: "files",
  section: "overview",
  routes: ["/files", "/files/my", "/files/shared", "/files/links", "/files/bin"],
  permissions: ["files.private", "files.private.read_all", "files.shared", "files.manage"],
  related: ["mail", "home"],
  screenshots: ["my", "upload", "shared", "bin", "links"],
  guides: [
    {
      id: "upload-files",
      howTo: 0,
      permissions: ["files.private"],
      steps: [
        { textStep: 2, page: "/files/my", target: "files.upload" },
        { textStep: 2, page: "/files/my", target: "files.add" },
      ],
    },
    {
      id: "share-folder",
      howTo: 1,
      permissions: ["files.shared"],
      steps: [
        { textStep: 0, page: "/files/shared", target: "files.new-folder" },
        { textStep: 0, page: "/files/shared", target: "files-folder-name.name" },
        { textStep: 0, page: "/files/shared", target: "files-folder-name.submit" },
        { textStep: 1, page: "/files/shared", target: "files.list" },
        { textStep: 1, page: "/files/shared", target: "files.share" },
        { textStep: 2, page: "/files/shared", target: "files.person-add" },
      ],
    },
    {
      id: "restore-from-bin",
      howTo: 3,
      permissions: ["files.private"],
      steps: [{ textStep: 1, page: "/files/bin", target: "files.bin" }],
    },
    {
      id: "close-external-link",
      howTo: 5,
      permissions: ["files.link.create"],
      steps: [{ textStep: 1, page: "/files/links", target: "files.links" }],
    },
  ],
  text: {
    ru: {
      title: "Файлы: Мои Файлы и Общие Файлы",
      purpose:
        "Здесь хранятся рабочие документы, фото и видео в папках, как на обычном диске. Слева дерево папок, как в Windows: «Мои Файлы» — ваши личные папки, «Общие Файлы» — папки команды, к которым доступ дают по людям. Справа открытая папка.",
      access: [
        "«Мои Файлы» есть у каждого сотрудника. Коллеги их не видят. Главный Администратор может открыть и скачать ваши файлы, но не изменить, поэтому не храните там личное, не связанное с работой. То, что вы удалили, он не видит, а каждое его скачивание записывается.",
        "«Общие Файлы» есть у офисных ролей (у Техника и Монтажа их по умолчанию нет). Вы видите только те общие папки, к которым вам дали доступ.",
        "Доступ задаётся на верхней папке и действует на всё внутри: «Просмотр» — открывать и скачивать, «Редактирование» — ещё загружать, создавать папки и переименовывать, «Удаление» — ещё и удалять, «Управление» — ещё менять доступ, переименовывать и удалять саму верхнюю папку.",
        "Кто создал верхнюю общую папку, тот получает «Управление». Администратор и Главный Администратор управляют всеми общими папками.",
        "«Внешняя Ссылка» и «Мои Ссылки» по умолчанию есть у офисных ролей. Ссылку можно создать на свой файл или папку, а в «Общих Файлах» — там, где у вас «Управление».",
      ],
      screen: [
        {
          label: "Путь и название папки",
          text: "Крупно написано название открытой папки, перед ним путь: нажмите на папку в пути, чтобы вернуться выше. Кнопка «?» рядом открывает эту справку.",
        },
        {
          label: "Новая Папка",
          text: "Создаёт папку внутри открытой. В одной папке не может быть двух папок с одинаковым названием.",
        },
        {
          label: "Загрузить",
          text: "Открывает окно загрузки в открытую папку. На верхнем уровне «Общих Файлов» кнопки нет: файлы кладут только внутрь папки.",
        },
        {
          label: "Папки и файлы",
          text: "Сначала папки, потом файлы, с размером и датой. Фото, видео и PDF открываются прямо здесь, остальные файлы скачиваются. Скачать PDF можно через кнопку ⋮. Кнопка ⋮: у папки «Переименовать» и «Удалить», у файла «Скачать» и «Удалить» (в «Общих Файлах» — если доступ позволяет), а у того, кто может давать ссылки, ещё «Внешняя Ссылка». В «Общих Файлах» у верхних папок виден ваш доступ. Список сам обновляется каждые 10 секунд, пока страница открыта.",
        },
        {
          label: "Загрузить (окно)",
          text: "«Выбрать файлы» или перетащите их в окно, дождитесь загрузки и нажмите «Добавить в папку». Можно PDF, фото, видео, файлы Excel, Word и PowerPoint, до 50 файлов за раз.",
        },
        {
          label: "Дерево папок",
          text: "«Мои Файлы» и «Общие Файлы» с папками внутри. Стрелка разворачивает папку, название открывает её. На телефоне дерево открывает кнопка «Папки». У Главного Администратора здесь есть ещё «Файлы Сотрудников»: личные файлы каждого, у кого они есть, только для просмотра.",
        },
        {
          label: "Поиск, тип и вид",
          text: "«Найти в файлах» ищет папки и файлы по части названия сразу во всех местах, куда у вас есть доступ, и показывает, где они лежат (в «Файлах Сотрудников» поиска нет). Рядом можно оставить только документы, фото или видео и переключить список на плитки.",
        },
        {
          label: "Корзина",
          text: "Внизу дерева. Здесь 30 дней лежит то, что вы можете вернуть: удалённое вами из «Моих Файлов» и удалённое кем угодно из общих папок, где у вас есть «Удаление» или «Управление». Видно, откуда это, когда удалено (в общих папках и кем) и сколько дней осталось. Потом всё удаляется навсегда. Содержимое удалённой папки отдельно не показано: оно вернётся вместе с ней.",
        },
        {
          label: "Мои Ссылки",
          text: "Внизу дерева, над «Корзиной». Ссылки, которые вы дали людям вне компании: на что, для кого, до какой даты, работает ли и сколько раз скачивали. Закончившиеся видны ещё 30 дней. Администратор и Главный Администратор видят здесь и ссылки коллег на общие папки и файлы.",
        },
      ],
      howTo: [
        {
          title: "Как загрузить файлы",
          steps: [
            "Откройте нужную папку.",
            "Перетащите файлы с компьютера в любое место страницы или на строку папки, в которую их нужно положить.",
            "Перетащенные файлы загружаются и добавляются сами. Или нажмите «Загрузить», «Выбрать файлы» и затем «Добавить в папку».",
          ],
          note: "Пока файл проверяется, в строке написано «Файл проверяется…». Папку целиком перетащить нельзя: создайте её через «Новая Папка» и перетащите в неё файлы.",
        },
        {
          title: "Как поделиться общей папкой с коллегами",
          steps: [
            "В «Общих Файлах» нажмите «Новая Папка» и создайте верхнюю папку. Вы получите в ней «Управление».",
            "Откройте эту папку и нажмите «Доступ».",
            "Выберите человека, уровень доступа («Просмотр», «Редактирование», «Удаление» или «Управление») и нажмите «Добавить».",
            "Чтобы изменить доступ, выберите другой уровень у человека в списке; чтобы забрать, нажмите «Убрать доступ».",
          ],
          note: "У общей папки всегда должен остаться хотя бы один человек с «Управлением».",
        },
        {
          title: "Как переименовать или удалить",
          steps: [
            "Нажмите ⋮ у папки или файла.",
            "Выберите «Переименовать» (для папки) или «Удалить» и подтвердите.",
          ],
          note: "Папка удаляется вместе со всем, что в ней. Удалённое 30 дней лежит в «Корзине».",
        },
        {
          title: "Как восстановить удалённое",
          steps: [
            "Нажмите «Корзина» внизу дерева папок (на телефоне сначала «Папки»).",
            "Найдите папку или файл и нажмите «Восстановить».",
            "Если общую папку, где это лежало, тоже удалили, выберите другую общую папку и нажмите «Восстановить».",
          ],
          note: "Всё возвращается на прежнее место. Если той папки уже нет, то в ближайшую папку выше, а в «Моих Файлах» на верхний уровень. Если такое название папки уже занято, к нему добавится номер. Верхнюю общую папку и то, что лежало в удалённой, возвращает тот, у кого «Управление».",
        },
        {
          title: "Как отправить файл или папку человеку вне компании",
          steps: [
            "Нажмите ⋮ у файла или папки и выберите «Внешняя Ссылка».",
            "Напишите, для кого ссылка, выберите срок (от 1 до 90 дней) и нажмите «Создать Ссылку». Пароль уже придуман, его можно заменить своим, не короче 10 символов.",
            "Скопируйте ссылку и пароль: они показываются только один раз.",
            "Отправьте ссылку письмом или сообщением, а пароль отдельно, например по телефону.",
          ],
          note: "Получателю не нужна учётная запись, он может только скачивать. Ссылка на папку открывает всё, что в ней есть и что добавят позже. О первом скачивании придёт уведомление.",
        },
        {
          title: "Как закрыть внешнюю ссылку",
          steps: [
            "Нажмите «Мои Ссылки» внизу дерева папок (на телефоне сначала «Папки»).",
            "Найдите ссылку и нажмите «Закрыть», затем подтвердите.",
          ],
          note: "Ссылка сразу перестаёт открываться. Уже скачанные файлы остаются у получателя. Ссылка перестаёт работать и сама: когда вышел срок, файл удалён или у того, кто её создал, больше нет прав. Если файл восстановить из «Корзины» до конца срока, ссылка снова заработает, поэтому ненужную лучше закрыть.",
        },
      ],
      mistakes: [
        {
          problem: "Нет кнопки «Загрузить» в «Общих Файлах».",
          fix: "На верхнем уровне файлы класть нельзя: откройте папку или создайте новую. Если кнопки нет и внутри папки, у вас доступ только «Просмотр».",
        },
        {
          problem: "В меню ⋮ нет «Удалить».",
          fix: "У вас «Просмотр» или «Редактирование». Попросите того, у кого «Управление», дать вам «Удаление». Верхнюю общую папку удаляет только тот, у кого «Управление».",
        },
        {
          problem: "Коллега не видит общую папку.",
          fix: "Ему не дали доступ. Тот, у кого «Управление», открывает папку, нажимает «Доступ» и добавляет его.",
        },
        {
          problem: "В «Корзине» нет того, что удалили.",
          fix: "Прошло больше 30 дней, или в этой общей папке у вас нет «Удаления». Проверьте, не удалили ли файл вместе с папкой: тогда в «Корзине» видна только папка.",
        },
        {
          problem: "В меню ⋮ нет «Внешняя Ссылка».",
          fix: "В этой общей папке у вас нет «Управления», или ваша роль не даёт создавать ссылки. Попросите того, у кого «Управление», или администратора.",
        },
        {
          problem: "Получатель пишет, что ссылка не работает.",
          fix: "Посмотрите её в «Моих Ссылках»: срок истёк, её закрыли или после 20 неверных паролей она закрылась сама. Создайте новую. После 5 неверных паролей подряд нужно подождать 15 минут.",
        },
        {
          problem: "Потерян пароль или сама ссылка.",
          fix: "Посмотреть их снова нельзя. Закройте эту ссылку и создайте новую.",
        },
      ],
      captions: [
        "«Мои Файлы»: дерево папок, название, кнопки, поиск и список.",
        "Окно загрузки файлов в открытую папку.",
        "«Общие Файлы»: верхние папки команды с вашим доступом.",
        "«Корзина»: что можно вернуть, откуда оно и сколько дней осталось.",
        "«Мои Ссылки»: на что ссылка, для кого, до какой даты и сколько раз скачали.",
      ],
    },
    ro: {
      title: "Fișiere: Fișierele Mele și Fișiere Comune",
      purpose:
        "Aici păstrați documentele de lucru, fotografiile și video-urile în dosare, ca pe un disc obișnuit. În stânga este arborele de dosare, ca în Windows: „Fișierele Mele” sunt dosarele dvs. personale, iar „Fișiere Comune” sunt dosarele echipei, la care accesul se dă pe persoane. În dreapta este dosarul deschis.",
      access: [
        "„Fișierele Mele” le are fiecare angajat. Colegii nu le văd. Administratorul Global le poate deschide și descărca, dar nu le poate modifica, deci nu păstrați acolo lucruri personale, fără legătură cu serviciul. Ce ați șters nu vede, iar fiecare descărcare a lui se înregistrează.",
        "„Fișiere Comune” le au rolurile de birou (Tehnicianul și Montajul nu le au implicit). Vedeți doar dosarele comune la care vi s-a dat acces.",
        "Accesul se setează pe dosarul de sus și se aplică la tot ce e înăuntru: „Poate vedea” deschide și descarcă, „Poate edita” mai încarcă, creează dosare și redenumește, „Poate șterge” mai și șterge, „Poate gestiona” mai schimbă accesul și redenumește sau șterge dosarul de sus.",
        "Cine creează un dosar comun de sus primește „Poate gestiona”. Administratorul și Administratorul Global gestionează toate dosarele comune.",
        "„Link Extern” și „Linkurile Mele” le au implicit rolurile de birou. Puteți crea un link către fișierul sau dosarul dvs., iar în „Fișiere Comune” acolo unde aveți „Poate gestiona”.",
      ],
      screen: [
        {
          label: "Calea și numele dosarului",
          text: "Cu litere mari este numele dosarului deschis, iar înaintea lui calea: apăsați pe un dosar din cale pentru a urca înapoi. Butonul „?” de alături deschide acest ajutor.",
        },
        {
          label: "Dosar Nou",
          text: "Creează un dosar în cel deschis. Într-un dosar nu pot fi două dosare cu același nume.",
        },
        {
          label: "Încarcă",
          text: "Deschide fereastra de încărcare în dosarul deschis. La nivelul de sus al „Fișiere Comune” butonul lipsește: fișierele se pun doar într-un dosar.",
        },
        {
          label: "Dosare și fișiere",
          text: "Întâi dosarele, apoi fișierele, cu mărime și dată. Fotografiile, video-urile și PDF-urile se deschid aici, celelalte fișiere se descarcă. Un PDF se descarcă din butonul ⋮. Butonul ⋮: la dosar „Redenumește” și „Șterge”, la fișier „Descarcă” și „Șterge” (în „Fișiere Comune”, dacă accesul permite), iar la cine poate da linkuri și „Link Extern”. În „Fișiere Comune” dosarele de sus arată accesul dvs. Lista se actualizează singură la fiecare 10 secunde cât pagina e deschisă.",
        },
        {
          label: "Încarcă (fereastra)",
          text: "„Alegeți fișiere” sau trageți-le în fereastră, așteptați încărcarea și apăsați „Adaugă în dosar”. Se pot încărca PDF, fotografii, video, fișiere Excel, Word și PowerPoint, până la 50 de fișiere odată.",
        },
        {
          label: "Arborele de dosare",
          text: "„Fișierele Mele” și „Fișiere Comune” cu dosarele din ele. Săgeata desfășoară un dosar, numele îl deschide. Pe telefon arborele se deschide cu butonul „Dosare”. Administratorul Global are aici și „Fișierele Angajaților”: fișierele personale ale fiecăruia care are, doar pentru vizualizare.",
        },
        {
          label: "Căutare, tip și afișare",
          text: "„Căutați în fișiere” caută dosare și fișiere după o parte din nume în toate locurile la care aveți acces și arată unde se află (în „Fișierele Angajaților” nu există căutare). Alături puteți lăsa doar documentele, fotografiile sau video-urile și puteți trece de la listă la pictograme.",
        },
        {
          label: "Coș",
          text: "În partea de jos a arborelui. Aici rămâne 30 de zile ce puteți aduce înapoi: ce ați șters din „Fișierele Mele” și ce a șters oricine din dosarele comune unde aveți „Poate șterge” sau „Poate gestiona”. Se vede de unde este, când a fost șters (în dosarele comune și de cine) și câte zile au rămas. Apoi totul se șterge definitiv. Conținutul unui dosar șters nu apare separat: revine împreună cu el.",
        },
        {
          label: "Linkurile Mele",
          text: "În partea de jos a arborelui, deasupra „Coșului”. Linkurile date persoanelor din afara companiei: către ce, pentru cine, până când, dacă funcționează și de câte ori s-a descărcat. Cele încheiate se mai văd 30 de zile. Administratorul și Administratorul Global văd aici și linkurile colegilor către dosarele și fișierele comune.",
        },
      ],
      howTo: [
        {
          title: "Cum încărcați fișiere",
          steps: [
            "Deschideți dosarul dorit.",
            "Trageți fișierele din calculator oriunde pe pagină sau pe rândul dosarului în care trebuie puse.",
            "Fișierele trase se încarcă și se adaugă singure. Sau apăsați „Încarcă”, „Alegeți fișiere”, apoi „Adaugă în dosar”.",
          ],
          note: "Cât fișierul se verifică, rândul arată „Se verifică fișierul…”. Un dosar întreg nu se poate trage: creați-l cu „Dosar Nou” și trageți fișierele în el.",
        },
        {
          title: "Cum partajați un dosar comun cu colegii",
          steps: [
            "În „Fișiere Comune” apăsați „Dosar Nou” și creați un dosar de sus. Primiți „Poate gestiona” în el.",
            "Deschideți dosarul și apăsați „Partajează”.",
            "Alegeți persoana, nivelul de acces („Poate vedea”, „Poate edita”, „Poate șterge” sau „Poate gestiona”) și apăsați „Adaugă persoană”.",
            "Ca să schimbați accesul, alegeți alt nivel lângă persoană în listă; ca să-l luați, apăsați „Elimină accesul”.",
          ],
          note: "Un dosar comun trebuie să aibă mereu cel puțin o persoană cu „Poate gestiona”.",
        },
        {
          title: "Cum redenumiți sau ștergeți",
          steps: [
            "Apăsați ⋮ la dosar sau la fișier.",
            "Alegeți „Redenumește” (pentru dosar) sau „Șterge” și confirmați.",
          ],
          note: "Un dosar se șterge împreună cu tot ce conține. Ce ștergeți rămâne 30 de zile în „Coș”.",
        },
        {
          title: "Cum restabiliți ce s-a șters",
          steps: [
            "Apăsați „Coș” în partea de jos a arborelui de dosare (pe telefon întâi „Dosare”).",
            "Găsiți dosarul sau fișierul și apăsați „Restabilește”.",
            "Dacă și dosarul comun în care se afla a fost șters, alegeți alt dosar comun și apăsați „Restabilește”.",
          ],
          note: "Totul revine la locul lui. Dacă dosarul acela nu mai există, ajunge în cel mai apropiat dosar de deasupra, iar în „Fișierele Mele” la nivelul de sus. Dacă numele dosarului e deja ocupat, primește un număr. Un dosar comun de sus și ce era într-unul șters le restabilește cine are „Poate gestiona”.",
        },
        {
          title: "Cum trimiteți un fișier sau un dosar în afara companiei",
          steps: [
            "Apăsați ⋮ la fișier sau dosar și alegeți „Link Extern”.",
            "Scrieți pentru cine este, alegeți cât e valabil (de la 1 la 90 de zile) și apăsați „Creează Linkul”. Parola este deja propusă; o puteți înlocui cu alta, de cel puțin 10 caractere.",
            "Copiați linkul și parola: se arată o singură dată.",
            "Trimiteți linkul prin e-mail sau mesaj, iar parola separat, de exemplu prin telefon.",
          ],
          note: "Destinatarul nu are nevoie de cont și poate doar descărca. Linkul către un dosar deschide tot ce este în el și ce se adaugă mai târziu. La prima descărcare primiți o notificare.",
        },
        {
          title: "Cum închideți un link extern",
          steps: [
            "Apăsați „Linkurile Mele” în partea de jos a arborelui de dosare (pe telefon întâi „Dosare”).",
            "Găsiți linkul și apăsați „Închide”, apoi confirmați.",
          ],
          note: "Linkul nu se mai deschide imediat. Fișierele deja descărcate rămân la destinatar. Linkul se oprește și singur: când expiră, când fișierul e șters sau când cel care l-a creat nu mai are drepturi. Dacă fișierul este restabilit din „Coș” înainte de termen, linkul funcționează din nou, deci închideți ce nu mai trebuie.",
        },
      ],
      mistakes: [
        {
          problem: "Nu există butonul „Încarcă” în „Fișiere Comune”.",
          fix: "La nivelul de sus nu se pun fișiere: deschideți un dosar sau creați unul nou. Dacă butonul lipsește și în dosar, aveți doar „Poate vedea”.",
        },
        {
          problem: "În meniul ⋮ lipsește „Șterge”.",
          fix: "Aveți „Poate vedea” sau „Poate edita”. Cereți „Poate șterge” celui care are „Poate gestiona”. Un dosar comun de sus îl șterge doar cine are „Poate gestiona”.",
        },
        {
          problem: "Un coleg nu vede dosarul comun.",
          fix: "Nu i s-a dat acces. Cine are „Poate gestiona” deschide dosarul, apasă „Partajează” și îl adaugă.",
        },
        {
          problem: "În „Coș” lipsește ce s-a șters.",
          fix: "Au trecut mai mult de 30 de zile sau nu aveți „Poate șterge” în acel dosar comun. Verificați dacă fișierul nu a fost șters împreună cu dosarul: atunci în „Coș” apare doar dosarul.",
        },
        {
          problem: "În meniul ⋮ lipsește „Link Extern”.",
          fix: "Nu aveți „Poate gestiona” în acel dosar comun sau rolul dvs. nu permite linkuri. Cereți celui care are „Poate gestiona” sau administratorului.",
        },
        {
          problem: "Destinatarul spune că linkul nu funcționează.",
          fix: "Căutați-l în „Linkurile Mele”: a expirat, a fost închis sau s-a închis singur după 20 de parole greșite. Creați altul. După 5 parole greșite la rând trebuie așteptate 15 minute.",
        },
        {
          problem: "S-a pierdut parola sau linkul.",
          fix: "Nu se pot vedea din nou. Închideți linkul și creați altul.",
        },
      ],
      captions: [
        "„Fișierele Mele”: arborele de dosare, numele, butoanele, căutarea și lista.",
        "Fereastra de încărcare a fișierelor în dosarul deschis.",
        "„Fișiere Comune”: dosarele de sus ale echipei, cu accesul dvs.",
        "„Coș”: ce se poate restabili, de unde este și câte zile au rămas.",
        "„Linkurile Mele”: către ce este linkul, pentru cine, până când și de câte ori s-a descărcat.",
      ],
    },
    en: {
      title: "Files: My Files and Shared Files",
      purpose:
        "Here you keep work documents, photos and videos in folders, like on an ordinary drive. On the left is the folder tree, as in Windows: My Files are your own private folders; Shared Files are the team's folders, opened to people one by one. On the right is the open folder.",
      access: [
        "Every staff member has My Files. Colleagues don't see them. The Global Admin can open and download your files, but not change them, so don't keep personal things there that aren't about work. They don't see what you deleted, and each of their downloads is recorded.",
        "Office roles have Shared Files (Technician and Installation don't by default). You see only the shared folders you were given access to.",
        "Access is set on the top folder and holds for everything inside it: “Can view” opens and downloads, “Can edit” also uploads, makes folders and renames, “Can delete” also deletes, “Can manage” also changes who has access and renames or deletes the top folder itself.",
        "Whoever creates a shared top folder gets “Can manage” on it. The Administrator and the Global Admin manage every shared folder.",
        "Office roles have “External Link” and “My Links” by default. You can make a link to your own file or folder, and in Shared Files where you have “Can manage”.",
      ],
      screen: [
        {
          label: "Path and folder name",
          text: "The open folder's name is in large letters, with the path before it: press a folder in the path to go back up. The “?” button beside it opens this help.",
        },
        {
          label: "New Folder",
          text: "Makes a folder inside the open one. One folder can't hold two folders with the same name.",
        },
        {
          label: "Upload",
          text: "Opens the upload window for the open folder. At the top of Shared Files the button is missing: files go only inside a folder.",
        },
        {
          label: "Folders and files",
          text: "Folders first, then files, with size and date. Photos, videos and PDFs open right here; other files download. To download a PDF, use the ⋮ button. The ⋮ button: “Rename” and “Delete” for a folder, “Download” and “Delete” for a file (in Shared Files, if your access allows it), and “External Link” for those who may give links. In Shared Files the top folders show your access. The list refreshes itself every 10 seconds while the page is open.",
        },
        {
          label: "Upload (window)",
          text: "Press “Choose files” or drag them into the window, wait for the upload and press “Add to folder”. PDF, photos, videos, Excel, Word and PowerPoint files, up to 50 at a time.",
        },
        {
          label: "Folder tree",
          text: "My Files and Shared Files with the folders inside them. The arrow unfolds a folder, the name opens it. On a phone the “Folders” button opens the tree. The Global Admin also has “Employees' Files” here: the My Files of everyone who has any, for viewing only.",
        },
        {
          label: "Search, type and view",
          text: "“Find in files” looks for folders and files by part of their name in every place you have access to, and shows where they are (Employees' Files have no search). Beside it you can keep only documents, photos or videos, and switch the list to tiles.",
        },
        {
          label: "Bin",
          text: "At the bottom of the tree. What you may bring back stays here for 30 days: what you deleted from My Files, and what anyone deleted from shared folders where you have “Can delete” or “Can manage”. It shows where the item was, when it was deleted (in shared folders also by whom) and how many days are left. Then it is deleted for good. What was inside a deleted folder isn't listed separately: it comes back with the folder.",
        },
        {
          label: "My Links",
          text: "At the bottom of the tree, above the Bin. The links you gave to people outside the company: to what, for whom, until when, whether it works and how many times it was downloaded. Ended ones stay visible for 30 days. The Administrator and the Global Admin also see colleagues' links to shared folders and files here.",
        },
      ],
      howTo: [
        {
          title: "How to upload files",
          steps: [
            "Open the folder you need.",
            "Drag the files from your computer anywhere onto the page, or onto the row of the folder they belong in.",
            "Dragged files upload and are added by themselves. Or press “Upload”, “Choose files”, then “Add to folder”.",
          ],
          note: "While a file is checked, its row says “Checking the file…”. A whole folder can't be dropped: make it with “New Folder” and drop its files into it.",
        },
        {
          title: "How to share a folder with colleagues",
          steps: [
            "In Shared Files press “New Folder” and make a top folder. You get “Can manage” on it.",
            "Open the folder and press “Share”.",
            "Choose a person and an access level (“Can view”, “Can edit”, “Can delete” or “Can manage”), then press “Add person”.",
            "To change someone's access, pick another level next to their name; to take it away, press “Remove access”.",
          ],
          note: "A shared folder always keeps at least one person who can manage it.",
        },
        {
          title: "How to rename or delete",
          steps: [
            "Press ⋮ on the folder or file.",
            "Choose “Rename” (folders) or “Delete”, and confirm.",
          ],
          note: "A deleted folder takes everything inside it along. What you delete stays in the Bin for 30 days.",
        },
        {
          title: "How to restore what was deleted",
          steps: [
            "Press “Bin” at the bottom of the folder tree (on a phone, “Folders” first).",
            "Find the folder or file and press “Restore”.",
            "If the shared folder it was in was deleted too, choose another shared folder and press “Restore”.",
          ],
          note: "Everything goes back to its place. If that folder is gone, it goes to the nearest folder above, and in My Files to the top. If the folder's name is taken by now, it gets a number. A shared top folder, and what was in a deleted one, is restored by someone who can manage it.",
        },
        {
          title: "How to send a file or folder outside the company",
          steps: [
            "Press ⋮ on the file or folder and choose “External Link”.",
            "Write who it is for, choose how long it is valid (1 to 90 days) and press “Create Link”. A password is already filled in; you can type your own, at least 10 characters.",
            "Copy the link and the password: they are shown only once.",
            "Send the link by email or message, and the password separately, for example by phone.",
          ],
          note: "The recipient needs no account and can only download. A link to a folder opens everything in it, also what is added later. You get a notification at the first download.",
        },
        {
          title: "How to close an external link",
          steps: [
            "Press “My Links” at the bottom of the folder tree (on a phone, “Folders” first).",
            "Find the link and press “Close”, then confirm.",
          ],
          note: "The link stops opening at once. Files already downloaded stay with the recipient. A link also stops by itself: when it expires, when the file is deleted, or when the person who made it loses the rights. If the file is restored from the Bin before the end date, the link works again, so close the ones you no longer need.",
        },
      ],
      mistakes: [
        {
          problem: "There is no “Upload” button in Shared Files.",
          fix: "Files can't go at the top level: open a folder or make a new one. If the button is missing inside a folder too, you only have “Can view”.",
        },
        {
          problem: "The ⋮ menu has no “Delete”.",
          fix: "You have “Can view” or “Can edit”. Ask someone with “Can manage” to give you “Can delete”. Only someone with “Can manage” can delete a shared top folder.",
        },
        {
          problem: "A colleague can't see a shared folder.",
          fix: "They were not given access. Someone with “Can manage” opens the folder, presses “Share” and adds them.",
        },
        {
          problem: "Something deleted is not in the Bin.",
          fix: "More than 30 days have passed, or you don't have “Can delete” in that shared folder. Check whether the file was deleted together with its folder: then the Bin shows only the folder.",
        },
        {
          problem: "The ⋮ menu has no “External Link”.",
          fix: "You don't have “Can manage” in that shared folder, or your role doesn't allow links. Ask someone with “Can manage” or an administrator.",
        },
        {
          problem: "The recipient says the link doesn't work.",
          fix: "Look at it in My Links: it expired, was closed, or closed itself after 20 wrong passwords. Make a new one. After 5 wrong passwords in a row they must wait 15 minutes.",
        },
        {
          problem: "The password or the link is lost.",
          fix: "They can't be shown again. Close that link and make a new one.",
        },
      ],
      captions: [
        "My Files: the folder tree, the title, the buttons, the search and the list.",
        "The window that uploads files into the open folder.",
        "Shared Files: the team's top folders, with your access.",
        "Bin: what can be restored, where it was and how many days are left.",
        "My Links: what the link opens, for whom, until when and how many times it was downloaded.",
      ],
    },
  },
};
