import type { HelpArticle } from "../engine/article";

/** Sales > Leads and Offers: the sales board and list (ADR-059, ADR-082). */
export const sales: HelpArticle = {
  id: "sales",
  section: "sales",
  routes: ["/sales"],
  permissions: ["sales.read"],
  related: ["opportunity", "sales-approvals", "sales-contracts", "tenders"],
  screenshots: ["board", "list"],
  guides: [
    {
      id: "new-lead",
      howTo: 0,
      permissions: ["sales.write"],
      steps: [
        { textStep: 0, page: "/sales", target: "sales.new" },
        { textStep: 1, page: "/sales", target: "lead-create.prospectName" },
        { textStep: 1, page: "/sales", target: "lead-create.prospectPhone" },
        { textStep: 2, page: "/sales", target: "lead-create.source" },
        { textStep: 3, page: "/sales", target: "lead-create.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Лиды и Предложения",
      captions: [
        "Доска продаж: сделки по колонкам этапов, кнопка «Новый Лид» и меню перемещения карточки.",
        "Те же сделки списком: поиск, фильтры и строки сделок.",
      ],
      purpose:
        "Здесь видны все сделки по продаже и монтажу лифтов: от первого звонка до выигранного договора. Каждая сделка стоит в колонке своего этапа, и её передвигают дальше по мере работы с клиентом.",
      access: [
        "Видят Продажи, Руководство, Администратор, Юрист и Главный Администратор.",
        "Создавать лиды, двигать и менять сделки могут Продажи, Руководство, Администратор и Главный Администратор. Остальные видят доску только для просмотра.",
        "Утверждают предложения те, у кого есть право на утверждение: по умолчанию Руководство и Главный Администратор.",
      ],
      screen: [
        {
          label: "Новый Лид",
          text: "Открывает форму нового лида: заявитель или клиент и здание, источник, ответственный, оценочная сумма и заметки. После сохранения открывается страница сделки.",
        },
        {
          label: "Доска / Список",
          text: "Два вида одних и тех же сделок. Число на вкладке «Доска» показывает открытые сделки.",
        },
        {
          label: "Колонки этапов",
          text: "Лид, Квалифицирована, Спецификация, Предложение, Выиграна, Проиграна. Выигранные и проигранные сделки остаются на доске 90 дней.",
        },
        {
          label: "Карточка сделки",
          text: "Номер и название, клиент или заявитель, ответственный и оценочная сумма. Нажмите на номер, чтобы открыть сделку.",
        },
        {
          label: "Меню ⋮ и ручка перетаскивания",
          text: "Перетащите карточку за ручку слева или откройте меню ⋮: «Переместить Выше», «Переместить Ниже» и «Переместить в» другую колонку. В «Выиграна» карточку перенести нельзя.",
        },
        { label: "Поиск", text: "В списке ищет по номеру, названию или клиенту." },
        {
          label: "Этап, Источник, Создана",
          text: "Фильтры списка: оставить сделки нужных этапов, источников или созданные в выбранные дни.",
        },
        {
          label: "Строка сделки",
          text: "Номер, название, клиент или заявитель, этап, ответственный и оценочная сумма. Нажмите на номер, чтобы открыть сделку.",
        },
      ],
      howTo: [
        {
          title: "Как записать новое обращение",
          steps: [
            "Нажмите «Новый Лид».",
            "Укажите заявителя и его телефон или почту. Если это уже клиент из реестра, выберите «Клиент и Здание».",
            "Выберите источник (Телефон, Сайт, Рекомендация и т. д.), при желании оценочную сумму и заметки.",
            "Сохраните: лид появится в колонке «Лид», а вы окажетесь на странице сделки.",
          ],
        },
        {
          title: "Как передвинуть сделку на следующий этап",
          steps: [
            "Перетащите карточку в нужную колонку или откройте меню ⋮ и выберите «Переместить в».",
            "Для «Квалифицирована» и «Спецификация» у сделки должны быть клиент и здание. Лид получает их кнопкой «Квалифицировать» на странице сделки.",
            "В «Предложение» сделку можно перенести, только когда заполнена хотя бы одна спецификация лифта.",
          ],
          note: "«Выиграна» ставится сама, когда утверждено предложение или создан договор продажи.",
        },
        {
          title: "Как отметить сделку проигранной",
          steps: [
            "Перетащите карточку в колонку «Проиграна» или выберите её в меню ⋮.",
            "Напишите причину: без неё сделка не закроется.",
            "Чтобы вернуть сделку, откройте её и нажмите «Возобновить».",
          ],
        },
      ],
      statuses: [
        { label: "Лид", text: "Новое обращение. Может быть только имя заявителя, без клиента." },
        {
          label: "Квалифицирована",
          text: "У сделки есть клиент и здание из реестра.",
        },
        {
          label: "Спецификация",
          text: "Собираем у клиента, какие лифты ему нужны.",
        },
        {
          label: "Предложение",
          text: "Готовится или ждёт утверждения коммерческое предложение.",
        },
        {
          label: "Выиграна",
          text: "Предложение утверждено, создан договор продажи.",
        },
        { label: "Проиграна", text: "Сделка закрыта с причиной. Её можно возобновить." },
      ],
      mistakes: [
        {
          problem: "Карточка не переносится и появляется сообщение об ошибке.",
          fix: "Для этого этапа не хватает данных: квалифицируйте лид (клиент и здание) или добавьте спецификацию лифта перед этапом «Предложение».",
        },
        {
          problem: "Нет кнопки «Новый Лид» и меню ⋮.",
          fix: "У вас доступ только для просмотра. Попросите администратора дать право работать с продажами.",
        },
      ],
    },
    ro: {
      title: "Lead-uri și Oferte",
      captions: [
        "Tabla vânzărilor: oportunitățile pe coloanele etapelor, butonul Lead Nou și meniul de mutare al cardului.",
        "Aceleași oportunități ca listă: căutarea, filtrele și rândurile.",
      ],
      purpose:
        "Aici se văd toate oportunitățile de vânzare și montare a ascensoarelor: de la primul apel până la contractul câștigat. Fiecare oportunitate stă în coloana etapei sale și se mută mai departe pe măsură ce lucrați cu clientul.",
      access: [
        "O văd Vânzări, Conducere, Administrator, Juridic și Administrator Global.",
        "Lead-urile noi, mutarea și modificarea oportunităților le pot face Vânzări, Conducere, Administrator și Administrator Global. Ceilalți văd tabla doar pentru vizualizare.",
        "Ofertele le aprobă cei care au dreptul de aprobare: implicit Conducere și Administrator Global.",
      ],
      screen: [
        {
          label: "Lead Nou",
          text: "Deschide formularul unui lead nou: solicitantul sau clientul și clădirea, sursa, responsabilul, valoarea estimată și notele. După salvare se deschide pagina oportunității.",
        },
        {
          label: "Tablă / Listă",
          text: "Două vederi ale acelorași oportunități. Numărul de pe fila Tablă arată oportunitățile deschise.",
        },
        {
          label: "Coloanele etapelor",
          text: "Lead, Calificată, Specificație, Ofertă, Câștigată, Pierdută. Oportunitățile câștigate și pierdute rămân pe tablă 90 de zile.",
        },
        {
          label: "Cardul oportunității",
          text: "Numărul și titlul, clientul sau solicitantul, responsabilul și valoarea estimată. Apăsați pe număr pentru a deschide oportunitatea.",
        },
        {
          label: "Meniul ⋮ și mânerul de tragere",
          text: "Trageți cardul de mânerul din stânga sau deschideți meniul ⋮: „Mutați Mai Sus”, „Mutați Mai Jos” și „Mutați în” altă coloană. În Câștigată cardul nu se poate muta.",
        },
        { label: "Caută", text: "În listă caută după număr, titlu sau client." },
        {
          label: "Etapă, Sursă, Creată",
          text: "Filtrele listei: lasă oportunitățile din etapele, sursele sau zilele de creare alese.",
        },
        {
          label: "Rândul oportunității",
          text: "Numărul, titlul, clientul sau solicitantul, etapa, responsabilul și valoarea estimată. Apăsați pe număr pentru a o deschide.",
        },
      ],
      howTo: [
        {
          title: "Cum înregistrați o cerere nouă",
          steps: [
            "Apăsați „Lead Nou”.",
            "Indicați solicitantul și telefonul sau e-mailul lui. Dacă e deja client în registru, alegeți „Client și Clădire”.",
            "Alegeți sursa (Telefon, Site Web, Recomandare etc.) și, dacă doriți, valoarea estimată și note.",
            "Salvați: lead-ul apare în coloana Lead, iar dvs. ajungeți pe pagina oportunității.",
          ],
        },
        {
          title: "Cum mutați o oportunitate la etapa următoare",
          steps: [
            "Trageți cardul în coloana dorită sau deschideți meniul ⋮ și alegeți „Mutați în”.",
            "Pentru Calificată și Specificație oportunitatea trebuie să aibă client și clădire. Lead-ul le primește cu butonul „Califică” de pe pagina oportunității.",
            "În Ofertă se poate muta doar după ce are cel puțin un bloc în specificația ascensoarelor.",
          ],
          note: "Câștigată se pune singură când oferta e aprobată sau se creează un contract de vânzare.",
        },
        {
          title: "Cum marcați o oportunitate pierdută",
          steps: [
            "Trageți cardul în coloana Pierdută sau alegeți-o în meniul ⋮.",
            "Scrieți motivul: fără el oportunitatea nu se închide.",
            "Ca s-o readuceți, deschideți-o și apăsați „Redeschide”.",
          ],
        },
      ],
      statuses: [
        {
          label: "Lead",
          text: "O cerere nouă. Poate avea doar numele solicitantului, fără client.",
        },
        { label: "Calificată", text: "Oportunitatea are client și clădire din registru." },
        { label: "Specificație", text: "Aflăm de la client ce ascensoare îi trebuie." },
        { label: "Ofertă", text: "Oferta comercială se pregătește sau așteaptă aprobarea." },
        { label: "Câștigată", text: "Oferta a fost aprobată și s-a creat contractul de vânzare." },
        { label: "Pierdută", text: "Oportunitatea e închisă cu motiv. Se poate redeschide." },
      ],
      mistakes: [
        {
          problem: "Cardul nu se mută și apare un mesaj de eroare.",
          fix: "Lipsesc date pentru etapa respectivă: calificați lead-ul (client și clădire) sau adăugați specificația ascensoarelor înainte de Ofertă.",
        },
        {
          problem: "Lipsesc butonul „Lead Nou” și meniul ⋮.",
          fix: "Aveți acces doar pentru vizualizare. Cereți administratorului dreptul de a lucra cu vânzările.",
        },
      ],
    },
    en: {
      title: "Leads and Offers",
      captions: [
        "The sales board: opportunities in the stage columns, the New Lead button and a card's move menu.",
        "The same opportunities as a list: the search, the filters and the rows.",
      ],
      purpose:
        "Every opportunity to sell and install elevators, from the first call to a won contract. Each opportunity sits in the column of its stage and moves on as the work with the client goes ahead.",
      access: [
        "Sales, Management, Administrator, Legal and the Global Admin see it.",
        "Sales, Management, the Administrator and the Global Admin add leads and move or change opportunities. Everyone else sees the board read-only.",
        "Offers are approved by those with the right to approve them: by default Management and the Global Admin.",
      ],
      screen: [
        {
          label: "New Lead",
          text: "Opens the new lead form: the prospect or the client and building, the source, the owner, the estimated value and notes. Saving opens the opportunity's page.",
        },
        {
          label: "Board / List",
          text: "Two views of the same opportunities. The number on the Board tab counts the open ones.",
        },
        {
          label: "Stage columns",
          text: "Lead, Qualified, Specification, Offer, Won, Lost. Won and lost opportunities stay on the board for 90 days.",
        },
        {
          label: "Opportunity card",
          text: "Number and title, the client or prospect, the owner and the estimated value. Click the number to open the opportunity.",
        },
        {
          label: "⋮ menu and drag handle",
          text: "Drag the card by the handle on its left, or open the ⋮ menu: Move Up, Move Down and Move to another column. Nothing is moved into Won by hand.",
        },
        { label: "Search", text: "In the list, finds a number, a title or a client." },
        {
          label: "Stage, Source, Created",
          text: "The list's filters: keep the opportunities of chosen stages, sources or creation days.",
        },
        {
          label: "Opportunity row",
          text: "Number, title, client or prospect, stage, owner and estimated value. Click the number to open it.",
        },
      ],
      howTo: [
        {
          title: "How to record a new enquiry",
          steps: [
            "Click “New Lead”.",
            "Give the prospect and a phone or an email. If it is already a client in the register, pick “Client and Building” instead.",
            "Choose the source (Phone, Website, Referral and so on), and optionally the estimated value and notes.",
            "Save: the lead appears in the Lead column and its page opens.",
          ],
        },
        {
          title: "How to move an opportunity to the next stage",
          steps: [
            "Drag the card to the column, or open the ⋮ menu and choose “Move to”.",
            "Qualified and Specification need a client and a building. A lead gets them with “Qualify” on its page.",
            "An opportunity enters Offer only once it has at least one elevator specification block.",
          ],
          note: "Won is set by itself when an offer is approved or a sales contract is made by hand.",
        },
        {
          title: "How to mark an opportunity lost",
          steps: [
            "Drag the card to the Lost column, or choose it in the ⋮ menu.",
            "Write the reason: the opportunity does not close without one.",
            "To bring it back, open it and click “Reopen”.",
          ],
        },
      ],
      statuses: [
        {
          label: "Lead",
          text: "A new enquiry. It may hold only the prospect's name, without a client.",
        },
        {
          label: "Qualified",
          text: "The opportunity has a client and a building from the register.",
        },
        { label: "Specification", text: "Finding out from the client which elevators they need." },
        { label: "Offer", text: "An offer is being prepared or waits for approval." },
        { label: "Won", text: "The offer was approved and a sales contract was made." },
        { label: "Lost", text: "Closed with a reason. It can be reopened." },
      ],
      mistakes: [
        {
          problem: "A card does not move and an error message appears.",
          fix: "The stage needs more data: qualify the lead (client and building), or add an elevator specification before Offer.",
        },
        {
          problem: "There is no “New Lead” button and no ⋮ menu.",
          fix: "Your access is read-only. Ask an administrator for the right to work in sales.",
        },
      ],
    },
  },
};
