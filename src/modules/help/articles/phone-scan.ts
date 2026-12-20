import type { HelpArticle } from "../engine/article";

/**
 * Field > the phone page a QR sticker scan opens when it can't open an
 * elevator (/e/{token} sends here: replaced, unknown or forbidden).
 */
export const phoneScan: HelpArticle = {
  id: "phone-scan",
  section: "field",
  routes: ["/m/scan/[state]"],
  permissions: ["help.read"],
  related: ["phone", "elevators"],
  screenshots: ["unknown"],
  text: {
    ru: {
      title: "Сканирование наклейки",
      captions: [
        "Телефон после сканирования неизвестной наклейки: заголовок, пояснение и кнопки внизу.",
      ],
      purpose:
        "Когда вы сканируете QR-наклейку на лифте, телефон обычно сразу открывает страницу этого лифта. Эта страница появляется, только если лифт открыть нельзя: она объясняет почему и не показывает никаких данных лифта.",
      access: [
        "Её может увидеть любой сотрудник, отсканировавший наклейку.",
        "Без входа в CRM сканирование сначала открывает страницу входа, а после входа возвращает к наклейке.",
      ],
      screen: [
        {
          label: "Заголовок",
          text: "Что случилось: «Наклейка заменена», «Неизвестная наклейка» или «Нет доступа».",
        },
        { label: "Пояснение", text: "Короткий текст о том, что делать дальше." },
        {
          label: "Позвонить в офис / Главная",
          text: "«Позвонить в офис» набирает номер офиса (если он задан). «Главная» открывает главную страницу.",
        },
      ],
      howTo: [
        {
          title: "Что делать, если наклейка заменена",
          steps: [
            "Найдите на лифте новую наклейку и отсканируйте её.",
            "Если новой нет, сообщите в офис: нужно напечатать и наклеить новую.",
          ],
        },
        {
          title: "Что делать, если наклейка неизвестна или нет доступа",
          steps: [
            "Проверьте, что сканируете наклейку lift.md, а не чужой код.",
            "Если наклейка наша, нажмите «Позвонить в офис» или найдите лифт по коду на главной странице телефона.",
            "При «Нет доступа» попросите администратора открыть вам реестр лифтов.",
          ],
        },
      ],
      statuses: [
        {
          label: "Наклейка заменена",
          text: "Для этого лифта напечатана новая наклейка, старая больше не работает. Сканирование не записывается.",
        },
        { label: "Неизвестная наклейка", text: "Код не относится ни к одному лифту lift.md." },
        { label: "Нет доступа", text: "У вашей учётной записи нет доступа к реестру лифтов." },
      ],
      mistakes: [
        {
          problem: "Вместо лифта открывается страница входа.",
          fix: "Вы не вошли в CRM на этом телефоне. Войдите, и наклейка откроется сама.",
        },
      ],
    },
    ro: {
      title: "Scanarea stickerului",
      captions: [
        "Telefonul după scanarea unui sticker necunoscut: titlul, explicația și butoanele de jos.",
      ],
      purpose:
        "Când scanați stickerul QR de pe un ascensor, telefonul deschide de obicei direct pagina ascensorului. Această pagină apare doar dacă ascensorul nu se poate deschide: explică de ce și nu arată nicio dată despre ascensor.",
      access: [
        "O poate vedea orice angajat care a scanat un sticker.",
        "Fără autentificare în CRM, scanarea deschide întâi pagina de intrare, iar după intrare revine la sticker.",
      ],
      screen: [
        {
          label: "Titlul",
          text: "Ce s-a întâmplat: „Sticker înlocuit”, „Sticker necunoscut” sau „Fără acces”.",
        },
        { label: "Explicația", text: "Un text scurt despre ce faceți mai departe." },
        {
          label: "Sunați la birou / Pagina principală",
          text: "„Sunați la birou” formează numărul biroului (dacă e setat). „Pagina principală” deschide pagina de start.",
        },
      ],
      howTo: [
        {
          title: "Ce faceți dacă stickerul a fost înlocuit",
          steps: [
            "Căutați pe ascensor stickerul nou și scanați-l.",
            "Dacă nu există, anunțați biroul: trebuie tipărit și lipit unul nou.",
          ],
        },
        {
          title: "Ce faceți dacă stickerul e necunoscut sau nu aveți acces",
          steps: [
            "Verificați că scanați un sticker lift.md, nu un alt cod.",
            "Dacă stickerul e al nostru, apăsați „Sunați la birou” sau căutați ascensorul după cod pe pagina principală a telefonului.",
            "La „Fără acces” cereți administratorului acces la registrul ascensoarelor.",
          ],
        },
      ],
      statuses: [
        {
          label: "Sticker înlocuit",
          text: "Pentru acest ascensor s-a tipărit un sticker nou, cel vechi nu mai funcționează. Scanarea nu se înregistrează.",
        },
        { label: "Sticker necunoscut", text: "Codul nu aparține niciunui ascensor lift.md." },
        { label: "Fără acces", text: "Contul dvs. nu are acces la registrul ascensoarelor." },
      ],
      mistakes: [
        {
          problem: "În locul ascensorului se deschide pagina de intrare.",
          fix: "Nu sunteți autentificat în CRM pe acest telefon. Intrați, iar stickerul se deschide singur.",
        },
      ],
    },
    en: {
      title: "Sticker Scan",
      captions: [
        "The phone after scanning an unknown sticker: the title, the explanation and the bottom buttons.",
      ],
      purpose:
        "Scanning the QR sticker on an elevator normally opens that elevator's phone page at once. This page shows only when the elevator can't be opened: it says why, and shows no elevator data.",
      access: [
        "Any staff member who scans a sticker may see it.",
        "Without a sign-in, a scan first opens the sign-in page, then returns to the sticker.",
      ],
      screen: [
        {
          label: "Title",
          text: "What happened: “Sticker replaced”, “Unknown sticker” or “No access”.",
        },
        { label: "Explanation", text: "A short text on what to do next." },
        {
          label: "Call the office / Home",
          text: "“Call the office” dials the office (when its number is set). “Home” opens the start page.",
        },
      ],
      howTo: [
        {
          title: "What to do when the sticker was replaced",
          steps: [
            "Look for the new sticker on the elevator and scan it.",
            "If there is none, tell the office: a new one needs printing and sticking.",
          ],
        },
        {
          title: "What to do with an unknown sticker or no access",
          steps: [
            "Check that it is a lift.md sticker and not some other code.",
            "If it is ours, tap “Call the office”, or find the elevator by its code on the phone's home page.",
            "For “No access”, ask an administrator for access to the elevator register.",
          ],
        },
      ],
      statuses: [
        {
          label: "Sticker replaced",
          text: "A new sticker was printed for this elevator and the old one no longer works. The scan is not logged.",
        },
        { label: "Unknown sticker", text: "The code belongs to no lift.md elevator." },
        { label: "No access", text: "Your account can't see the elevator register." },
      ],
      mistakes: [
        {
          problem: "The sign-in page opens instead of the elevator.",
          fix: "You are not signed in to the CRM on this phone. Sign in, and the sticker opens by itself.",
        },
      ],
    },
  },
};
