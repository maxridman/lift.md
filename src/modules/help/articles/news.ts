import type { HelpArticle } from "../engine/article";

/** Overview > News: CRM versions and company news (ADR-100, step 4). */
export const news: HelpArticle = {
  id: "news",
  section: "overview",
  routes: ["/news", "/news/[id]", "/news/version/[name]"],
  permissions: ["news.read"],
  related: ["suggestions"],
  guides: [
    {
      id: "write-news",
      howTo: 1,
      permissions: ["news.propose"],
      steps: [
        { textStep: 0, page: "/news", target: "news.new" },
        { textStep: 1, page: "/news", target: "news-post.kind" },
        { textStep: 4, page: "/news", target: "news-post.action" },
        { textStep: 4, page: "/news", target: "news-post.submit" },
      ],
    },
    {
      id: "publish-news",
      howTo: 2,
      permissions: ["news.publish"],
      steps: [
        { textStep: 0, page: "/news", target: "news.tab.proposed" },
        { textStep: 1, page: "/news", target: "news.list" },
        { textStep: 2, page: "/news/[id]", target: "news.publish" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Новости",
      purpose:
        "Здесь видно, что нового появилось в CRM в каждой версии, и новости компании. Одна новость о версии содержит все её изменения со ссылками на справку. Важные новости закрепляются наверху, и каждый подтверждает, что прочитал их.",
      access: [
        "Читать новости может любой сотрудник.",
        "Главный администратор, администратор и руководство публикуют новости сразу.",
        "Все остальные пишут новость и отправляют её на утверждение. Её увидят все, когда её опубликует один из них.",
      ],
      screen: [
        {
          label: "Все / Обновления CRM / Новости Компании / Важные",
          text: "Все новости или только один тип.",
        },
        {
          label: "На Утверждении",
          text: "Только у публикующих: новости, которые сотрудники предложили и ждут решения.",
        },
        {
          label: "Мои Черновики и Предложения",
          text: "Ваши черновики, новости на утверждении и отклонённые новости с причиной.",
        },
        {
          label: "Новая Новость",
          text: "Открывает форму. Публикующие могут опубликовать сразу, остальные отправляют на утверждение.",
        },
        {
          label: "Отметить Все Прочитанными",
          text: "Убирает точку «не прочитано» со всех новостей. Важные новости всё равно нужно подтвердить на их странице.",
        },
        {
          label: "Строка новости",
          text: "Точка значит «не прочитано». Тип, дата, «Закреплено» для важных. Нажмите, чтобы открыть.",
        },
        {
          label: "Что Нового",
          text: "Карточка с последними новостями на главной странице, в «Обзоре» и в телефоне.",
        },
      ],
      howTo: [
        {
          title: "Как узнать, что нового в CRM",
          steps: [
            "После обновления CRM при входе откроется окно «Что нового в CRM» со всеми изменениями версии.",
            "У каждого изменения есть ссылка «Как пользоваться»: она открывает справку этого окна.",
            "Нажмите «Понятно». Окно больше не откроется, а новость останется в разделе «Новости».",
          ],
          note: "Если изменение сделали по вашему запросу на улучшение, рядом будет написано «Предложил(а)» с вашим именем.",
        },
        {
          title: "Как написать новость компании",
          steps: [
            "Нажмите «Новая Новость».",
            "Выберите тип: «Новость Компании» или «Важно».",
            "Напишите заголовок и текст на своём языке. Другие языки необязательны.",
            "Для важной новости укажите, до какого дня она закреплена наверху. По желанию добавьте картинку.",
            "Выберите «Опубликовать сейчас», «Отправить на утверждение» или «Сохранить черновик» и нажмите «Сохранить».",
          ],
          note: "Важная новость приходит всем в колокольчик и в Telegram, если он подключён.",
        },
        {
          title: "Как утвердить или отклонить предложенную новость",
          steps: [
            "Откройте уведомление или вкладку «На Утверждении».",
            "Откройте новость. При необходимости нажмите «Изменить Новость», чтобы поправить текст.",
            "Нажмите «Опубликовать» или «Отклонить» и напишите причину. Автор получит уведомление.",
          ],
        },
        {
          title: "Как подтвердить, что вы прочитали важную новость",
          steps: ["Откройте важную новость.", "Прочитайте её и нажмите «Я Прочитал»."],
          note: "Автор и публикующие видят на странице новости, кто уже прочитал её, а кто ещё нет.",
        },
      ],
      statuses: [
        { label: "Черновик", text: "Видит только автор. Его можно доделать позже." },
        { label: "На Утверждении", text: "Ждёт, пока её опубликует руководство." },
        { label: "Опубликована", text: "Её видят все." },
        { label: "Отклонена", text: "Не будет опубликована. Причину видит автор." },
        { label: "В Архиве", text: "Убрана из новостей. Остаётся в журнале аудита." },
      ],
      mistakes: [
        {
          problem: "Окно «Что нового в CRM» открывается снова.",
          fix: "Нажмите «Понятно» в окне: только так оно отмечается прочитанным.",
        },
        {
          problem: "Я не вижу кнопку «Опубликовать».",
          fix: "Публикуют только главный администратор, администратор и руководство. Отправьте новость на утверждение.",
        },
      ],
    },
    ro: {
      title: "Noutăți",
      purpose:
        "Aici se vede ce este nou în CRM în fiecare versiune și noutățile companiei. O singură noutate despre versiune conține toate schimbările ei, cu legături spre ajutor. Noutățile importante se fixează sus și fiecare confirmă că le-a citit.",
      access: [
        "Orice angajat poate citi noutățile.",
        "Administratorul Global, Administratorul și Conducerea publică direct.",
        "Toți ceilalți scriu o noutate și o trimit spre aprobare. Toți o văd după ce unul dintre ei o publică.",
      ],
      screen: [
        {
          label: "Toate / Actualizări CRM / Noutățile Companiei / Importante",
          text: "Toate noutățile sau doar un tip.",
        },
        {
          label: "Spre Aprobare",
          text: "Doar pentru cei care publică: noutățile propuse de angajați care așteaptă o decizie.",
        },
        {
          label: "Ciornele și Propunerile Mele",
          text: "Ciornele dvs., noutățile spre aprobare și cele respinse, cu motivul.",
        },
        {
          label: "Noutate Nouă",
          text: "Deschide formularul. Cei care publică o pot publica imediat, ceilalți o trimit spre aprobare.",
        },
        {
          label: "Marchează Toate Ca Citite",
          text: "Scoate punctul „necitită” de pe toate noutățile. Noutățile importante trebuie totuși confirmate pe pagina lor.",
        },
        {
          label: "Rândul noutății",
          text: "Punctul înseamnă „necitită”. Tipul, data, „Fixată” pentru cele importante. Apăsați pentru a o deschide.",
        },
        {
          label: "Ce E Nou",
          text: "Cardul cu ultimele noutăți pe pagina principală, în Prezentare generală și pe telefon.",
        },
      ],
      howTo: [
        {
          title: "Cum aflați ce este nou în CRM",
          steps: [
            "După o actualizare a CRM, la intrare se deschide fereastra „Ce este nou în CRM” cu toate schimbările versiunii.",
            "Fiecare schimbare are legătura „Cum se folosește”, care deschide ajutorul ferestrei respective.",
            "Apăsați „Am Înțeles”. Fereastra nu se mai deschide, iar noutatea rămâne în Noutăți.",
          ],
          note: "Dacă schimbarea s-a făcut la cererea dvs. de îmbunătățire, alături scrie „Propus de” cu numele dvs.",
        },
        {
          title: "Cum scrieți o noutate a companiei",
          steps: [
            "Apăsați „Noutate Nouă”.",
            "Alegeți tipul: „Noutatea Companiei” sau „Important”.",
            "Scrieți titlul și textul în limba dvs. Celelalte limbi sunt opționale.",
            "Pentru o noutate importantă indicați până în ce zi rămâne fixată sus. Dacă vreți, adăugați o imagine.",
            "Alegeți „Publică acum”, „Trimite spre aprobare” sau „Păstrează ca ciornă” și apăsați „Salvează”.",
          ],
          note: "O noutate importantă ajunge la toți în clopoțel și în Telegram, dacă este conectat.",
        },
        {
          title: "Cum aprobați sau respingeți o noutate propusă",
          steps: [
            "Deschideți notificarea sau fila „Spre Aprobare”.",
            "Deschideți noutatea. Dacă e nevoie, apăsați „Editează Noutatea” pentru a corecta textul.",
            "Apăsați „Publică” sau „Respinge” și scrieți motivul. Autorul primește o notificare.",
          ],
        },
        {
          title: "Cum confirmați că ați citit o noutate importantă",
          steps: ["Deschideți noutatea importantă.", "Citiți-o și apăsați „Am Citit”."],
          note: "Autorul și cei care publică văd pe pagina noutății cine a citit-o și cine încă nu.",
        },
      ],
      statuses: [
        { label: "Ciornă", text: "O vede doar autorul. Se poate termina mai târziu." },
        { label: "Spre Aprobare", text: "Așteaptă să fie publicată de conducere." },
        { label: "Publicată", text: "O văd toți." },
        { label: "Respinsă", text: "Nu va fi publicată. Autorul vede motivul." },
        { label: "Arhivată", text: "Scoasă din noutăți. Rămâne în jurnalul de audit." },
      ],
      mistakes: [
        {
          problem: "Fereastra „Ce este nou în CRM” se deschide din nou.",
          fix: "Apăsați „Am Înțeles” în fereastră: doar așa se marchează ca citită.",
        },
        {
          problem: "Nu văd butonul „Publică”.",
          fix: "Publică doar Administratorul Global, Administratorul și Conducerea. Trimiteți noutatea spre aprobare.",
        },
      ],
    },
    en: {
      title: "News",
      purpose:
        "Here you see what is new in the CRM in each version, and company news. One news item per version holds all its changes, with links to help. Important news is pinned on top, and everyone confirms they have read it.",
      access: [
        "Any staff member can read the news.",
        "The Global Admin, Admin and Management publish news directly.",
        "Everyone else writes a news item and sends it for approval. Everyone sees it once one of them publishes it.",
      ],
      screen: [
        {
          label: "All / CRM Updates / Company News / Important",
          text: "All news, or only one kind.",
        },
        {
          label: "Waiting for Approval",
          text: "Only for publishers: news that staff proposed, waiting for a decision.",
        },
        {
          label: "My Drafts and Proposals",
          text: "Your drafts, your news waiting for approval, and declined news with the reason.",
        },
        {
          label: "New News Item",
          text: "Opens the form. Publishers can publish at once; everyone else sends it for approval.",
        },
        {
          label: "Mark All as Read",
          text: "Clears the unread dot from every item. Important news still has to be confirmed on its own page.",
        },
        {
          label: "News row",
          text: "The dot means unread. Kind, date, and Pinned for Important news. Press it to open the item.",
        },
        {
          label: "What's New",
          text: "The card with the latest news on Home, on the Overview and on the phone.",
        },
      ],
      howTo: [
        {
          title: "How to see what is new in the CRM",
          steps: [
            "After a CRM update, the What's new in the CRM window opens when you sign in, with every change of the version.",
            "Each change has a How to use link that opens the help of that window.",
            "Press Got It. The window won't open again, and the item stays in News.",
          ],
          note: "If a change came from your improvement request, it says Suggested by with your name.",
        },
        {
          title: "How to write company news",
          steps: [
            "Press New News Item.",
            "Choose the kind: Company News or Important.",
            "Write the title and text in your language. The other languages are optional.",
            "For Important news, set the day it stays pinned until. Add a picture if you like.",
            "Choose Publish now, Send for approval or Keep as draft, and press Save.",
          ],
          note: "Important news reaches everyone in the bell, and in Telegram if it is connected.",
        },
        {
          title: "How to approve or decline proposed news",
          steps: [
            "Open the notice or the Waiting for Approval tab.",
            "Open the item. If needed, press Edit News Item to correct the text.",
            "Press Publish, or Decline and write why. The author gets a notice.",
          ],
        },
        {
          title: "How to confirm you have read Important news",
          steps: ["Open the Important item.", "Read it and press I Have Read It."],
          note: "The author and publishers see on the item's page who has read it and who hasn't yet.",
        },
      ],
      statuses: [
        { label: "Draft", text: "Only the author sees it. It can be finished later." },
        { label: "Waiting for Approval", text: "Waiting for Management to publish it." },
        { label: "Published", text: "Everyone sees it." },
        { label: "Declined", text: "It won't be published. The author sees the reason." },
        { label: "Archived", text: "Taken out of the news. It stays in the audit log." },
      ],
      mistakes: [
        {
          problem: "The What's new in the CRM window opens again.",
          fix: "Press Got It in the window: only that marks it as read.",
        },
        {
          problem: "I don't see the Publish button.",
          fix: "Only the Global Admin, Admin and Management publish. Send your item for approval.",
        },
      ],
    },
  },
};
