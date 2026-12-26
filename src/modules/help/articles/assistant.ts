import type { HelpArticle } from "../engine/article";

/** The CRM assistant's panel and its cost page, Settings > AI Assistant (ADR-105). */
export const assistant: HelpArticle = {
  id: "assistant",
  section: "administration",
  routes: ["/admin/assistant"],
  permissions: ["assistant.use", "assistant.manage"],
  related: ["admin-settings", "suggestions", "notifications"],
  screenshots: ["costs", "panel"],
  guides: [
    {
      id: "assistant-budget",
      howTo: 1,
      permissions: ["assistant.manage"],
      steps: [
        { textStep: 1, page: "/admin/assistant", target: "assistant.budget" },
        { textStep: 2, page: "/admin/assistant", target: "assistant-budget.monthlyBudgetUsd" },
        { textStep: 2, page: "/admin/assistant", target: "assistant-budget.submit" },
      ],
    },
    {
      id: "search-budget",
      howTo: 2,
      permissions: ["assistant.manage"],
      steps: [
        { textStep: 0, page: "/admin/assistant", target: "assistant.searchBudget" },
        { textStep: 1, page: "/admin/assistant", target: "search-budget.monthlyBudgetUsd" },
        { textStep: 1, page: "/admin/assistant", target: "search-budget.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "ИИ-помощник",
      captions: [
        "Окно «ИИ-помощник»: расходы за месяц, лимит и таблица по назначению.",
        "Панель помощника открыта рядом с окном CRM.",
      ],
      purpose:
        "Помощник отвечает на вопросы «как это сделать в CRM»: текстом или голосом. Ответ он берёт только из «Справки» и правил компании, а где есть показ на экране, ведёт курсором по настоящему окну. В окне «ИИ-помощник» видно, сколько он стоит за месяц, и там же задаётся лимит.",
      access: [
        "Во время пробного периода помощником пользуется только Главный Администратор. Он же видит расходы и меняет лимит.",
        "Помощник не видит клиентов, лифты, счета и другие данные CRM и ничего в ней не меняет.",
        "Вопросы и ответы видит только тот, кто спросил. В расходах показаны только числа.",
      ],
      screen: [
        {
          label: "Кнопка «ИИ-помощник»",
          text: "Искры в верхней строке каждого окна. Открывает и закрывает панель справа; панель остаётся открытой при переходе между окнами.",
        },
        {
          label: "Разговор",
          text: "Ваши вопросы и ответы. Под ответом указаны статьи «Справки», из которых он взят, и, если есть, кнопка «Показать на экране». Метка «Правило компании» значит, что ответ опирается на правило вашей компании.",
        },
        {
          label: "Поле вопроса и микрофон",
          text: "Напишите вопрос и нажмите Enter или «Отправить». «Сказать» записывает голос, до одной минуты; второе нажатие отправляет запись.",
        },
        {
          label: "Озвучивать ответы",
          text: "Включите, чтобы ответы сразу читались вслух. Один ответ можно озвучить кнопкой «Прослушать».",
        },
        {
          label: "Изменить Лимит",
          text: "Сколько долларов помощник может стоить за месяц. 0 выключает его.",
        },
        {
          label: "Карточки месяца",
          text: "Израсходовано за месяц, сколько вопросов задано, на сколько есть ответ и скольких тем нет в «Справке».",
        },
        {
          label: "Расходы по назначению",
          text: "Поиск статьи, составление ответа, распознавание голоса и озвучивание: число вызовов и стоимость.",
        },
        {
          label: "Поиск Цен На Детали",
          text: "Сколько в этом месяце стоил поиск «Найти Цены» из заявок на закупку и его отдельный лимит, 30 долларов с самого начала.",
        },
      ],
      howTo: [
        {
          title: "Как спросить помощника",
          steps: [
            "Нажмите кнопку с искрами в верхней строке.",
            "Напишите вопрос или нажмите «Сказать», произнесите его и нажмите «Отправить».",
            "Прочитайте ответ. Если под ним есть «Показать на экране», нажмите, и курсор проведёт по шагам. Кнопки, которые меняют данные, нажимаете только вы.",
          ],
          note: "Не называйте имена клиентов, телефоны и другие личные данные: вопросы уходят в Anthropic, а записи голоса в ElevenLabs.",
        },
        {
          title: "Как изменить месячный лимит",
          steps: [
            "Откройте «Настройки», «ИИ-помощник».",
            "Нажмите «Изменить Лимит».",
            "Введите сумму в целых долларах и сохраните.",
          ],
        },
        {
          title: "Как изменить лимит поиска деталей",
          steps: [
            "Откройте «Настройки», «ИИ-помощник» и нажмите «Изменить Лимит Поиска».",
            "Введите сумму в целых долларах и сохраните. 0 выключает поиск.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "Помощник пишет, что лимит израсходован.",
          fix: "Он снова ответит первого числа следующего месяца или сразу после увеличения лимита. Вкладка «Справка» работает в каждом окне и без него.",
        },
        {
          problem: "Помощник говорит, что в «Справке» этого нет.",
          fix: "Он не придумывает ответов. Нажмите «Предложить Улучшение», чтобы тему добавили, или спросите другими словами.",
        },
        {
          problem: "Голос не распознан.",
          fix: "Разрешите сайту микрофон в браузере и говорите ближе к нему. Запись стирается сразу после распознавания.",
        },
      ],
    },
    ro: {
      title: "Asistent AI",
      captions: [
        "Fereastra „Asistent AI”: costul lunii, bugetul și tabelul pe destinații.",
        "Panoul asistentului deschis lângă fereastra CRM.",
      ],
      purpose:
        "Asistentul răspunde la întrebări de tipul „cum fac asta în CRM”, în scris sau cu voce. Răspunsul îl ia doar din „Ajutor” și din regulile companiei, iar unde există un ghid vă conduce cu cursorul prin fereastra reală. În fereastra „Asistent AI” vedeți cât costă luna aceasta și stabiliți bugetul.",
      access: [
        "În perioada de probă, asistentul îl folosește doar Administratorul Global. Tot el vede costurile și schimbă bugetul.",
        "Asistentul nu vede clienții, ascensoarele, facturile sau alte date din CRM și nu schimbă nimic.",
        "Întrebările și răspunsurile le vede doar cel care a întrebat. La costuri apar numai cifre.",
      ],
      screen: [
        {
          label: "Butonul „Asistent AI”",
          text: "Scânteile din bara de sus a fiecărei ferestre. Deschide și închide panoul din dreapta; panoul rămâne deschis când treceți dintr-o fereastră în alta.",
        },
        {
          label: "Conversația",
          text: "Întrebările dvs. și răspunsurile. Sub răspuns sunt articolele din „Ajutor” din care provine și, dacă există, butonul „Arată pe ecran”. Eticheta „Regula companiei” înseamnă că răspunsul se bazează pe o regulă a companiei dvs.",
        },
        {
          label: "Câmpul întrebării și microfonul",
          text: "Scrieți întrebarea și apăsați Enter sau „Trimite”. „Vorbește” înregistrează vocea, cel mult un minut; a doua apăsare trimite înregistrarea.",
        },
        {
          label: "Citește răspunsurile cu voce",
          text: "Porniți-l ca răspunsurile să fie citite imediat cu voce. Un singur răspuns îl ascultați cu butonul „Ascultă”.",
        },
        {
          label: "Schimbă Bugetul",
          text: "Câți dolari poate costa asistentul într-o lună. 0 îl oprește.",
        },
        {
          label: "Cardurile lunii",
          text: "Cheltuit luna aceasta, câte întrebări s-au pus, câte au răspuns și câte teme lipsesc din „Ajutor”.",
        },
        {
          label: "Cost pe destinații",
          text: "Găsirea articolului, scrierea răspunsului, recunoașterea vocii și citirea cu voce: numărul de apeluri și costul.",
        },
        {
          label: "Căutarea Prețurilor Pieselor",
          text: "Cât a costat luna aceasta „Caută Prețuri” din cererile de achiziție și bugetul său separat, 30 de dolari de la început.",
        },
      ],
      howTo: [
        {
          title: "Cum întrebați asistentul",
          steps: [
            "Apăsați butonul cu scântei din bara de sus.",
            "Scrieți întrebarea sau apăsați „Vorbește”, rostiți-o și apăsați „Trimite”.",
            "Citiți răspunsul. Dacă sub el apare „Arată pe ecran”, apăsați, iar cursorul vă conduce prin pași. Butoanele care schimbă date le apăsați doar dvs.",
          ],
          note: "Nu spuneți nume de clienți, telefoane sau alte date personale: întrebările ajung la Anthropic, iar înregistrările la ElevenLabs.",
        },
        {
          title: "Cum schimbați bugetul lunar",
          steps: [
            "Deschideți „Setări”, „Asistent AI”.",
            "Apăsați „Schimbă Bugetul”.",
            "Introduceți suma în dolari întregi și salvați.",
          ],
        },
        {
          title: "Cum schimbați bugetul căutării de piese",
          steps: [
            "Deschideți „Setări”, „Asistent AI” și apăsați „Schimbă Bugetul Căutării”.",
            "Introduceți suma în dolari întregi și salvați. 0 oprește căutarea.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "Asistentul scrie că bugetul este consumat.",
          fix: "Răspunde din nou pe întâi luna viitoare sau imediat după mărirea bugetului. Fila „Ajutor” funcționează în fiecare fereastră și fără el.",
        },
        {
          problem: "Asistentul spune că „Ajutorul” nu explică acest lucru.",
          fix: "El nu inventează răspunsuri. Apăsați „Propune O Îmbunătățire” ca tema să fie adăugată sau întrebați cu alte cuvinte.",
        },
        {
          problem: "Vocea nu a fost recunoscută.",
          fix: "Permiteți microfonul pentru site în browser și vorbiți mai aproape de el. Înregistrarea se șterge imediat după recunoaștere.",
        },
      ],
    },
    en: {
      title: "AI Assistant",
      captions: [
        "The AI Assistant window: the month's cost, the budget and the table by purpose.",
        "The assistant's panel open beside a CRM window.",
      ],
      purpose:
        "The assistant answers “how do I do this in the CRM” questions, in writing or aloud. It takes the answer only from the Help and your company's rules, and where there is a guide it leads you with a cursor through the real window. The AI Assistant window shows what it costs this month and sets its budget.",
      access: [
        "During the pilot only the Global Admin uses the assistant, sees its cost and changes the budget.",
        "The assistant doesn't see clients, elevators, invoices or any other CRM data, and changes nothing.",
        "Only the person who asked sees a question and its answer. The cost page shows numbers only.",
      ],
      screen: [
        {
          label: "The AI Assistant button",
          text: "The sparkles in the top bar of every window. It opens and closes the panel on the right; the panel stays open as you move between windows.",
        },
        {
          label: "Conversation",
          text: "Your questions and the answers. Under an answer are the Help articles it comes from and, where there is one, the “Show Me on Screen” button. The “Company Rule” label means the answer relies on a rule of your company.",
        },
        {
          label: "Question field and microphone",
          text: "Type the question and press Enter or “Send”. “Speak” records your voice, up to a minute; the second press sends the recording.",
        },
        {
          label: "Read answers aloud",
          text: "Turn it on to have answers read aloud at once. For a single answer use “Listen”.",
        },
        {
          label: "Change Budget",
          text: "How many dollars the assistant may cost in a month. 0 switches it off.",
        },
        {
          label: "The month's cards",
          text: "Spent this month, how many questions were asked, how many got an answer and how many topics the Help lacks.",
        },
        {
          label: "Cost by Purpose",
          text: "Finding the article, writing the answer, turning voice into text and reading aloud: the number of calls and the cost.",
        },
        {
          label: "Part Price Search",
          text: "What Find Prices in purchase requests cost this month and its own budget, 30 dollars to begin with.",
        },
      ],
      howTo: [
        {
          title: "How to ask the assistant",
          steps: [
            "Press the sparkles button in the top bar.",
            "Type the question, or press “Speak”, say it and press “Send”.",
            "Read the answer. If “Show Me on Screen” is under it, press it and the cursor leads you through the steps. Only you press the buttons that change data.",
          ],
          note: "Don't include clients' names, phone numbers or other personal details: questions go to Anthropic and recordings to ElevenLabs.",
        },
        {
          title: "How to change the monthly budget",
          steps: [
            "Open Settings, AI Assistant.",
            "Press “Change Budget”.",
            "Enter the amount in whole dollars and save.",
          ],
        },
        {
          title: "How to change the part search budget",
          steps: [
            "Open Settings, AI Assistant and click “Change Search Budget”.",
            "Enter the amount in whole dollars and save. 0 switches the search off.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "The assistant says the budget is spent.",
          fix: "It answers again on the first of next month, or as soon as the budget is raised. The Help tab in every window works without it.",
        },
        {
          problem: "The assistant says the Help doesn't cover this.",
          fix: "It doesn't invent answers. Press “Suggest an Improvement” so the topic is added, or ask in other words.",
        },
        {
          problem: "Your voice was not recognised.",
          fix: "Allow the microphone for the site in the browser and speak closer to it. The recording is erased right after it is turned into text.",
        },
      ],
    },
  },
};
