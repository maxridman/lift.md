import type { HelpArticle } from "../engine/article";

/** Calling the voice secretary, and Settings > Voice Secretary (ADR-123). */
export const secretary: HelpArticle = {
  id: "secretary",
  section: "administration",
  routes: ["/admin/secretary"],
  permissions: ["secretary.call", "secretary.manage"],
  related: ["assistant", "admin-settings", "users"],
  screenshots: ["settings", "questions", "call"],
  guides: [
    {
      id: "secretary-character",
      howTo: 1,
      permissions: ["secretary.manage"],
      steps: [
        { textStep: 0, page: "/admin/secretary", target: "secretary.character" },
        { textStep: 1, page: "/admin/secretary", target: "secretary-character.nameRu" },
        { textStep: 2, page: "/admin/secretary", target: "secretary-character.submit" },
      ],
    },
    {
      id: "secretary-budget",
      howTo: 3,
      permissions: ["secretary.manage"],
      steps: [
        { textStep: 0, page: "/admin/secretary", target: "secretary.budget" },
        { textStep: 1, page: "/admin/secretary", target: "secretary-budget.monthlyBudgetUsd" },
        { textStep: 1, page: "/admin/secretary", target: "secretary-budget.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Голосовой секретарь",
      captions: [
        "Настройки секретаря: расходы, характер и формат для каждого сотрудника.",
        "Ниже на той же странице: вопросы, на которые не нашлось ответа.",
        "Окно звонка рядом с окном CRM.",
      ],
      purpose:
        "Секретарю можно позвонить прямо из CRM и спросить своими словами: заплатил ли клиент, сколько он должен, что с лифтом, как идёт проект, какие у вас задачи на сегодня. Она отвечает голосом по данным CRM. На этой странице Главный Администратор задаёт её характер, голос и то, как она говорит с каждым сотрудником.",
      access: [
        "Во время пробного периода секретарю звонит только Главный Администратор. Он же меняет характер, голоса и формат любого сотрудника. Свой формат каждый, кому можно звонить, меняет сам в «Профиле».",
        "Секретарь видит только то, что видит в CRM сам звонящий, и из почты только его собственную.",
        "О зарплатах она не говорит никому. Телефоны, IDNO, счета и пароли она не называет.",
        "Она ничего не меняет в CRM и никому не пишет.",
      ],
      screen: [
        {
          label: "Кнопка «Позвонить Секретарю»",
          text: "Трубка в верхней строке каждого окна. Звонок начинается сразу после нажатия.",
        },
        {
          label: "Имя и состояние",
          text: "Кто отвечает, говорит она сейчас или слушает, и сколько длится разговор. Самый длинный звонок: 10 минут.",
        },
        {
          label: "Текст разговора",
          text: "Что сказали вы и что ответила она. Текст пропадает, когда окно закрыто. Ниже появятся ссылки на клиентов, лифты и проекты, о которых шла речь. На телефоне окно звонка сворачивается в полоску, и разговор продолжается.",
        },
        {
          label: "Откл. Микрофон и Завершить",
          text: "Первая кнопка выключает только ваш голос. Вторая кладёт трубку; закрытие окна делает то же самое. На телефоне звук идёт в ушной динамик, а кнопка «Громкая Связь» над ними переключает на громкий и обратно.",
        },
        {
          label: "Изменить Характер",
          text: "Имя на трёх языках, тон, длина ответа, шутки, инструкции для всех, голосовая модель, голос из ElevenLabs для каждого языка, его скорость (только для Flash v2.5) и стабильность.",
        },
        {
          label: "Карточки месяца",
          text: "Сколько потрачено из лимита, сколько было звонков, минут и вопросов.",
        },
        {
          label: "Формат для каждого сотрудника",
          text: "Все активные сотрудники: язык звонка, обращение, тон, длина ответа, шутки и свои инструкции. Пустое поле значит «как для всех». Права звонить формат не даёт.",
        },
        {
          label: "Вопросы без ответа",
          text: "На что не нашлось ответа в данных CRM, без имени звонившего. Видно, чего ей не хватает.",
        },
      ],
      howTo: [
        {
          title: "Как позвонить секретарю",
          steps: [
            "Нажмите трубку в верхней строке и разрешите микрофон.",
            "Дождитесь приветствия и спросите своими словами. Перебивать можно в любой момент.",
            "Нажмите «Завершить», когда закончите.",
          ],
          note: "Разговор идёт через ElevenLabs и Anthropic. CRM не хранит ни записи, ни текста.",
        },
        {
          title: "Как изменить имя, характер и голос",
          steps: [
            "Откройте «Настройки», «Голосовой секретарь» и нажмите «Изменить Характер».",
            "Измените имя, тон, инструкции или голос. У каждого языка свой голос: его ID копируется со страницы голоса в ElevenLabs.",
            "Сохраните. Изменения действуют со следующего звонка.",
          ],
        },
        {
          title: "Как задать обращение по имени и отчеству",
          steps: [
            "На странице «Голосовой секретарь» найдите сотрудника и нажмите карандаш.",
            "Впишите обращение на нужном языке, например «Иван Петрович».",
            "Если нужно, выберите язык звонка, тон и длину ответа, впишите инструкции для этого сотрудника и сохраните.",
          ],
        },
        {
          title: "Как изменить месячный лимит",
          steps: [
            "На странице «Голосовой секретарь» нажмите «Изменить Лимит».",
            "Введите сумму в целых долларах и сохраните. 0 выключает звонки.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "«Микрофон недоступен».",
          fix: "Разрешите сайту микрофон в браузере. В Telegram разрешите микрофон самому Telegram в настройках телефона.",
        },
        {
          problem: "iPhone спрашивает про микрофон при каждом звонке.",
          fix: "Так решает Safari, сайт изменить это не может. Откройте CRM в Safari, нажмите значок меню страницы в адресной строке, затем «Настройки веб-сайта», «Микрофон», «Разрешить».",
        },
        {
          problem: "Она не нашла клиента или поняла другое название.",
          fix: "Скажите название медленнее, назовите адрес или номер лифта. Если подходит несколько, она переспросит.",
        },
        {
          problem: "«Голосовой секретарь ещё не подключён».",
          fix: "Не хватает ключа ElevenLabs или его прав, либо голосовой сервис не запущен. Напишите тому, кто ведёт CRM.",
        },
      ],
    },
    ro: {
      title: "Secretara vocală",
      captions: [
        "Setările secretarei: costurile, caracterul și formatul pentru fiecare angajat.",
        "Mai jos pe aceeași pagină: întrebările fără răspuns.",
        "Fereastra apelului lângă fereastra CRM.",
      ],
      purpose:
        "Secretara poate fi sunată direct din CRM și întrebată cu cuvintele dvs.: a plătit clientul, cât datorează, ce se întâmplă cu un ascensor, cum merge un proiect, ce sarcini aveți astăzi. Ea răspunde cu voce, din datele CRM. Pe această pagină Administratorul Global stabilește caracterul, vocea și felul în care vorbește cu fiecare angajat.",
      access: [
        "În perioada de probă, doar Administratorul Global sună secretara. Tot el schimbă caracterul, vocile și formatul oricărui angajat. Formatul propriu îl schimbă fiecare, dacă poate suna, în „Profil”.",
        "Secretara vede doar ce vede în CRM cel care sună, iar din poștă doar pe a lui.",
        "Despre salarii nu vorbește cu nimeni. Nu spune telefoane, IDNO, conturi sau parole.",
        "Nu schimbă nimic în CRM și nu scrie nimănui.",
      ],
      screen: [
        {
          label: "Butonul „Sună Secretara”",
          text: "Receptorul din bara de sus a fiecărei ferestre. Apelul începe imediat după apăsare.",
        },
        {
          label: "Numele și starea",
          text: "Cine răspunde, dacă vorbește sau ascultă și cât durează convorbirea. Cel mai lung apel: 10 minute.",
        },
        {
          label: "Textul convorbirii",
          text: "Ce ați spus dvs. și ce a răspuns ea. Textul dispare când închideți fereastra. Mai jos apar legături către clienții, ascensoarele și proiectele despre care ați vorbit. Pe telefon fereastra apelului se strânge într-o bară, iar convorbirea continuă.",
        },
        {
          label: "Oprește Microfonul și Încheie",
          text: "Primul buton oprește doar vocea dvs. Al doilea închide apelul; închiderea ferestrei face același lucru. Pe telefon sunetul vine în casca de la ureche, iar butonul „Difuzor” de deasupra îl trece pe difuzor și înapoi.",
        },
        {
          label: "Schimbă Caracterul",
          text: "Numele în trei limbi, tonul, lungimea răspunsului, glumele, instrucțiunile pentru toți, modelul vocii, vocea din ElevenLabs pentru fiecare limbă, viteza (doar pentru Flash v2.5) și stabilitatea ei.",
        },
        {
          label: "Cardurile lunii",
          text: "Cât s-a cheltuit din buget, câte apeluri, minute și întrebări au fost.",
        },
        {
          label: "Formatul pentru fiecare angajat",
          text: "Toți angajații activi: limba apelului, adresarea, tonul, lungimea răspunsului, glumele și instrucțiunile proprii. Un câmp gol înseamnă „ca pentru toți”. Formatul nu dă dreptul de a suna.",
        },
        {
          label: "Întrebări fără răspuns",
          text: "La ce nu s-a găsit răspuns în datele CRM, fără numele celui care a sunat. Se vede ce îi lipsește.",
        },
      ],
      howTo: [
        {
          title: "Cum sunați secretara",
          steps: [
            "Apăsați receptorul din bara de sus și permiteți microfonul.",
            "Așteptați salutul și întrebați cu cuvintele dvs. Puteți întrerupe oricând.",
            "Apăsați „Încheie” când ați terminat.",
          ],
          note: "Convorbirea trece prin ElevenLabs și Anthropic. CRM nu păstrează nici înregistrarea, nici textul.",
        },
        {
          title: "Cum schimbați numele, caracterul și vocea",
          steps: [
            "Deschideți „Setări”, „Secretara vocală” și apăsați „Schimbă Caracterul”.",
            "Schimbați numele, tonul, instrucțiunile sau vocea. Fiecare limbă are vocea ei: ID-ul se copiază din pagina vocii în ElevenLabs.",
            "Salvați. Schimbările se aplică de la următorul apel.",
          ],
        },
        {
          title: "Cum stabiliți adresarea cu prenume și patronimic",
          steps: [
            "Pe pagina „Secretara vocală” găsiți angajatul și apăsați creionul.",
            "Scrieți adresarea în limba dorită, de exemplu „domnule Ion”.",
            "Dacă e nevoie, alegeți limba apelului, tonul și lungimea răspunsului, scrieți instrucțiuni pentru acest angajat, apoi salvați.",
          ],
        },
        {
          title: "Cum schimbați bugetul lunar",
          steps: [
            "Pe pagina „Secretara vocală” apăsați „Schimbă Bugetul”.",
            "Introduceți suma în dolari întregi și salvați. 0 oprește apelurile.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "„Microfonul nu este disponibil”.",
          fix: "Permiteți microfonul pentru site în browser. În Telegram, permiteți microfonul aplicației Telegram în setările telefonului.",
        },
        {
          problem: "iPhone-ul întreabă de microfon la fiecare apel.",
          fix: "Așa decide Safari, site-ul nu poate schimba asta. Deschideți CRM-ul în Safari, apăsați pictograma meniului paginii din bara de adrese, apoi setările site-ului, microfon, permiteți.",
        },
        {
          problem: "Nu a găsit clientul sau a înțeles alt nume.",
          fix: "Spuneți numele mai rar, adresa sau numărul ascensorului. Dacă se potrivesc mai mulți, ea întreabă.",
        },
        {
          problem: "„Secretara vocală nu este conectată încă”.",
          fix: "Lipsește cheia ElevenLabs sau drepturile ei, ori serviciul vocal nu este pornit. Scrieți celui care administrează CRM.",
        },
      ],
    },
    en: {
      title: "Voice Secretary",
      captions: [
        "The secretary's settings: the cost, the character and each person's format.",
        "Further down the same page: the questions she could not answer.",
        "The call window beside a CRM window.",
      ],
      purpose:
        "You can call the secretary right from the CRM and ask in your own words: has a client paid, how much do they owe, what is going on with an elevator, how is a project doing, what are your tasks today. She answers aloud from the CRM's data. On this page the Global Admin sets her character, her voice and how she speaks with each person.",
      access: [
        "During the pilot only the Global Admin calls the secretary. They also change her character, her voices and anyone's format. Whoever may call changes their own format in Profile.",
        "She sees only what the caller sees in the CRM, and only the caller's own mail.",
        "She speaks about pay with nobody, and never says phone numbers, IDNOs, bank accounts or passwords.",
        "She changes nothing in the CRM and writes to nobody.",
      ],
      screen: [
        {
          label: "The Call the Secretary button",
          text: "The handset in the top bar of every window. The call starts as soon as you press it.",
        },
        {
          label: "Name and state",
          text: "Who answers, whether she is speaking or listening, and how long the call has lasted. The longest call is 10 minutes.",
        },
        {
          label: "What was said",
          text: "Your words and her answers. The text is gone once the window is closed. Below it are links to the clients, elevators and projects you talked about. On a phone the call window folds into a bar and the call goes on.",
        },
        {
          label: "Mute and Hang Up",
          text: "The first button switches off only your voice. The second ends the call; closing the window does the same. On a phone the sound comes from the earpiece, and the Speaker button above them switches it to the loudspeaker and back.",
        },
        {
          label: "Change Character",
          text: "Her name in three languages, tone, answer length, jokes, the instructions for everyone, the voice model, the ElevenLabs voice for each language, its speed (Flash v2.5 only) and stability.",
        },
        {
          label: "The month's cards",
          text: "How much of the budget is spent, and how many calls, minutes and questions there were.",
        },
        {
          label: "How to Speak with Each Person",
          text: "All active staff: the call's language, how to address them, tone, answer length, jokes and their own instructions. An empty field means “as for everyone”. A format doesn't give the right to call.",
        },
        {
          label: "Questions Without an Answer",
          text: "What the CRM's data could not answer, without the caller's name. It shows what she lacks.",
        },
      ],
      howTo: [
        {
          title: "How to call the secretary",
          steps: [
            "Press the handset in the top bar and allow the microphone.",
            "Wait for her greeting and ask in your own words. You can interrupt at any moment.",
            "Press “Hang Up” when you are done.",
          ],
          note: "The conversation goes through ElevenLabs and Anthropic. The CRM keeps no recording or text of it.",
        },
        {
          title: "How to change her name, character and voice",
          steps: [
            "Open Settings, Voice Secretary and press “Change Character”.",
            "Change the name, tone, instructions or voice. Each language has its own voice: its ID is copied from the voice's page in ElevenLabs.",
            "Save. The change applies from the next call.",
          ],
        },
        {
          title: "How to have someone addressed by name and patronymic",
          steps: [
            "On the Voice Secretary page find the person and press the pencil.",
            "Write how to address them in the language you need, for example “Mr Petrov”.",
            "If needed, choose the call's language, tone and answer length, write instructions for this person, then save.",
          ],
        },
        {
          title: "How to change the monthly budget",
          steps: [
            "On the Voice Secretary page press “Change Budget”.",
            "Enter the amount in whole dollars and save. 0 switches the calls off.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "“The microphone is not available”.",
          fix: "Allow the microphone for the site in the browser. In Telegram, allow the microphone for Telegram itself in the phone's settings.",
        },
        {
          problem: "The iPhone asks about the microphone at every call.",
          fix: "Safari decides that and the site can't change it. Open the CRM in Safari, tap the page menu icon in the address bar, then Website Settings, Microphone, Allow.",
        },
        {
          problem: "She didn't find the client or heard another name.",
          fix: "Say the name more slowly, or give the address or the elevator's number. If several match, she asks which one.",
        },
        {
          problem: "“The voice secretary isn't connected yet”.",
          fix: "The ElevenLabs key or one of its rights is missing, or the voice service isn't running. Write to whoever runs the CRM.",
        },
      ],
    },
  },
};
