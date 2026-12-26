import type { HelpArticle } from "../engine/article";

/** Settings > SMS: the sms.md account for sign-in codes and client SMS (Phase 5, ADR-069). */
export const sms: HelpArticle = {
  id: "sms",
  section: "administration",
  routes: ["/admin/sms"],
  permissions: ["admin.integrations.manage"],
  related: ["notification-templates", "profile", "users"],
  screenshots: ["account", "form"],
  guides: [
    {
      id: "connect-sms",
      howTo: 0,
      permissions: ["admin.integrations.manage"],
      steps: [
        { textStep: 1, page: "/admin/sms", target: "sms.edit" },
        { textStep: 2, page: "/admin/sms", target: "sms-settings.token" },
        { textStep: 2, page: "/admin/sms", target: "sms-settings.sender" },
        { textStep: 3, page: "/admin/sms", target: "sms-settings.submit" },
      ],
    },
    {
      id: "change-sms",
      howTo: 1,
      permissions: ["admin.integrations.manage"],
      steps: [
        { textStep: 0, page: "/admin/sms", target: "sms.edit" },
        { textStep: 1, page: "/admin/sms", target: "sms-settings.token" },
        { textStep: 2, page: "/admin/sms", target: "sms-settings.sender" },
        { textStep: 2, page: "/admin/sms", target: "sms-settings.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "SMS",
      captions: [
        "Окно SMS: учётная запись sms.md и кнопка добавления или изменения.",
        "Форма учётной записи: API-токен и имя отправителя.",
      ],
      purpose:
        "Здесь хранится учётная запись sms.md, через которую CRM отправляет SMS. Коды входа приходят на рабочую почту, а SMS служит запасным путём для тех, кто включил его в своём профиле. Через эту же учётную запись уходят SMS клиентам по шаблонам уведомлений. Пока учётной записи нет, коды входа приходят только на почту, а SMS клиентам не отправляются.",
      access: [
        "Окно видят Главный Администратор и Администратор.",
        "Токен после сохранения не показывается никому, даже им: его можно только заменить.",
      ],
      screen: [
        {
          label: "Добавить учётную запись / Изменить учётную запись",
          text: "Открывает форму. Пока учётной записи нет, кнопка называется «Добавить учётную запись».",
        },
        {
          label: "Учётная запись",
          text: "Имя отправителя, API-токен («Сохранён (скрыт)») и Последнее изменение. Если учётной записи нет, здесь написано, что коды входа идут только на почту.",
        },
        {
          label: "Форма учётной записи",
          text: "API-токен из sms.md (Настройки, API) и Имя отправителя, зарегистрированное у операторов: до 11 латинских букв или цифр, например LIFTMD.",
        },
      ],
      howTo: [
        {
          title: "Как подключить sms.md",
          steps: [
            "В кабинете sms.md откройте Настройки, API и скопируйте API-токен.",
            "Нажмите «Добавить учётную запись».",
            "Вставьте токен и укажите имя отправителя точно так, как оно зарегистрировано в sms.md.",
            "Сохраните. Теперь сотрудники, которые подтвердили телефон и нажали «Разрешить SMS» в своём профиле, могут получить код входа по SMS.",
          ],
        },
        {
          title: "Как сменить токен или имя отправителя",
          steps: [
            "Нажмите «Изменить учётную запись».",
            "Введите новый токен или оставьте поле пустым, чтобы сохранить текущий.",
            "Измените имя отправителя, если нужно, и сохраните.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "SMS не приходят, хотя учётная запись сохранена.",
          fix: "Проверьте, что имя отправителя совпадает с зарегистрированным в sms.md, а токен действующий. Новый токен введите через «Изменить учётную запись».",
        },
        {
          problem: "Код входа пришёл на почту, а не по SMS.",
          fix: "Так и задумано: код всегда сначала идёт на почту. По SMS он приходит, только если на странице кода нажать «Нет кода на почте? Отправить по SMS», и только тем, кто подтвердил телефон и включил «Разрешить SMS» в профиле. Кроме того, по SMS уходит не больше 10 кодов в час на человека; дальше коды идут на почту.",
        },
      ],
    },
    ro: {
      title: "SMS",
      captions: [
        "Fereastra SMS: contul sms.md și butonul de adăugare sau schimbare.",
        "Formularul contului: tokenul API și numele expeditorului.",
      ],
      purpose:
        "Aici se păstrează contul sms.md prin care CRM-ul trimite SMS-uri. Codurile de conectare vin pe e-mailul de serviciu, iar SMS-ul este o cale de rezervă pentru cei care au permis-o în profilul lor. Prin același cont pleacă și SMS-urile către clienți după șabloanele de notificare. Până la adăugarea contului, codurile de conectare vin doar pe e-mail, iar SMS-urile către clienți nu se trimit.",
      access: [
        "Fereastra o văd Administratorul Global și Administratorul.",
        "După salvare tokenul nu mai este arătat nimănui, nici lor: poate fi doar înlocuit.",
      ],
      screen: [
        {
          label: "Adaugă cont / Schimbă contul",
          text: "Deschide formularul. Cât timp nu există cont, butonul se numește „Adaugă cont”.",
        },
        {
          label: "Contul",
          text: "Nume expeditor, Token API („Salvat (ascuns)”) și Ultima modificare. Dacă nu există cont, aici scrie că codurile de conectare merg doar pe e-mail.",
        },
        {
          label: "Formularul contului",
          text: "Tokenul API din sms.md (Setări, API) și Numele expeditorului înregistrat la operatori: până la 11 litere latine sau cifre, de exemplu LIFTMD.",
        },
      ],
      howTo: [
        {
          title: "Cum conectați sms.md",
          steps: [
            "În contul sms.md deschideți Setări, API și copiați tokenul API.",
            "Apăsați „Adaugă cont”.",
            "Lipiți tokenul și scrieți numele expeditorului exact cum e înregistrat la sms.md.",
            "Salvați. De acum angajații care și-au confirmat telefonul și au apăsat „Permite SMS de rezervă” în profil pot primi codul de conectare prin SMS.",
          ],
        },
        {
          title: "Cum schimbați tokenul sau numele expeditorului",
          steps: [
            "Apăsați „Schimbă contul”.",
            "Introduceți tokenul nou sau lăsați câmpul gol ca să păstrați tokenul salvat.",
            "Schimbați numele expeditorului dacă e nevoie și salvați.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "SMS-urile nu ajung, deși contul e salvat.",
          fix: "Verificați că numele expeditorului e cel înregistrat la sms.md și că tokenul e valabil. Un token nou se introduce prin „Schimbă contul”.",
        },
        {
          problem: "Codul de conectare a venit pe e-mail, nu prin SMS.",
          fix: "Așa este gândit: codul pleacă întâi pe e-mail. Prin SMS vine doar dacă pe pagina codului apăsați „Nu a venit codul pe e-mail? Trimite prin SMS”, și doar celor care și-au confirmat telefonul și au pornit „Permite SMS de rezervă” în profil. În plus, prin SMS pleacă cel mult 10 coduri pe oră pentru o persoană; după aceea codurile merg pe e-mail.",
        },
      ],
    },
    en: {
      title: "SMS",
      captions: [
        "The SMS window: the sms.md account and the add or change button.",
        "The account form: the API token and the sender name.",
      ],
      purpose:
        "This holds the sms.md account the CRM sends SMS through. Sign-in codes come to the work email, and SMS is a backup for those who allowed it on their profile. Client SMS sent from notification templates go through the same account. Until the account is added, sign-in codes go by email only and client SMS can't be sent.",
      access: [
        "The Global Admin and the Administrator see this window.",
        "Once saved, the token is never shown to anyone, them included: it can only be replaced.",
      ],
      screen: [
        {
          label: "Add account / Change account",
          text: "Opens the form. While there is no account, the button reads “Add account”.",
        },
        {
          label: "Account",
          text: "Sender name, API token (“Stored (hidden)”) and Last changed. Without an account it says sign-in codes go by email only.",
        },
        {
          label: "Account form",
          text: "The API token from sms.md (Settings, API) and the Sender name registered with the operators: up to 11 Latin letters or digits, such as LIFTMD.",
        },
      ],
      howTo: [
        {
          title: "How to connect sms.md",
          steps: [
            "In your sms.md account open Settings, API and copy the API token.",
            "Press “Add account”.",
            "Paste the token and enter the sender name exactly as registered with sms.md.",
            "Save. Staff who confirmed their phone and pressed “Allow SMS backup” on their profile can now get a sign-in code by SMS.",
          ],
        },
        {
          title: "How to change the token or the sender name",
          steps: [
            "Press “Change account”.",
            "Enter the new token, or leave the field empty to keep the stored one.",
            "Change the sender name if needed and save.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "No SMS arrive, although the account is saved.",
          fix: "Check that the sender name matches the one registered with sms.md and that the token is valid. Enter a new token through “Change account”.",
        },
        {
          problem: "A sign-in code came by email, not by SMS.",
          fix: "That is by design: a code always goes by email first. It comes by SMS only when “No email code? Send it by SMS” is pressed on the code page, and only for those who confirmed their phone and turned on “Allow SMS backup” on their profile. Also, at most 10 codes an hour go by SMS to one person; after that they go by email.",
        },
      ],
    },
  },
};
