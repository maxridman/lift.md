import type { HelpArticle } from "../engine/article";

/** Settings > Printers: the Zebra label printers for QR stickers (ADR-072). */
export const printers: HelpArticle = {
  id: "printers",
  section: "administration",
  routes: ["/admin/printers"],
  permissions: ["printing.printers.manage"],
  related: ["elevators"],
  screenshots: ["printers"],
  guides: [
    {
      id: "add-printer",
      howTo: 0,
      permissions: ["printing.printers.manage"],
      steps: [
        { textStep: 1, page: "/admin/printers", target: "printers.new" },
        { textStep: 1, page: "/admin/printers", target: "add-printer.name" },
        { textStep: 1, page: "/admin/printers", target: "add-printer.serial" },
        { textStep: 1, page: "/admin/printers", target: "add-printer.submit" },
      ],
    },
    {
      id: "test-printer",
      howTo: 1,
      permissions: ["printing.printers.manage"],
      steps: [{ textStep: 0, page: "/admin/printers", target: "printers.test" }],
    },
  ],
  text: {
    ru: {
      title: "Принтеры",
      captions: ["Принтеры: кнопки добавления, карточки принтеров и последние задания печати."],
      purpose:
        "Здесь подключаются принтеры этикеток, которые печатают QR-наклейки для лифтов. Офисный Zebra сам подключается к CRM, а демо-принтер показывает, что напечатал бы настоящий, без оборудования.",
      access: [
        "Окно видят Главный Администратор и Администратор: они добавляют, проверяют и отключают принтеры.",
        "Отправлять наклейки на принтер («Отправить на QR-Принтер» в окне «Лифты») могут те, кто управляет QR-наклейками, например Руководитель Обслуживания.",
      ],
      screen: [
        {
          label: "Добавить Демо-Принтер",
          text: "Добавляет демо-принтер, чтобы попробовать печать наклеек без оборудования. Кнопки нет, если демо-принтер уже добавлен.",
        },
        {
          label: "Добавить Принтер",
          text: "Добавляет настоящий Zebra: Название и Серийный Номер с конфигурационной этикетки принтера.",
        },
        {
          label: "Карточка принтера",
          text: "Статус, тип (Zebra или Демо), Серийный Номер, Последняя Связь и проблема, если есть. Кнопки: «Тестовая Печать», «Новый Секрет» (только Zebra), «Отключить» или «Включить». У демо-принтера можно выбрать его состояние, например «Нет Этикеток», чтобы увидеть, как реагирует CRM.",
        },
        {
          label: "Последние задания печати",
          text: "Последние 20 заданий на любом принтере: статус, тестовая печать или число наклеек, принтер и время. Задание «В Очереди» можно отменить. У демо-принтера видны картинки напечатанных этикеток.",
        },
      ],
      howTo: [
        {
          title: "Как подключить офисный Zebra",
          steps: [
            "Удерживайте кнопку Feed на принтере, чтобы напечатать конфигурационную этикетку с серийным номером.",
            "Нажмите «Добавить Принтер», введите название и серийный номер и сохраните.",
            "CRM покажет секрет один раз. Скопируйте его.",
            "В приложении Zebra Printer Setup (или на веб-странице принтера) откройте Connectivity, Cloud Connect (Weblink), укажите адрес сервера из окна и вход: имя пользователя — серийный номер, пароль — секрет.",
            "Перезапустите принтер. В течение минуты в карточке появится «Подключён».",
          ],
        },
        {
          title: "Как проверить принтер",
          steps: [
            "Нажмите «Тестовая Печать» в карточке принтера.",
            "Следите за заданием в «Последние задания печати»: «Напечатано» значит, что всё в порядке.",
          ],
        },
        {
          title: "Если секрет потерян или принтер заменили",
          steps: [
            "Нажмите «Новый Секрет» и подтвердите. Старый секрет перестанет работать.",
            "Введите новый секрет в принтер так же, как при подключении.",
          ],
        },
      ],
      statuses: [
        { label: "Подключён", text: "Принтер на связи и может печатать." },
        {
          label: "Требует Внимания",
          text: "Принтер сообщил о проблеме: нет этикеток, нет ленты или открыта головка.",
        },
        { label: "Не Подключён", text: "Принтер не на связи." },
        { label: "В Очереди", text: "Задание ждёт принтер; его ещё можно отменить." },
        { label: "Печатается", text: "Принтер печатает задание." },
        { label: "Напечатано", text: "Наклейки напечатаны и отмечены как напечатанные." },
        { label: "Ошибка", text: "Задание не напечатано; причина указана под ним." },
        {
          label: "Проверьте Принтер",
          text: "Принтер перестал отвечать во время задания. Проверьте наклейки и при необходимости отправьте снова.",
        },
        { label: "Отменено", text: "Задание отменено до печати." },
      ],
      mistakes: [
        {
          problem: "Принтер «Не Подключён» после ввода секрета.",
          fix: "Проверьте адрес сервера и вход в настройках Weblink (имя пользователя — серийный номер) и перезапустите принтер. Если секрет потерян, выдайте «Новый Секрет».",
        },
        {
          problem: "Наклейки не уходят на отключённый принтер.",
          fix: "Отключённый принтер не получает наклеек. Нажмите «Включить» в его карточке.",
        },
      ],
    },
    ro: {
      title: "Imprimante",
      captions: [
        "Imprimante: butoanele de adăugare, cardurile imprimantelor și lucrările de tipărire recente.",
      ],
      purpose:
        "Aici se conectează imprimantele de etichete care tipăresc stickerele QR ale ascensoarelor. Zebra din birou se conectează singur la CRM, iar imprimanta demo arată ce ar tipări una reală, fără echipament.",
      access: [
        "Fereastra o văd Administratorul Global și Administratorul: ei adaugă, verifică și dezactivează imprimantele.",
        "Stickerele le trimit la imprimantă („Trimite la Imprimanta QR” din fereastra Ascensoare) cei care gestionează stickerele QR, de exemplu Șeful Deservire.",
      ],
      screen: [
        {
          label: "Adaugă Imprimantă Demo",
          text: "Adaugă o imprimantă demo, ca să încercați tipărirea stickerelor fără echipament. Butonul dispare după ce imprimanta demo a fost adăugată.",
        },
        {
          label: "Adaugă Imprimantă",
          text: "Adaugă un Zebra real: Denumire și Număr de Serie de pe eticheta de configurare a imprimantei.",
        },
        {
          label: "Cardul imprimantei",
          text: "Starea, tipul (Zebra sau Demo), Număr de Serie, Văzută Ultima Dată și problema, dacă există. Butoane: „Tipărire de Test”, „Secret Nou” (doar Zebra), „Dezactivează” sau „Activează”. La imprimanta demo puteți alege starea, de exemplu „Fără Etichete”, ca să vedeți cum reacționează CRM-ul.",
        },
        {
          label: "Lucrări de tipărire recente",
          text: "Ultimele 20 de lucrări pe orice imprimantă: starea, tipărire de test sau numărul de stickere, imprimanta și ora. O lucrare „În Așteptare” se poate anula. La imprimanta demo se văd imaginile etichetelor tipărite.",
        },
      ],
      howTo: [
        {
          title: "Cum conectați Zebra din birou",
          steps: [
            "Țineți apăsat butonul Feed al imprimantei ca să tipăriți eticheta de configurare cu numărul de serie.",
            "Apăsați „Adaugă Imprimantă”, introduceți denumirea și numărul de serie și salvați.",
            "CRM-ul arată secretul o singură dată. Copiați-l.",
            "În aplicația Zebra Printer Setup (sau pe pagina web a imprimantei) deschideți Connectivity, Cloud Connect (Weblink), setați adresa serverului din fereastră și autentificarea: utilizator numărul de serie, parola secretul.",
            "Reporniți imprimanta. În cel mult un minut cardul arată „Conectată”.",
          ],
        },
        {
          title: "Cum verificați o imprimantă",
          steps: [
            "Apăsați „Tipărire de Test” în cardul imprimantei.",
            "Urmăriți lucrarea în „Lucrări de tipărire recente”: „Tipărit” înseamnă că totul e în regulă.",
          ],
        },
        {
          title: "Dacă secretul s-a pierdut sau imprimanta a fost înlocuită",
          steps: [
            "Apăsați „Secret Nou” și confirmați. Secretul vechi nu mai funcționează.",
            "Introduceți noul secret în imprimantă, la fel ca la conectare.",
          ],
        },
      ],
      statuses: [
        { label: "Conectată", text: "Imprimanta e conectată și poate tipări." },
        {
          label: "Necesită Atenție",
          text: "Imprimanta a raportat o problemă: fără etichete, fără ribbon sau cap deschis.",
        },
        { label: "Deconectată", text: "Imprimanta nu e conectată." },
        { label: "În Așteptare", text: "Lucrarea așteaptă imprimanta; se mai poate anula." },
        { label: "Se Tipărește", text: "Imprimanta tipărește lucrarea." },
        { label: "Tipărit", text: "Stickerele au fost tipărite și marcate ca tipărite." },
        { label: "Eșuat", text: "Lucrarea nu s-a tipărit; motivul e scris sub ea." },
        {
          label: "Verificați Imprimanta",
          text: "Imprimanta nu a mai răspuns în timpul lucrării. Verificați stickerele și trimiteți din nou dacă e nevoie.",
        },
        { label: "Anulat", text: "Lucrarea a fost anulată înainte de tipărire." },
      ],
      mistakes: [
        {
          problem: "Imprimanta e „Deconectată” după introducerea secretului.",
          fix: "Verificați adresa serverului și autentificarea în setările Weblink (utilizator este numărul de serie) și reporniți imprimanta. Dacă secretul s-a pierdut, emiteți un „Secret Nou”.",
        },
        {
          problem: "Stickerele nu ajung la o imprimantă dezactivată.",
          fix: "O imprimantă dezactivată nu primește stickere. Apăsați „Activează” în cardul ei.",
        },
      ],
    },
    en: {
      title: "Printers",
      captions: ["Printers: the add buttons, the printer cards and the recent print jobs."],
      purpose:
        "Here you connect the label printers that print the elevators' QR stickers. The office Zebra connects to the CRM by itself, and the demo printer shows what a real one would print, without any hardware.",
      access: [
        "The Global Admin and the Administrator see this window: they add, test and disable printers.",
        "Those who manage QR stickers, such as the Head Of Servicing, send stickers to a printer (“Send to QR Printer” in the Elevators window).",
      ],
      screen: [
        {
          label: "Add Demo Printer",
          text: "Adds a demo printer to try sending stickers without hardware. The button is gone once a demo printer exists.",
        },
        {
          label: "Add Printer",
          text: "Adds a real Zebra: a Name and the Serial Number from the printer's configuration label.",
        },
        {
          label: "Printer card",
          text: "Status, kind (Zebra or Demo), Serial Number, Last Seen and the problem, if any. Buttons: “Test Print”, “New Secret” (Zebra only), “Disable” or “Enable”. The demo printer also lets you pick its state, such as “Out of Labels”, to see how the CRM reacts.",
        },
        {
          label: "Recent print jobs",
          text: "The last 20 jobs on any printer: status, test print or number of stickers, printer and time. A “Waiting” job can be cancelled. Demo printer jobs show pictures of the printed labels.",
        },
      ],
      howTo: [
        {
          title: "How to connect the office Zebra",
          steps: [
            "Hold the printer's Feed button to print the configuration label with the serial number.",
            "Press “Add Printer”, enter a name and the serial number, and save.",
            "The CRM shows the secret once. Copy it.",
            "In the Zebra Printer Setup app (or the printer's web page) open Connectivity, Cloud Connect (Weblink), set the server address shown in the window and the login: user name the serial number, password the secret.",
            "Restart the printer. Within a minute its card shows “Online”.",
          ],
        },
        {
          title: "How to test a printer",
          steps: [
            "Press “Test Print” on the printer's card.",
            "Watch the job in “Recent print jobs”: “Printed” means all is well.",
          ],
        },
        {
          title: "If the secret is lost or the printer was replaced",
          steps: [
            "Press “New Secret” and confirm. The old secret stops working.",
            "Type the new secret into the printer, as when connecting it.",
          ],
        },
      ],
      statuses: [
        { label: "Online", text: "The printer is connected and can print." },
        {
          label: "Needs Attention",
          text: "The printer reported a problem: out of labels, out of ribbon or head open.",
        },
        { label: "Offline", text: "The printer is not connected." },
        { label: "Waiting", text: "The job waits for the printer; it can still be cancelled." },
        { label: "Printing", text: "The printer is printing the job." },
        { label: "Printed", text: "The stickers were printed and marked as printed." },
        { label: "Failed", text: "The job didn't print; the reason is shown under it." },
        {
          label: "Check Printer",
          text: "The printer stopped answering during the job. Check the stickers and send again if needed.",
        },
        { label: "Cancelled", text: "The job was cancelled before printing." },
      ],
      mistakes: [
        {
          problem: "The printer stays “Offline” after typing in the secret.",
          fix: "Check the server address and login in the Weblink settings (the user name is the serial number) and restart the printer. If the secret is lost, issue a “New Secret”.",
        },
        {
          problem: "Stickers don't go to a disabled printer.",
          fix: "A disabled printer receives no stickers. Press “Enable” on its card.",
        },
      ],
    },
  },
};
