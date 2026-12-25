import type { HelpArticle } from "../engine/article";

/** Overview > Mail: the user's Gmail and the shared inboxes in the CRM (M9, ADR-065). */
export const mail: HelpArticle = {
  id: "mail",
  section: "overview",
  routes: ["/mail", "/mail/threads/[id]", "/mail/compose", "/mail/accounts"],
  permissions: ["mail.connect", "mail.inbox.read"],
  related: ["files", "email-signatures", "clients", "notifications"],
  screenshots: ["inbox", "accounts"],
  text: {
    ru: {
      title: "Почта",
      purpose:
        "Здесь вы читаете почту своего ящика lift.md в Gmail и общих ящиков, например office@lift.md, отвечаете на письма и пишете новые, не выходя из CRM. Письма от клиентов помечаются названием клиента, чтобы сразу было видно, о ком переписка.",
      access: [
        "Подключить свой ящик могут офисные роли (у Техника и Монтажа почты по умолчанию нет).",
        "Свой ящик видите только вы. Даже Главный Администратор не может его открыть.",
        "Общий ящик видят только его участники. Участников добавляют Администратор или Главный Администратор в окне «Общие Ящики» (раздел администрирования).",
        "Отвечать, писать, отмечать прочитанным, переносить в архив и в корзину может хозяин ящика, а в общем ящике — участник, которому это разрешено. Остальные участники только читают.",
      ],
      screen: [
        {
          label: "Почтовые Аккаунты",
          text: "Кнопка (шестерёнка) ведёт на страницу подключения вашего ящика.",
        },
        {
          label: "Список переписок",
          text: "Слева выбор ящика («Мой Ящик» или общий) кнопка «Написать Письмо» и папки «Входящие», «Отправленные», «Архив», «Корзина». Сверху поиск по отправителю, адресу или теме. Ниже по строке на переписку: отправитель, клиент, тема, начало письма и дата. Непрочитанные выделены жирным. Стрелки «Раньше» и «Новее» листают по 50 переписок. Пока ящик не подключён, здесь кнопка «Подключить Gmail».",
        },
        {
          label: "Мой Ящик",
          text: "Ваш ящик: адрес, статус и время последней синхронизации. Если с ящиком проблема, здесь написано, что сделать.",
        },
        {
          label: "Подключить Gmail / Отключить",
          text: "«Подключить Gmail» открывает Google: войдите с учётной записью lift.md и разрешите доступ к Gmail. У подключённого ящика здесь «Приостановить», «Возобновить», «Подключить Снова» и «Отключить».",
        },
        {
          label: "Общие Ящики",
          text: "Общие ящики, в которых вы состоите. Их письма открываются в окне «Почта» через выбор ящика.",
        },
      ],
      howTo: [
        {
          title: "Как подключить свой ящик",
          steps: [
            "Откройте «Почта» и нажмите «Почтовые Аккаунты».",
            "Нажмите «Подключить Gmail».",
            "В окне Google выберите свой адрес lift.md и разрешите доступ к Gmail.",
            "Вас вернёт в CRM. Через несколько секунд обновите страницу: статус станет «Активен».",
          ],
          note: "После подключения CRM загружает письма за последние 90 дней, а потом проверяет новые примерно раз в минуту.",
        },
        {
          title: "Как разобрать переписку",
          steps: [
            "В списке нажмите на строку переписки. Она откроется и сама отметится прочитанной.",
            "Письма идут от старых к новым. Вложения перечислены под письмом, а под перепиской кнопки ответа.",
            "Вверху нажмите «В Архив», «В Корзину» или «Отметить Непрочитанным». Из корзины переписку возвращает «Восстановить».",
            "Стрелка «Назад к почте» возвращает к списку.",
          ],
          note: "Архив, корзина и прочитанное меняются и в самом Gmail.",
        },
        {
          title: "Как открыть вложение",
          steps: [
            "Под письмом нажмите на имя файла. В первый раз CRM берёт его из Gmail, это занимает несколько секунд.",
            "PDF, фото и видео открываются прямо в окне. Остальные файлы, например Word и Excel, скачиваются.",
            "Чтобы сохранить файл в CRM, нажмите значок папки рядом с ним и выберите папку в «Файлах».",
          ],
          note: "Файлы-программы заблокированы, их открыть нельзя.",
        },
        {
          title: "Как ответить или переслать письмо",
          steps: [
            "Под перепиской нажмите «Ответить», «Ответить Всем» или «Переслать». У более ранних писем такие же значки рядом с датой.",
            "Проверьте адреса, напишите текст. При пересылке отметьте, какие вложения отправить.",
            "Если нужно, нажмите «Добавить файлы» и выберите фото, видео или документы.",
            "Нажмите «Отправить». Подпись и прежний текст письма добавятся сами.",
          ],
          note: "Пока письмо уходит, под перепиской стоит «Отправляется». Отправленное письмо есть и в Gmail, в папке «Отправленные».",
        },
        {
          title: "Как написать новое письмо",
          steps: [
            "В «Почте» выберите ящик и нажмите «Написать Письмо».",
            "Если у вас несколько ящиков, выберите «Отправить С Адреса».",
            "Укажите адреса через запятую, тему и текст, приложите файлы.",
            "Нажмите «Отправить».",
          ],
          note: "Черновики не сохраняются: если уйти со страницы, текст пропадёт.",
        },
      ],
      statuses: [
        {
          label: "Подключается",
          text: "Google дал доступ, ящик подключается. Обновите страницу через несколько секунд.",
        },
        { label: "Активен", text: "Почта синхронизируется." },
        {
          label: "Приостановлен",
          text: "Синхронизация остановлена. «Возобновить» запускает её снова.",
        },
        {
          label: "Требует внимания",
          text: "Google отказал или связь прервалась. Причина написана на карточке; обычно помогает «Подключить Снова».",
        },
        { label: "Отключён", text: "CRM больше не читает ящик. Письма остались в Gmail." },
        {
          label: "Не Отправлено",
          text: "Письмо не ушло, причина написана рядом. «Отправить Снова» повторяет отправку, «Удалить» убирает письмо.",
        },
      ],
      mistakes: [
        {
          problem: "Пишет «Вы вошли в Google под другим аккаунтом».",
          fix: "Нажмите «Подключить Снова» и в Google выберите именно свой адрес lift.md.",
        },
        {
          problem: "Пишет, что файлы слишком большие.",
          fix: "Вместе вложения могут занимать до 18 МБ. Большие файлы положите в «Файлы» или отправьте частями.",
        },
        {
          problem: "Картинки в письме не видны.",
          fix: "Картинки из интернета скрыты, чтобы отправитель не узнал, что вы открыли письмо. Нажмите «Показать Картинки», если доверяете отправителю.",
        },
        {
          problem: "У клиента в строке написано «(тот же домен)».",
          fix: "Клиент угадан только по домену адреса, а не по точному адресу. Проверьте, что письмо действительно от этого клиента.",
        },
      ],
      captions: [
        "«Почта»: кнопка «Почтовые Аккаунты» и список переписок (здесь ящик ещё не подключён).",
        "«Почтовые Аккаунты»: ваш ящик и общие ящики.",
      ],
    },
    ro: {
      title: "E-mail",
      purpose:
        "Aici citiți e-mailurile din cutia dvs. lift.md din Gmail și din cutiile comune, de exemplu office@lift.md, răspundeți și scrieți mesaje noi, fără să ieșiți din CRM. Mesajele de la clienți sunt marcate cu numele clientului, ca să vedeți imediat despre cine e vorba.",
      access: [
        "Rolurile de birou își pot conecta propria cutie poștală (Tehnicianul și Montajul nu au e-mail implicit).",
        "Cutia dvs. o vedeți doar dvs. Nici Administratorul Global nu o poate deschide.",
        "O cutie comună o văd doar membrii ei. Membrii îi adaugă Administratorul sau Administratorul Global în fereastra „Cutii Poștale Comune” (secțiunea de administrare).",
        "Răspunsurile, mesajele noi, marcarea ca citit, arhivarea și mutarea în coș le poate face proprietarul cutiei, iar într-o cutie comună membrul care are voie. Ceilalți membri doar citesc.",
      ],
      screen: [
        {
          label: "Conturi de E-mail",
          text: "Butonul (rotița) duce la pagina de conectare a cutiei dvs.",
        },
        {
          label: "Lista conversațiilor",
          text: "În stânga alegeți cutia („Cutia Mea Poștală” sau una comună) butonul „Mesaj Nou” și dosarele „Primite”, „Trimise”, „Arhivă”, „Coș”. Sus, căutarea după expeditor, adresă sau subiect. Mai jos câte un rând pe conversație: expeditor, client, subiect, începutul mesajului și data. Cele necitite sunt îngroșate. Săgețile „Mai vechi” și „Mai noi” răsfoiesc câte 50 de conversații. Cât cutia nu e conectată, aici este butonul „Conectează Gmail”.",
        },
        {
          label: "Cutia Mea Poștală",
          text: "Cutia dvs.: adresa, starea și ora ultimei sincronizări. Dacă e o problemă, aici scrie ce trebuie făcut.",
        },
        {
          label: "Conectează Gmail / Deconectează",
          text: "„Conectează Gmail” deschide Google: autentificați-vă cu contul lift.md și permiteți accesul la Gmail. La o cutie conectată aici sunt „Pauză Sincronizare”, „Reia Sincronizarea”, „Conectează din Nou” și „Deconectează”.",
        },
        {
          label: "Cutii Poștale Comune",
          text: "Cutiile comune din care faceți parte. Mesajele lor se deschid în fereastra „E-mail”, alegând cutia.",
        },
      ],
      howTo: [
        {
          title: "Cum vă conectați cutia poștală",
          steps: [
            "Deschideți „E-mail” și apăsați „Conturi de E-mail”.",
            "Apăsați „Conectează Gmail”.",
            "În fereastra Google alegeți adresa dvs. lift.md și permiteți accesul la Gmail.",
            "Reveniți în CRM. După câteva secunde reîmprospătați pagina: starea devine „Activă”.",
          ],
          note: "După conectare CRM-ul încarcă mesajele din ultimele 90 de zile, apoi verifică mesajele noi cam o dată pe minut.",
        },
        {
          title: "Cum lucrați cu o conversație",
          steps: [
            "În listă apăsați pe rândul conversației. Se deschide și se marchează singură ca citită.",
            "Mesajele sunt de la cele vechi la cele noi. Atașamentele sunt enumerate sub mesaj, iar butoanele de răspuns sub conversație.",
            "Sus apăsați „Arhivează”, „Mută în Coș” sau „Marchează Necitit”. Din coș o readuce „Restabilește”.",
            "Săgeata „Înapoi la e-mail” vă întoarce la listă.",
          ],
          note: "Arhiva, coșul și starea citit se schimbă și în Gmail.",
        },
        {
          title: "Cum deschideți un atașament",
          steps: [
            "Sub mesaj apăsați pe numele fișierului. Prima dată CRM-ul îl ia din Gmail, ceea ce durează câteva secunde.",
            "PDF-urile, fotografiile și videoclipurile se deschid direct în fereastră. Celelalte fișiere, de exemplu Word și Excel, se descarcă.",
            "Ca să păstrați fișierul în CRM, apăsați pictograma de dosar de lângă el și alegeți dosarul din „Fișiere”.",
          ],
          note: "Fișierele-program sunt blocate și nu pot fi deschise.",
        },
        {
          title: "Cum răspundeți sau redirecționați un mesaj",
          steps: [
            "Sub conversație apăsați „Răspunde”, „Răspunde Tuturor” sau „Redirecționează”. Mesajele mai vechi au aceleași pictograme lângă dată.",
            "Verificați adresele și scrieți textul. La redirecționare bifați atașamentele de trimis.",
            "Dacă e nevoie, apăsați „Adaugă fișiere” și alegeți fotografii, video sau documente.",
            "Apăsați „Trimite”. Semnătura și textul mesajului anterior se adaugă singure.",
          ],
          note: "Cât mesajul pleacă, sub conversație scrie „Se Trimite”. Mesajul trimis apare și în Gmail, în dosarul „Trimise”.",
        },
        {
          title: "Cum scrieți un mesaj nou",
          steps: [
            "În „E-mail” alegeți cutia și apăsați „Mesaj Nou”.",
            "Dacă aveți mai multe cutii, alegeți „Trimite De La”.",
            "Scrieți adresele separate prin virgulă, subiectul și textul, atașați fișiere.",
            "Apăsați „Trimite”.",
          ],
          note: "Ciornele nu se păstrează: dacă părăsiți pagina, textul se pierde.",
        },
      ],
      statuses: [
        {
          label: "Se conectează",
          text: "Google a dat acces, cutia se conectează. Reîmprospătați pagina peste câteva secunde.",
        },
        { label: "Activă", text: "E-mailurile se sincronizează." },
        {
          label: "Pe pauză",
          text: "Sincronizarea e oprită. „Reia Sincronizarea” o pornește din nou.",
        },
        {
          label: "Necesită atenție",
          text: "Google a refuzat sau legătura s-a întrerupt. Motivul e scris pe card; de obicei ajută „Conectează din Nou”.",
        },
        { label: "Deconectată", text: "CRM-ul nu mai citește cutia. Mesajele rămân în Gmail." },
        {
          label: "Netrimis",
          text: "Mesajul nu a plecat, motivul e scris alături. „Trimite Din Nou” repetă trimiterea, „Șterge” scoate mesajul.",
        },
      ],
      mistakes: [
        {
          problem: "Scrie „V-ați autentificat la Google cu alt cont”.",
          fix: "Apăsați „Conectează din Nou” și alegeți în Google exact adresa dvs. lift.md.",
        },
        {
          problem: "Scrie că fișierele sunt prea mari.",
          fix: "Împreună atașamentele pot avea până la 18 MB. Fișierele mari puneți-le în „Fișiere” sau trimiteți-le pe rând.",
        },
        {
          problem: "Imaginile din mesaj nu se văd.",
          fix: "Imaginile de pe internet sunt ascunse, ca expeditorul să nu vadă că ați deschis mesajul. Apăsați „Arată Imaginile” dacă aveți încredere în expeditor.",
        },
        {
          problem: "Lângă client scrie „(același domeniu)”.",
          fix: "Clientul a fost găsit doar după domeniul adresei, nu după adresa exactă. Verificați că mesajul e chiar de la acest client.",
        },
      ],
      captions: [
        "„E-mail”: butonul „Conturi de E-mail” și lista conversațiilor (aici cutia nu e încă conectată).",
        "„Conturi de E-mail”: cutia dvs. și cutiile comune.",
      ],
    },
    en: {
      title: "Mail",
      purpose:
        "Here you read the mail of your lift.md Gmail mailbox and of shared inboxes such as office@lift.md, answer it and write new messages without leaving the CRM. Mail from clients carries the client's name, so you see at once who a conversation is about.",
      access: [
        "Office roles can connect their own mailbox (Technician and Installation have no mail by default).",
        "Only you see your own mailbox. Not even the Global Admin can open it.",
        "A shared inbox is seen only by its members. The Administrator or the Global Admin adds members in the Shared Inboxes window (under administration).",
        "Answering, writing, marking read, archiving and moving to trash is for the mailbox's owner, and in a shared inbox for members allowed to work in it. Other members only read.",
      ],
      screen: [
        {
          label: "Mail Accounts",
          text: "The button (a cog) opens the page where you connect your mailbox.",
        },
        {
          label: "Conversation list",
          text: "On the left, pick the mailbox (“My Mailbox” or a shared one) press “New Message” or pick a folder: “Inbox”, “Sent”, “Archive”, “Trash”. On top, search by sender, address or subject. Below, one row per conversation: sender, client, subject, the start of the message and the date. Unread ones are bold. The “Older” and “Newer” arrows page through 50 at a time. Until a mailbox is connected, the “Connect My Gmail” button is here.",
        },
        {
          label: "My Mailbox",
          text: "Your mailbox: address, status and when it last synced. If something is wrong, it says here what to do.",
        },
        {
          label: "Connect My Gmail / Disconnect",
          text: "“Connect My Gmail” opens Google: sign in with your lift.md account and allow access to Gmail. A connected mailbox has “Pause Sync”, “Resume Sync”, “Connect Again” and “Disconnect” here.",
        },
        {
          label: "Shared Inboxes",
          text: "The shared inboxes you are a member of. Their mail opens in the Mail window when you pick the mailbox.",
        },
      ],
      howTo: [
        {
          title: "How to connect your mailbox",
          steps: [
            "Open Mail and press “Mail Accounts”.",
            "Press “Connect My Gmail”.",
            "On Google's screen choose your lift.md address and allow access to Gmail.",
            "You come back to the CRM. After a few seconds refresh the page: the status turns “Active”.",
          ],
          note: "Once connected, the CRM loads the last 90 days of mail, then checks for new mail about once a minute.",
        },
        {
          title: "How to work through a conversation",
          steps: [
            "Press the conversation's row in the list. It opens and is marked read by itself.",
            "Messages run oldest first. Attachments are listed under each message, and the answer buttons under the conversation.",
            "At the top press “Archive”, “Move to Trash” or “Mark Unread”. “Restore” brings a conversation back from the trash.",
            "The “Back to mail” arrow returns to the list.",
          ],
          note: "Archive, trash and read change in Gmail itself too.",
        },
        {
          title: "How to open an attachment",
          steps: [
            "Press the file's name under the message. The first time the CRM gets it from Gmail, which takes a few seconds.",
            "PDFs, photos and videos open right in the window. Other files, such as Word and Excel, download.",
            "To keep a file in the CRM, press the folder icon next to it and pick a folder in Files.",
          ],
          note: "Program files are blocked and can't be opened.",
        },
        {
          title: "How to reply or forward",
          steps: [
            "Under the conversation press “Reply”, “Reply All” or “Forward”. Earlier messages have the same icons next to their date.",
            "Check the addresses and write the text. When forwarding, tick the attachments to send.",
            "If needed, press “Add files” and pick photos, videos or documents.",
            "Press “Send”. The signature and the earlier text are added by themselves.",
          ],
          note: "While it goes out, “Sending” stands under the conversation. The sent message is in Gmail's Sent folder too.",
        },
        {
          title: "How to write a new message",
          steps: [
            "In Mail pick the mailbox and press “New Message”.",
            "If you have several mailboxes, choose “Send From”.",
            "Enter the addresses separated by commas, the subject and the text, and attach files.",
            "Press “Send”.",
          ],
          note: "Drafts are not kept: if you leave the page, the text is lost.",
        },
      ],
      statuses: [
        {
          label: "Connecting",
          text: "Google gave access and the mailbox is being connected. Refresh the page in a few seconds.",
        },
        { label: "Active", text: "Mail is syncing." },
        { label: "Paused", text: "Syncing is stopped. “Resume Sync” starts it again." },
        {
          label: "Needs Attention",
          text: "Google refused or the connection broke. The reason is on the card; “Connect Again” usually fixes it.",
        },
        {
          label: "Disconnected",
          text: "The CRM no longer reads the mailbox. The mail stays in Gmail.",
        },
        {
          label: "Not Sent",
          text: "The message did not go out; the reason stands next to it. “Send Again” repeats the sending, “Discard” removes the message.",
        },
      ],
      mistakes: [
        {
          problem: "It says “You signed in to Google with a different account”.",
          fix: "Press “Connect Again” and choose exactly your lift.md address on Google's screen.",
        },
        {
          problem: "It says the files are too large.",
          fix: "Attachments may be up to 18 MB together. Put large files in Files or send them in parts.",
        },
        {
          problem: "Pictures in a message don't show.",
          fix: "Pictures from the internet are hidden so the sender can't see that you opened the message. Press “Show Images” if you trust the sender.",
        },
        {
          problem: "The client's name says “(same domain)”.",
          fix: "The client was matched only by the address's domain, not by the exact address. Check that the mail really is from this client.",
        },
      ],
      captions: [
        "Mail: the Mail Accounts button and the conversation list (here no mailbox is connected yet).",
        "Mail Accounts: your mailbox and your shared inboxes.",
      ],
    },
  },
};
