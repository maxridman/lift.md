import type { HelpArticle } from "../engine/article";

/** Field > Phone: the technicians' phone home and an elevator's phone page (ADR-066). */
export const phone: HelpArticle = {
  id: "phone",
  section: "field",
  routes: ["/m", "/m/elevators/[id]"],
  permissions: ["register.read"],
  related: ["elevator-board", "parts", "projects"],
  screenshots: ["home", "tasks", "elevator"],
  text: {
    ru: {
      title: "Телефон: главная и страница лифта",
      captions: [
        "Главная на телефоне: меню, сканирование наклейки, поиск лифта, лифты рядом и лифты с проблемами.",
        "Ниже на главной: «Мои задачи» по проектам.",
        "Страница лифта: фото, обслуживание, оборудование, место, история и кнопки работы внизу.",
      ],
      purpose:
        "Это страницы для работы на объекте с телефона: главная открывается из приложения на экране телефона и из бота в Telegram, а страница лифта открывается по наклейке с QR-кодом. Отсюда техник находит лифт, записывает визит, сообщает об остановке и запрашивает запчасть.",
      access: [
        "Главная открывается техникам и монтажникам, а также в Telegram. Офисные роли из браузера попадают в полную CRM, кроме случаев, когда открывают лифт по наклейке или поиску.",
        "Страницу лифта видит любой сотрудник. Кнопки работы видят те, у кого есть доступ к обслуживанию: визит записывают техники, монтаж и руководитель обслуживания, остановку и запчасть — техники и руководитель обслуживания.",
        "«Мои задачи» видят те, кто работает с задачами проектов (например, монтаж). У техников этой карточки нет.",
      ],
      screen: [
        {
          label: "Меню пользователя",
          text: "Ваша аватарка вверху справа: «Профиль», язык, «Выход», а для офисных ролей ещё «Открыть полную версию CRM».",
        },
        {
          label: "Сканировать наклейку",
          text: "Включает камеру: наведите её на QR-наклейку лифта, и откроется его страница. Если телефон не может сканировать, введите код в поиске.",
        },
        {
          label: "Код, адрес, клиент или серийный номер",
          text: "Поиск лифта и кнопка «Открыть». Точный код или единственное совпадение сразу открывают лифт; серийный номер вводите целиком. При нескольких совпадениях появляется список «Найденные лифты»; если ничего нет, появляется сообщение.",
        },
        {
          label: "Лифты рядом",
          text: "Карта с ближайшими к вам зданиями. Ваше местоположение остаётся на телефоне.",
        },
        {
          label: "Лифты с проблемами и заявками",
          text: "Лифты, которые сегодня стоят (по сообщению техника или подтверждённо), и лифты с ожидающими заявками на запчасти. Остановленные идут первыми, с меткой «Остановлен» и числом запчастей. Метка «Разрядить UPS» значит, что подошёл срок полного разряда UPS.",
        },
        {
          label: "Мои задачи",
          text: "Ваши открытые задачи по проектам с номером проекта и сроком. Нажмите, чтобы открыть задачу на странице проекта.",
        },
        {
          label: "Фото",
          text: "Фото лифта. Кнопкой «Фото профиля лифта» можно снять или выбрать фото, если у вас есть такое право.",
        },
        {
          label: "Обслуживание",
          text: "Клиент, договор и ежемесячная оплата. Над карточкой видны статус лифта и, если лифт стоит, с какого дня и почему.",
        },
        {
          label: "Оборудование",
          text: "Раскрывается нажатием: вид, регистрационный и серийный номер, производитель, модель, грузоподъёмность и остановки.",
        },
        {
          label: "Местоположение",
          text: "Раскрывается нажатием: метка здания на карте и кнопка «Я здесь: задать место», чтобы поставить метку там, где вы стоите.",
        },
        {
          label: "История обслуживания",
          text: "Прошлые визиты, остановки и запчасти этого лифта. Под ней кнопка «Открыть в реестре».",
        },
        {
          label: "Кнопки работы",
          text: "Внизу экрана: «Записать визит», «Фото» и «Видео» (камера откроется сразу и форма визита тоже), «Лифт остановлен» или «Снова работает» и «Запросить запчасть».",
        },
        {
          label: "Связь с Диспетчером и UPS",
          text: "Связь с диспетчером, её тип и UPS. Если UPS есть, видны даты полного разряда и кнопка «Записать полный разряд».",
        },
      ],
      howTo: [
        {
          title: "Как открыть лифт на объекте",
          steps: [
            "На главной нажмите «Сканировать наклейку» и наведите камеру на QR-наклейку.",
            "Если наклейки нет или камера не работает, введите код, адрес или клиента и нажмите «Открыть».",
            "Если найдено несколько лифтов, выберите нужный в списке.",
          ],
        },
        {
          title: "Как записать визит",
          steps: [
            "На странице лифта нажмите «Записать визит», или сразу «Фото» или «Видео».",
            "Напишите комментарий и приложите снимки.",
            "Сохраните: визит появится в «История обслуживания».",
          ],
        },
        {
          title: "Как добавить серийный номер",
          steps: [
            "Если номера нет, на странице лифта видно «Нет серийного номера». Нажмите «Добавить серийный номер».",
            "Введите номер, обычно это 6 цифр от производителя, и сохраните.",
          ],
          note: "Кнопку видят Техник, Руководитель Обслуживания, Монтаж и Администратор. Уже введённый номер исправляют Руководитель Обслуживания и Монтаж на странице лифта в реестре.",
        },
        {
          title: "Как сообщить, что лифт стоит, и что он снова работает",
          steps: [
            "Нажмите «Лифт остановлен», укажите день начала, причину и при желании заметку.",
            "Руководитель обслуживания подтвердит простой, прежде чем он изменит абонплату. До этого видно «Ждёт подтверждения начальника обслуживания».",
            "Когда лифт работает, нажмите «Снова работает» и укажите день.",
          ],
        },
        {
          title: "Как запросить запчасть",
          steps: [
            "Нажмите «Запросить запчасть».",
            "Укажите наименование, при желании код, количество, единицу и день установки.",
            "Отметьте «Выставить клиенту», если её оплачивает клиент. Цену ставит офис.",
          ],
        },
        {
          title: "Как отметить связь с диспетчером и UPS",
          steps: [
            "Откройте лифт и в блоке «Связь с Диспетчером и UPS» нажмите «Изменить».",
            "Выберите, есть ли связь, её тип (GSM или телефонный кабель) и есть ли UPS.",
            "Сохраните. В списке лифтов есть фильтры «Связь с диспетчером» и «UPS».",
          ],
          note: "Кнопку видят Техник, Руководитель Обслуживания, Монтаж и Администратор.",
        },
        {
          title: "Как записать полный разряд UPS",
          steps: [
            "Раз в 6 месяцев приходит напоминание прикреплённым к лифту техникам, а если их нет, Руководителю Обслуживания. Оно повторяется каждую неделю, пока разряд не записан.",
            "Полностью разрядите UPS и снова зарядите его.",
            "На странице лифта нажмите «Записать полный разряд», укажите день и сохраните. Запись появится в истории обслуживания, следующее напоминание придёт через 6 месяцев.",
          ],
          note: "Пока разряд не записан, срок считается со дня, когда в CRM отметили UPS.",
        },
      ],
      mistakes: [
        {
          problem: "Где на телефоне справка и как предложить улучшение?",
          fix: "Нажмите на свой значок справа вверху на главной: «Справка» открывает эту статью, «Предложить Улучшение» отправляет идею главному администратору.",
        },
        {
          problem: "Вместо кнопок работы написано, что вы можете только смотреть лифт.",
          fix: "У вашей учётной записи нет права записывать работы. Попросите администратора.",
        },
        {
          problem: "Нужно исправить данные лифта (договор, оборудование).",
          fix: "На телефоне их не меняют. Нажмите «Открыть в реестре» внизу страницы или сообщите в офис.",
        },
      ],
    },
    ro: {
      title: "Telefon: pagina principală și pagina ascensorului",
      captions: [
        "Pagina principală pe telefon: meniul, scanarea autocolantului, căutarea, ascensoarele din apropiere și cele cu probleme.",
        "Mai jos pe pagina principală: „Sarcinile mele” din proiecte.",
        "Pagina ascensorului: poza, deservirea, echipamentul, locația, istoricul și butoanele de lucru jos.",
      ],
      purpose:
        "Acestea sunt paginile pentru lucrul pe teren cu telefonul: pagina principală se deschide din aplicația de pe ecranul telefonului și din botul Telegram, iar pagina ascensorului se deschide prin autocolantul cu cod QR. De aici tehnicianul găsește ascensorul, înregistrează vizita, raportează oprirea și cere o piesă.",
      access: [
        "Pagina principală se deschide tehnicienilor și montatorilor, precum și în Telegram. Rolurile de birou ajung din browser în CRM-ul complet, în afară de cazul când deschid un ascensor prin autocolant sau căutare.",
        "Pagina ascensorului o vede orice angajat. Butoanele de lucru le văd cei cu acces la deservire: vizita o înregistrează tehnicienii, montajul și șeful de deservire, oprirea și piesa — tehnicienii și șeful de deservire.",
        "„Sarcinile mele” le văd cei care lucrează cu sarcinile proiectelor (de exemplu montajul). Tehnicienii nu au acest card.",
      ],
      screen: [
        {
          label: "Meniul utilizatorului",
          text: "Avatarul dvs. sus în dreapta: „Profil”, limba, ieșirea, iar pentru rolurile de birou și „Deschide CRM-ul complet”.",
        },
        {
          label: "Scanează autocolantul",
          text: "Pornește camera: îndreptați-o spre autocolantul QR al ascensorului și se deschide pagina lui. Dacă telefonul nu poate scana, introduceți codul în căutare.",
        },
        {
          label: "Cod, adresă, client sau număr de serie",
          text: "Căutarea ascensorului și butonul „Deschide”. Codul exact sau o singură potrivire deschid direct ascensorul; numărul de serie se scrie întreg. La mai multe potriviri apare lista găsită; dacă nu e nimic, apare un mesaj.",
        },
        {
          label: "Ascensoare în apropiere",
          text: "Harta cu clădirile cele mai apropiate de dvs. Poziția rămâne pe telefon.",
        },
        {
          label: "Lifturi cu probleme și cereri",
          text: "Ascensoarele oprite azi (raportate de tehnician sau confirmate) și cele cu cereri de piese în așteptare. Cele oprite sunt primele, cu eticheta „Oprit” și numărul de piese. Eticheta „UPS de descărcat” înseamnă că a venit termenul descărcării complete a UPS-ului.",
        },
        {
          label: "Sarcinile mele",
          text: "Sarcinile dvs. deschise din proiecte, cu numărul proiectului și termenul. Apăsați ca să deschideți sarcina pe pagina proiectului.",
        },
        {
          label: "Poză",
          text: "Poza ascensorului. Cu „Adaugă poza de profil a liftului” puteți face sau alege o poză, dacă aveți acest drept.",
        },
        {
          label: "Deservire",
          text: "Clientul, contractul și plata lunară. Deasupra cardului se văd starea ascensorului și, dacă stă, din ce zi și de ce.",
        },
        {
          label: "Echipament",
          text: "Se deschide la apăsare: tipul, numărul de înregistrare și de serie, producătorul, modelul, capacitatea și stațiile.",
        },
        {
          label: "Locație",
          text: "Se deschide la apăsare: pinul clădirii pe hartă și butonul „Sunt aici: setează locația”, ca să puneți pinul unde vă aflați.",
        },
        {
          label: "Istoric deservire",
          text: "Vizitele, opririle și piesele anterioare ale ascensorului. Sub el e butonul „Deschide în registru”.",
        },
        {
          label: "Butoanele de lucru",
          text: "Jos pe ecran: „Înregistrează vizita”, „Foto” și „Video” (camera se deschide imediat, apoi formularul vizitei), „Raportează oprirea” sau „Repus în funcțiune” și „Cere piesă”.",
        },
        {
          label: "Legătura cu Dispecerul și UPS",
          text: "Legătura cu dispecerul, tipul ei și UPS-ul. Dacă există UPS, se văd datele descărcării complete și butonul „Înregistrează descărcarea completă”.",
        },
      ],
      howTo: [
        {
          title: "Cum deschideți ascensorul pe teren",
          steps: [
            "Pe pagina principală apăsați „Scanează autocolantul” și îndreptați camera spre autocolantul QR.",
            "Dacă nu e autocolant sau camera nu merge, introduceți codul, adresa sau clientul și apăsați „Deschide”.",
            "Dacă se găsesc mai multe ascensoare, alegeți-l pe cel potrivit din listă.",
          ],
        },
        {
          title: "Cum înregistrați o vizită",
          steps: [
            "Pe pagina ascensorului apăsați „Înregistrează vizita”, sau direct „Foto” ori „Video”.",
            "Scrieți un comentariu și atașați imaginile.",
            "Salvați: vizita apare în „Istoric deservire”.",
          ],
        },
        {
          title: "Cum adăugați numărul de serie",
          steps: [
            "Dacă numărul lipsește, pe pagina ascensorului apare „Lipsește numărul de serie”. Apăsați „Adaugă numărul de serie”.",
            "Introduceți numărul, de obicei 6 cifre de la producător, și salvați.",
          ],
          note: "Butonul îl văd Tehnician, Șef Deservire, Montaj și Administrator. Un număr deja introdus îl corectează Șef Deservire și Montaj pe pagina ascensorului din registru.",
        },
        {
          title: "Cum raportați că ascensorul stă și că funcționează din nou",
          steps: [
            "Apăsați „Raportează oprirea”, indicați ziua începerii, motivul și, la dorință, o notă.",
            "Șeful de deservire confirmă oprirea înainte să schimbe taxa lunară. Până atunci se vede „Așteaptă confirmarea șefului de deservire”.",
            "Când ascensorul merge, apăsați „Repus în funcțiune” și indicați ziua.",
          ],
        },
        {
          title: "Cum cereți o piesă",
          steps: [
            "Apăsați „Cere piesă”.",
            "Indicați denumirea, la dorință codul, cantitatea, unitatea și ziua montării.",
            "Bifați „Se facturează clientului” dacă o plătește clientul. Prețul îl pune biroul.",
          ],
        },
        {
          title: "Cum notați legătura cu dispecerul și UPS-ul",
          steps: [
            "Deschideți ascensorul și în panoul „Legătura cu Dispecerul și UPS” apăsați „Editează”.",
            "Alegeți dacă există legătura, tipul ei (GSM sau cablu telefonic) și dacă există UPS.",
            "Salvați. Lista ascensoarelor are filtrele „Legătura cu dispecerul” și „UPS”.",
          ],
          note: "Butonul îl văd Tehnician, Șef Deservire, Montaj și Administrator.",
        },
        {
          title: "Cum înregistrați descărcarea completă a UPS-ului",
          steps: [
            "O dată la 6 luni vine un memento tehnicienilor repartizați la ascensor, iar dacă nu sunt, Șefului Deservire. Se repetă în fiecare săptămână până când descărcarea e înregistrată.",
            "Descărcați complet UPS-ul, apoi încărcați-l din nou.",
            "Pe pagina ascensorului apăsați „Înregistrează descărcarea completă”, alegeți ziua și salvați. Înregistrarea apare în istoricul deservirii, iar următorul memento vine peste 6 luni.",
          ],
          note: "Cât timp nu e nicio descărcare înregistrată, termenul se socotește din ziua în care UPS-ul a fost notat în CRM.",
        },
      ],
      mistakes: [
        {
          problem: "Unde este ajutorul pe telefon și cum propun o îmbunătățire?",
          fix: "Apăsați pe pictograma dvs. din dreapta sus pe pagina principală: „Ajutor” deschide acest articol, „Propune O Îmbunătățire” trimite ideea Administratorului Global.",
        },
        {
          problem: "În locul butoanelor de lucru scrie că puteți doar vedea ascensorul.",
          fix: "Contul dvs. nu are dreptul să înregistreze lucrări. Cereți-l unui administrator.",
        },
        {
          problem: "Trebuie corectate datele ascensorului (contract, echipament).",
          fix: "Pe telefon nu se schimbă. Apăsați „Deschide în registru” jos pe pagină sau anunțați biroul.",
        },
      ],
    },
    en: {
      title: "Phone: home and elevator page",
      captions: [
        "The phone home: the menu, scanning a sticker, the search, elevators near you and those needing attention.",
        "Further down the home: My tasks from projects.",
        "An elevator's page: photo, service, equipment, location, history and the work buttons at the bottom.",
      ],
      purpose:
        "These are the pages for field work on a phone: the home opens from the app on the phone's home screen and from the Telegram bot, and an elevator's page opens from its QR sticker. From here a technician finds the elevator, logs a visit, reports it stopped and requests a part.",
      access: [
        "The home opens for technicians and installers, and inside Telegram. Office roles in a browser get the full CRM, except when they open an elevator by its sticker or a search.",
        "Any staff member sees an elevator's page. The work buttons show to those with servicing access: technicians, Installation and the Head Of Servicing log visits; technicians and the Head Of Servicing also report stops and request parts.",
        "My tasks shows to those who work on project tasks (Installation, for example). Technicians don't have this card.",
      ],
      screen: [
        {
          label: "User menu",
          text: "Your avatar at the top right: Profile, Language, Sign out, and for office roles also “Open the full CRM”.",
        },
        {
          label: "Scan sticker",
          text: "Turns on the camera: point it at the elevator's QR sticker and its page opens. If the phone can't scan, type the code in the search.",
        },
        {
          label: "Code, address, client or serial number",
          text: "The elevator search and the Open button. An exact code or a single match opens the elevator at once; several matches are listed; if nothing matches, a note says so.",
        },
        {
          label: "Lifts near me",
          text: "A map of the buildings nearest to you. Your position stays on the phone.",
        },
        {
          label: "Lifts needing attention",
          text: "Elevators stopped today (reported by a technician or confirmed) and elevators with a part request waiting. Stopped ones come first, with a Stopped tag and the number of parts. The “UPS discharge due” tag means the UPS needs its full discharge.",
        },
        {
          label: "My tasks",
          text: "Your open project tasks with the project number and the due day. Tap one to open it on the project page.",
        },
        {
          label: "Photo",
          text: "The elevator's photo. “Add lift profile photo” takes or picks a photo, if you have that right.",
        },
        {
          label: "Service",
          text: "The client, the contract and the monthly fee. Above it are the elevator's status and, if it is stopped, since when and why.",
        },
        {
          label: "Equipment",
          text: "Tap to unfold: kind, registration and serial number, manufacturer, model, capacity and stops.",
        },
        {
          label: "Location",
          text: "Tap to unfold: the building's pin on the map and “I'm here: set location” to put the pin where you stand.",
        },
        {
          label: "Service history",
          text: "Past visits, stops and parts of this elevator. Below it is “Open in the register”.",
        },
        {
          label: "Work buttons",
          text: "At the bottom of the screen: Log visit, Photo and Video (the camera opens at once, then the visit form), Report stopped or Back in service, and Request part.",
        },
        {
          label: "Dispatcher Link and UPS",
          text: "The dispatcher link, its type and the UPS. With a UPS you see the full discharge dates and the “Record full discharge” button.",
        },
      ],
      howTo: [
        {
          title: "How to open an elevator on site",
          steps: [
            "On the home, tap “Scan sticker” and point the camera at the QR sticker.",
            "If there is no sticker or the camera won't work, type the code, address or client and tap “Open”.",
            "If several elevators are found, pick the right one from the list.",
          ],
        },
        {
          title: "How to log a visit",
          steps: [
            "On the elevator's page, tap “Log visit”, or “Photo” or “Video” straight away.",
            "Write a comment and attach the pictures.",
            "Save: the visit appears in Service history.",
          ],
        },
        {
          title: "How to add the serial number",
          steps: [
            "When the number is missing, the elevator's page shows “No serial number”. Tap “Add serial number”.",
            "Type the number, usually 6 digits from the manufacturer, and save.",
          ],
          note: "Technician, Head of Servicing, Installation and Admin see the button. A number already entered is corrected by the Head of Servicing or Installation on the elevator's page in the register.",
        },
        {
          title: "How to report an elevator stopped, and back in service",
          steps: [
            "Tap “Report stopped”, give the start day, the reason and optionally a note.",
            "The Head Of Servicing confirms the stop before it changes the monthly fee. Until then the page shows “Waiting for the Head of Servicing to confirm”.",
            "When the elevator runs again, tap “Back in service” and give the day.",
          ],
        },
        {
          title: "How to request a part",
          steps: [
            "Tap “Request part”.",
            "Give the name, optionally the code, the quantity, the unit and the day it was installed.",
            "Tick “Bill to the client” if the client pays for it. The office sets the price.",
          ],
        },
        {
          title: "How to note the dispatcher link and the UPS",
          steps: [
            "Open the elevator and press “Edit” in the “Dispatcher Link and UPS” card.",
            "Choose whether there is a link, its type (GSM or phone cable) and whether there is a UPS.",
            "Save. The elevator list has the filters “Dispatcher link” and “UPS”.",
          ],
          note: "Technician, Head of Servicing, Installation and Admin see the button.",
        },
        {
          title: "How to record a full UPS discharge",
          steps: [
            "Every 6 months a reminder comes to the technicians assigned to the elevator, or to the Head of Servicing when there are none. It repeats every week until the discharge is recorded.",
            "Discharge the UPS completely, then charge it again.",
            "On the elevator's page press “Record full discharge”, choose the day and save. The entry appears in the service history and the next reminder comes in 6 months.",
          ],
          note: "While no discharge is recorded, the 6 months count from the day the UPS was marked in the CRM.",
        },
      ],
      mistakes: [
        {
          problem: "Where is Help on the phone, and how do I suggest an improvement?",
          fix: "Press your picture at the top right of the home: Help opens this article, and Suggest an Improvement sends an idea to the Global Admin.",
        },
        {
          problem: "Instead of the work buttons, a note says you can only view the elevator.",
          fix: "Your account has no right to record work. Ask an administrator.",
        },
        {
          problem: "The elevator's data (contract, equipment) needs a correction.",
          fix: "It is not changed on the phone. Tap “Open in the register” at the bottom of the page, or tell the office.",
        },
      ],
    },
  },
};
