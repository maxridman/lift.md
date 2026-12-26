import type { HelpArticle } from "../engine/article";

/** Administration > Settings > System > Backups: the nightly off-site dumps (ADR-096). */
export const backups: HelpArticle = {
  id: "backups",
  section: "administration",
  routes: ["/admin/backups"],
  permissions: ["backups.download"],
  related: ["admin-audit", "admin-settings"],
  screenshots: ["page"],
  guides: [
    {
      id: "download-backup",
      howTo: 1,
      permissions: ["backups.download"],
      steps: [{ textStep: 0, page: "/admin/backups", target: "table.admin-backups", look: true }],
    },
  ],
  text: {
    ru: {
      title: "Бэкапы",
      captions: ["Бэкапы: состояние архива, пояснение и список копий."],
      purpose:
        "Каждую ночь база данных CRM копируется в зашифрованном виде во внешний архив, туда же копируются файлы и фото. Это окно показывает, есть ли свежая копия, и даёт скачать любую из них. Восстановление базы делается по отдельной инструкции, не с этой страницы.",
      access: [
        "По умолчанию окно видит только Главный Администратор: право «Скачивание бэкапов базы данных» не входит ни в одну другую роль. Его можно выдать отдельному человеку на его странице в «Пользователях». Открывается из «Настройки», группа «Система».",
        "Каждое скачивание записывается в «Аудит», и все, у кого есть это право, получают об этом уведомление.",
      ],
      screen: [
        {
          label: "Состояние архива",
          text: "Зелёное «Ночной бэкап на месте.» — всё в порядке. Красное предупреждение — за последние 26 часов бэкапа не было (видно время последнего) или архив сейчас не прочитался. Жёлтое — архив в этой среде ещё не подключён.",
        },
        {
          label: "Пояснение",
          text: "Каждый файл зашифрован и открывается только ключом, который хранится вне CRM. Скачанный файл без этого ключа прочитать нельзя.",
        },
        {
          label: "Список копий",
          text: "Колонки Создан, Размер и Скачать, новые сверху. Нажмите «Скачать» в строке нужной копии.",
        },
      ],
      howTo: [
        {
          title: "Как проверить, что бэкапы делаются",
          steps: [
            "Откройте «Настройки» и в группе «Система» выберите «Бэкапы».",
            "Вверху должно быть зелёное «Ночной бэкап на месте.».",
            "Если вместо него красное предупреждение, сообщите тому, кто отвечает за сервер: нужно проверить сервис бэкапов.",
          ],
        },
        {
          title: "Как скачать копию",
          steps: [
            "Найдите в списке копию с нужной датой в колонке «Создан».",
            "Нажмите «Скачать». Ссылка на файл действует 5 минут, поэтому скачивайте сразу.",
          ],
          note: "Скачивание записывается в «Аудит» как «Резервная копия скачана».",
        },
      ],
      mistakes: [
        {
          problem: "«Архив сейчас не прочитался».",
          fix: "Попробуйте через несколько минут. Если повторяется, нужно проверить токен R2 только для чтения на сервере.",
        },
        {
          problem: "Скачанный файл не открывается.",
          fix: "Так и должно быть: файл зашифрован. Его открывают только при восстановлении, ключом, который хранится вне CRM.",
        },
      ],
    },
    ro: {
      title: "Copii De Rezervă",
      captions: ["Copii De Rezervă: starea arhivei, explicația și lista copiilor."],
      purpose:
        "În fiecare noapte baza de date a CRM este copiată criptat în arhiva externă, iar fișierele și fotografiile sunt copiate tot acolo. Fereastra arată dacă există o copie recentă și permite descărcarea oricăreia. Restaurarea bazei se face după un ghid separat, nu din această pagină.",
      access: [
        "Implicit fereastra o vede doar Administratorul Global: dreptul „Descărcarea copiilor de rezervă ale bazei de date” nu face parte din niciun alt rol. Poate fi acordat unei persoane anume, pe pagina ei din Utilizatori. Se deschide din Setări, grupul Sistem.",
        "Fiecare descărcare se înregistrează în Audit și toți cei care au acest drept primesc o notificare.",
      ],
      screen: [
        {
          label: "Starea arhivei",
          text: "Verde, „Copia de azi-noapte este în arhivă.”: totul e în regulă. Un avertisment roșu: nu a fost nicio copie în ultimele 26 de ore (se vede ora ultimei) sau arhiva nu a putut fi citită acum. Galben: arhiva nu este conectată încă în acest mediu.",
        },
        {
          label: "Explicația",
          text: "Fiecare fișier este criptat și se deschide doar cu cheia păstrată în afara CRM. Fără această cheie fișierul descărcat nu poate fi citit.",
        },
        {
          label: "Lista copiilor",
          text: "Coloanele Făcută, Mărime și Descărcare, cele noi sus. Apăsați „Descarcă” în rândul copiei dorite.",
        },
      ],
      howTo: [
        {
          title: "Cum verificați că se fac copiile",
          steps: [
            "Deschideți Setări și, în grupul Sistem, alegeți Copii De Rezervă.",
            "Sus trebuie să fie mesajul verde „Copia de azi-noapte este în arhivă.”.",
            "Dacă în locul lui este un avertisment roșu, anunțați persoana care răspunde de server: trebuie verificat serviciul de copiere.",
          ],
        },
        {
          title: "Cum descărcați o copie",
          steps: [
            "Găsiți în listă copia cu data dorită în coloana „Făcută”.",
            "Apăsați „Descarcă”. Linkul spre fișier este valabil 5 minute, deci descărcați imediat.",
          ],
          note: "Descărcarea apare în Audit ca „Copie de rezervă descărcată”.",
        },
      ],
      mistakes: [
        {
          problem: "„Arhiva nu a putut fi citită acum”.",
          fix: "Încercați din nou peste câteva minute. Dacă se repetă, trebuie verificat pe server tokenul R2 doar pentru citire.",
        },
        {
          problem: "Fișierul descărcat nu se deschide.",
          fix: "Așa și trebuie: fișierul este criptat. Se deschide doar la restaurare, cu cheia păstrată în afara CRM.",
        },
      ],
    },
    en: {
      title: "Backups",
      captions: ["Backups: the archive's state, the note and the list of copies."],
      purpose:
        "Every night the CRM's database is copied, encrypted, to the off-site archive, and files and photos are copied there too. This window shows whether a fresh copy is there and lets you download any of them. Restoring the database follows a separate guide, not this page.",
      access: [
        "By default only the Global Admin sees this window: the right “Download database backups” is in no other role. It can be granted to a named person on their page in Users. It opens from Settings, group System.",
        "Every download is recorded in Audit, and everyone who holds this right gets a notice about it.",
      ],
      screen: [
        {
          label: "Archive state",
          text: "Green “Last night's backup is in the archive.”: all is well. A red warning: there was no backup in the last 26 hours (the time of the last one is shown), or the archive could not be read just now. Yellow: the archive is not connected in this environment yet.",
        },
        {
          label: "The note",
          text: "Each file is encrypted and opens only with the backup key kept outside the CRM. Without that key a downloaded file can't be read.",
        },
        {
          label: "List of copies",
          text: "The columns Taken, Size and Download, newest first. Press “Download” on the row of the copy you need.",
        },
      ],
      howTo: [
        {
          title: "How to check that backups are made",
          steps: [
            "Open Settings and pick Backups in the System group.",
            "At the top you should see the green “Last night's backup is in the archive.”.",
            "If there is a red warning instead, tell whoever looks after the server: the backup service needs checking.",
          ],
        },
        {
          title: "How to download a copy",
          steps: [
            "Find the copy with the date you need in the “Taken” column.",
            "Press “Download”. The link to the file works for 5 minutes, so download it straight away.",
          ],
          note: "The download appears in Audit as “Backup downloaded”.",
        },
      ],
      mistakes: [
        {
          problem: "“The archive could not be read just now.”",
          fix: "Try again in a few minutes. If it repeats, the read-only R2 token on the server needs checking.",
        },
        {
          problem: "The downloaded file won't open.",
          fix: "That is expected: the file is encrypted. It is opened only when restoring, with the key kept outside the CRM.",
        },
      ],
    },
  },
};
