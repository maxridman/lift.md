import type { HelpArticle } from "../engine/article";

/** Register > Register Changes: our clients' changes in the state register (ADR-062). */
export const registerChanges: HelpArticle = {
  id: "register-changes",
  section: "register",
  routes: ["/register/changes"],
  permissions: ["companydir.watch"],
  related: ["clients", "companies", "receivables"],
  screenshots: ["changes"],
  text: {
    ru: {
      title: "Изменения В Реестре",
      captions: ["Изменения В Реестре: поиск, фильтр «Изменение» и таблица изменений."],
      purpose:
        "Здесь видно, у каких наших клиентов в последних файлах госреестра изменились статус компании, руководители или учредители. Так вовремя замечают, что клиент ликвидируется, сменил директора или выбыл из реестра, прежде чем выставлять ему счета или подписывать документы.",
      access: [
        "Окно видят Бухгалтерия, Руководитель Обслуживания и Главный Администратор.",
        "Окно только для просмотра: данные клиента меняются на его странице кнопкой «Обновить Из Реестра».",
      ],
      screen: [
        {
          label: "Поиск по клиенту, компании или IDNO",
          text: "Ищет по названию клиента, названию компании в реестре, IDNO и новому значению.",
        },
        {
          label: "Изменение",
          text: "Оставляет только изменения выбранного вида: Статус, Выбыла из реестра, Руководители, Учредители. Можно выбрать несколько.",
        },
        {
          label: "Таблица изменений",
          text: "Колонки Реестр На (дата файла реестра), Клиент (ссылка на клиента), IDNO, Изменение, Было, Стало и Статус Сейчас. Сначала идут самые новые. Учитываются последние 8 файлов реестра.",
        },
      ],
      howTo: [
        {
          title: "Как проверить изменения после нового файла реестра",
          steps: [
            "Откройте окно: самые новые изменения стоят сверху.",
            "В фильтре «Изменение» выберите «Статус» и «Выбыла из реестра», чтобы сначала увидеть ликвидации.",
            "Нажмите на клиента, чтобы открыть его страницу и решить, что делать с договором и долгом.",
          ],
        },
        {
          title: "Как перенести новые данные в карточку клиента",
          steps: [
            "Нажмите на клиента в таблице.",
            "На его странице в блоке «Госреестр» нажмите «Обновить Из Реестра».",
            "Выберите, какие поля скопировать, и нажмите «Применить».",
          ],
        },
      ],
      mistakes: [
        {
          problem: "«Нет изменений у наших клиентов», хотя изменения точно были.",
          fix: "В окно попадают только клиенты с IDNO. Проверьте, что у клиента заполнен IDNO, и что администратор загрузил новый файл реестра.",
        },
      ],
    },
    ro: {
      title: "Schimbări În Registru",
      captions: ["Schimbări În Registru: căutarea, filtrul „Schimbare” și tabelul schimbărilor."],
      purpose:
        "Aici vedeți la care dintre clienții noștri s-au schimbat, în ultimele fișiere ale registrului de stat, starea companiei, conducătorii sau fondatorii. Așa observați la timp că un client intră în lichidare, și-a schimbat directorul sau a ieșit din registru, înainte de a-i factura sau de a semna acte.",
      access: [
        "Fereastra o văd Contabilitate, Șef Deservire și Administrator Global.",
        "Fereastra e doar pentru vizualizare: datele clientului se schimbă pe pagina lui, cu butonul „Actualizează Din Registru”.",
      ],
      screen: [
        {
          label: "Căutați după client, companie sau IDNO",
          text: "Caută după denumirea clientului, denumirea companiei în registru, IDNO și valoarea nouă.",
        },
        {
          label: "Schimbare",
          text: "Lasă doar schimbările de felul ales: Stare, A ieșit din registru, Conducători, Fondatori. Puteți alege mai multe.",
        },
        {
          label: "Tabelul schimbărilor",
          text: "Coloanele Registrul Din (data fișierului registrului), Client (link spre client), IDNO, Schimbare, Înainte, După și Starea Acum. Cele mai noi sunt primele. Se iau în calcul ultimele 8 fișiere ale registrului.",
        },
      ],
      howTo: [
        {
          title: "Cum verificați schimbările după un fișier nou al registrului",
          steps: [
            "Deschideți fereastra: cele mai noi schimbări sunt sus.",
            "În filtrul „Schimbare” alegeți „Stare” și „A ieșit din registru”, ca să vedeți întâi lichidările.",
            "Apăsați pe client pentru a-i deschide pagina și a decide ce faceți cu contractul și datoria.",
          ],
        },
        {
          title: "Cum treceți datele noi în fișa clientului",
          steps: [
            "Apăsați pe client în tabel.",
            "Pe pagina lui, în blocul „Registrul De Stat”, apăsați „Actualizează Din Registru”.",
            "Alegeți ce câmpuri se copiază și apăsați „Aplică”.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "„Nicio schimbare pentru clienții noștri”, deși sigur au fost schimbări.",
          fix: "În fereastră intră doar clienții cu IDNO. Verificați că clientul are IDNO completat și că administratorul a încărcat un fișier nou al registrului.",
        },
      ],
    },
    en: {
      title: "Register Changes",
      captions: ["Register Changes: the search, the Change filter and the table of changes."],
      purpose:
        "Shows which of our clients had their company status, leaders or founders changed in the latest state register files. You notice in time that a client is being liquidated, has a new director or has left the register, before you bill it or sign papers with it.",
      access: [
        "Accounting, the Head Of Servicing and the Global Admin see it.",
        "It is view-only: a client's details change on the client's page, with “Update From Register”.",
      ],
      screen: [
        {
          label: "Search by client, company or IDNO",
          text: "Finds a client's name, the company's name in the register, an IDNO or the new value.",
        },
        {
          label: "Change",
          text: "Keeps only changes of the chosen kind: Status, Left the register, Leaders, Founders. You can pick several.",
        },
        {
          label: "Table of changes",
          text: "The Register Of (the register file's date), Client (a link to the client), IDNO, Change, Before, After and Status Now columns. The newest come first. The last 8 register files count.",
        },
      ],
      howTo: [
        {
          title: "How to review the changes after a new register file",
          steps: [
            "Open the window: the newest changes are at the top.",
            "In the Change filter pick “Status” and “Left the register” to see liquidations first.",
            "Click the client to open its page and decide what to do about its contract and debt.",
          ],
        },
        {
          title: "How to copy the new details into the client",
          steps: [
            "Click the client in the table.",
            "On its page, in the State Register block, click “Update From Register”.",
            "Choose the fields to copy and click “Apply”.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "“No changes for our clients”, although there surely were changes.",
          fix: "Only clients with an IDNO are watched. Check that the client's IDNO is filled in and that an administrator has loaded a new register file.",
        },
      ],
    },
  },
};
