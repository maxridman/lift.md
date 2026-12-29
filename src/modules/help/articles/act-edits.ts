import type { HelpArticle } from "../engine/article";

/** Finance > Edit Statements: a month's drafts in one grid, sent for approval (ADR-114). */
export const actEdits: HelpArticle = {
  id: "act-edits",
  section: "finance",
  routes: ["/billing/acts"],
  permissions: ["billing.act_edit.write"],
  related: ["act-approvals", "billing-periods", "contracts", "stops"],
  screenshots: ["grid", "elevators"],
  guides: [
    {
      id: "edit-act-prices",
      howTo: 0,
      permissions: ["billing.act_edit.write"],
      steps: [{ textStep: 0, page: "/billing/acts", target: "act-edits.act", look: true }],
    },
    {
      id: "send-act-edits",
      howTo: 3,
      permissions: ["billing.act_edit.write"],
      steps: [{ textStep: 0, page: "/billing/acts", target: "act-edits.send" }],
    },
    {
      id: "delete-act",
      howTo: 4,
      permissions: ["billing.act_edit.write"],
      steps: [{ textStep: 0, page: "/billing/acts", target: "act-edits.delete" }],
    },
  ],
  text: {
    ru: {
      title: "Правка Актов",
      captions: [
        "Таблица актов месяца: месяц и отправка вверху, фильтры, поиск и список актов.",
        "Раскрытый акт: его лифты, цены, дни простоя и пояснение.",
      ],
      purpose:
        "Здесь бухгалтерия исправляет черновики актов прямо в таблице: номер договора, тип здания, сумму, цену за каждый лифт, дни простоя и сами лифты. Правки сохраняются сами и уходят на согласование Руководителю Обслуживания. Акт и договор меняются только после согласования.",
      access: [
        "Править акты могут Бухгалтерия и Главный Администратор.",
        "Согласует правки Руководитель Обслуживания в окне «Правки Актов». Свои правки согласовать нельзя; это может только Главный Администратор.",
      ],
      screen: [
        {
          label: "Месяц и «На согласование»",
          text: "Выбор открытого месяца и отправка правок. Если акты отмечены, отправятся отмеченные, иначе все показанные с правками.",
        },
        {
          label: "Все / Не Проверены / С Правками / Ждут / Возвращены",
          text: "Фильтры с числом актов. «Не Проверены» показывает, что ещё осталось посмотреть.",
        },
        {
          label: "Поиск и итог",
          text: "Поиск по клиенту, договору, адресу или ID лифта. Рядом сколько в месяце актов и лифтов и общая сумма без НДС: зачёркнута нынешняя, жирным та, что будет.",
        },
        {
          label: "Строка акта",
          text: "Клиент (и адрес, если у договора несколько актов), номер договора, тип здания, лифты, дни простоя, сумма, статус и корзина, которая удаляет акт. Поля меняются прямо здесь. Изменённое поле жёлтое, под ним написано, что было.",
        },
        {
          label: "Строка лифта",
          text: "Цена за лифт, дни простоя, тип его здания и корзина, которая убирает лифт из акта. Под новой ценой выберите: «С этого месяца» (меняет цену в договоре) или «Только этот акт».",
        },
        {
          label: "Добавить лифт и пояснение",
          text: "Лифт берётся из реестра (с другого договора того же клиента он перейдёт) или создаётся новый. Если здания ещё нет в реестре, выберите «Новое здание» и впишите адрес и тип: оно появится в реестре после согласования. Если адрес новый для договора, у него будет свой акт; если акт этого адреса уже есть, добавьте лифт в нём. Пояснение увидит Руководитель Обслуживания.",
        },
      ],
      howTo: [
        {
          title: "Как быстро исправить цены",
          steps: [
            "Нажмите «Показать лифты» и щёлкните по цене первого лифта.",
            "Введите цену и нажмите Enter: курсор перейдёт к следующему лифту. Escape отменяет ввод.",
            "Можно вставить столбец цен из Excel: он ляжет вниз от выбранной цены, по одной на лифт.",
          ],
          note: "Перед вставкой проверьте, что лифты на экране идут в том же порядке, что и в Excel.",
        },
        {
          title: "Как исправить дни простоя",
          steps: [
            "Нажмите на дни простоя в строке лифта.",
            "Напишите дни, например 12-16, выберите причину и нажмите «Добавить дни». Первый и последний день входят в простой.",
            "Чтобы убрать простой, нажмите крестик возле него.",
          ],
        },
        {
          title: "Как изменить сразу много актов",
          steps: [
            "Отметьте акты галочками слева.",
            "Нажмите «Изменить у всех выбранных» и выберите: одна цена для каждого лифта, процент или тип здания.",
            "Акты, где всё верно, отметьте и нажмите «Отметить проверенными».",
          ],
        },
        {
          title: "Как отправить правки",
          steps: [
            "Нажмите «На согласование». Акты перейдут в «Ждут», начальник получит уведомление.",
            "Пока решения нет, правки можно «Отозвать» и продолжить.",
            "Возвращённый акт показывает причину: нажмите «Править снова» или «Оставить акт как есть».",
          ],
        },
        {
          title: "Как удалить ненужный акт",
          steps: [
            "Нажмите корзину в конце строки акта. Чтобы удалить несколько, отметьте их и нажмите «Удалить выбранные».",
            "Напишите причину и подтвердите. «Вернуть» отменяет удаление.",
            "Нажмите «На согласование». Акт удалится, когда Руководитель Обслуживания согласует.",
          ],
          note: "Договор остаётся, поэтому при новом формировании месяца акт появится снова. Чтобы актов больше не было, расторгните договор. У исправления утверждённого акта удалится только исправление.",
        },
      ],
      statuses: [
        {
          label: "Проверить / Проверен",
          text: "Ваша отметка, что акт верный. Она снимается сама, если данные акта изменились.",
        },
        {
          label: "Правки",
          text: "В акте есть неотправленные правки и сумма, которая получится с НДС.",
        },
        {
          label: "Ждёт Согласования",
          text: "Правки отправлены. Пока они не решены, акт нельзя утвердить, а месяц закрыть.",
        },
        { label: "Возвращён", text: "Руководитель Обслуживания вернул правки с причиной." },
      ],
      mistakes: [
        {
          problem: "«Эти правки не сохранены» под актом.",
          fix: "Там же написана причина, например дни не подходят к месяцу. Исправьте поле, и правки сохранятся.",
        },
        {
          problem: "Нужного месяца или акта нет.",
          fix: "Здесь только черновики открытых месяцев. Сначала сформируйте месяц в «Месяцы Биллинга»; утверждённый акт откройте и нажмите «Исправить».",
        },
      ],
    },
    ro: {
      title: "Corectarea Actelor",
      captions: [
        "Tabelul actelor lunii: luna și trimiterea sus, filtrele, căutarea și lista actelor.",
        "Un act deschis: ascensoarele lui, prețurile, zilele de oprire și nota.",
      ],
      purpose:
        "Aici contabilitatea corectează ciornele actelor direct în tabel: numărul contractului, tipul clădirii, suma, prețul fiecărui ascensor, zilele de oprire și ascensoarele. Corectările se salvează singure și merg spre aprobare la Șeful Deservirii. Actul și contractul se schimbă doar după aprobare.",
      access: [
        "Actele le pot corecta Contabilitatea și Administratorul Global.",
        "Corectările le aprobă Șeful Deservirii în fereastra „Corectări De Acte”. Propriile corectări nu se pot aproba; poate doar Administratorul Global.",
      ],
      screen: [
        {
          label: "Luna și „Trimite spre aprobare”",
          text: "Alegerea lunii deschise și trimiterea corectărilor. Dacă ați bifat acte, pleacă cele bifate, altfel toate cele corectate afișate.",
        },
        {
          label: "Toate / Neverificate / Corectate / În Așteptare / Returnate",
          text: "Filtre cu numărul de acte. „Neverificate” arată ce a mai rămas de privit.",
        },
        {
          label: "Căutarea și totalul",
          text: "Căutare după client, contract, adresă sau ID-ul ascensorului. Alături: câte acte și ascensoare are luna și suma fără TVA, tăiată cea de acum, cu litere groase cea care va fi.",
        },
        {
          label: "Rândul actului",
          text: "Clientul (și adresa, dacă contractul are mai multe acte), numărul contractului, tipul clădirii, ascensoarele, zilele de oprire, suma, starea și coșul care șterge actul. Câmpurile se schimbă chiar aici. Un câmp schimbat e galben, iar sub el scrie ce era.",
        },
        {
          label: "Rândul ascensorului",
          text: "Prețul, zilele de oprire, tipul clădirii și coșul care scoate ascensorul din act. Sub prețul nou alegeți „Din această lună” (schimbă prețul în contract) sau „Doar acest act”.",
        },
        {
          label: "Adaugă ascensor și nota",
          text: "Ascensorul se ia din registru (de pe alt contract al aceluiași client se mută) sau se creează unul nou. Dacă clădirea nu e încă în registru, alegeți „Clădire nouă” și scrieți adresa și tipul: apare în registru după aprobare. Dacă adresa e nouă pentru contract, va avea actul ei; dacă actul acelei adrese există deja, adăugați ascensorul acolo. Nota o vede Șeful Deservirii.",
        },
      ],
      howTo: [
        {
          title: "Cum corectați repede prețurile",
          steps: [
            "Apăsați „Arată ascensoarele” și faceți clic pe prețul primului ascensor.",
            "Scrieți prețul și apăsați Enter: cursorul trece la următorul ascensor. Escape anulează ce ați scris.",
            "Puteți lipi o coloană de prețuri din Excel: ea coboară de la prețul ales, câte unul pe ascensor.",
          ],
          note: "Înainte de lipire verificați că ascensoarele de pe ecran sunt în aceeași ordine ca în Excel.",
        },
        {
          title: "Cum corectați zilele de oprire",
          steps: [
            "Apăsați zilele de oprire din rândul ascensorului.",
            "Scrieți zilele, de exemplu 12-16, alegeți motivul și apăsați „Adaugă zilele”. Prima și ultima zi sunt incluse.",
            "Ca să scoateți o oprire, apăsați crucea de lângă ea.",
          ],
        },
        {
          title: "Cum schimbați multe acte deodată",
          steps: [
            "Bifați actele din stânga.",
            "Apăsați „Schimbă la toate cele alese” și alegeți: un singur preț pentru fiecare ascensor, un procent sau tipul clădirii.",
            "Actele corecte bifați-le și apăsați „Marchează ca verificate”.",
          ],
        },
        {
          title: "Cum trimiteți corectările",
          steps: [
            "Apăsați „Trimite spre aprobare”. Actele trec în „În Așteptare”, iar șeful primește o notificare.",
            "Cât timp nu există o decizie, puteți apăsa „Retrage” și continua.",
            "Un act returnat arată motivul: apăsați „Corectează din nou” sau „Lasă actul așa cum este”.",
          ],
        },
        {
          title: "Cum ștergeți un act de prisos",
          steps: [
            "Apăsați coșul de la capătul rândului actului. Ca să ștergeți mai multe, bifați-le și apăsați „Șterge cele alese”.",
            "Scrieți motivul și confirmați. „Pune înapoi” anulează ștergerea.",
            "Apăsați „Trimite spre aprobare”. Actul se șterge când aprobă Șeful Deservirii.",
          ],
          note: "Contractul rămâne, deci actul apare din nou când luna este generată iar. Ca să nu mai fie acte, reziliați contractul. La corectarea unui act aprobat se șterge doar corectarea.",
        },
      ],
      statuses: [
        {
          label: "Verifică / Verificat",
          text: "Marcajul dvs. că actul e corect. Dispare singur dacă datele actului s-au schimbat.",
        },
        {
          label: "Corectări",
          text: "Actul are corectări netrimise și suma cu TVA care va rezulta.",
        },
        {
          label: "Așteaptă Aprobarea",
          text: "Corectările au fost trimise. Până la decizie actul nu se poate aproba, iar luna nu se poate închide.",
        },
        { label: "Returnat", text: "Șeful Deservirii a returnat corectările cu un motiv." },
      ],
      mistakes: [
        {
          problem: "„Aceste corectări nu sunt salvate” sub act.",
          fix: "Tot acolo scrie motivul, de exemplu zilele nu se potrivesc cu luna. Reparați câmpul și corectările se salvează.",
        },
        {
          problem: "Luna sau actul nu apare.",
          fix: "Aici sunt doar ciornele lunilor deschise. Generați mai întâi luna în „Luni De Facturare”; un act aprobat deschideți-l și apăsați „Corectează”.",
        },
      ],
    },
    en: {
      title: "Edit Statements",
      captions: [
        "The month's statements in one table: month and sending at the top, filters, search and the list.",
        "An open statement: its elevators, prices, stopped days and note.",
      ],
      purpose:
        "Here accounting corrects draft statements right in the table: contract number, building type, amount, the price of each elevator, stopped days and the elevators themselves. Edits save by themselves and go to the Head Of Servicing for approval. The statement and the contract change only once approved.",
      access: [
        "Accounting and the Global Admin can edit statements.",
        "The Head Of Servicing approves the edits under Statement Edits. Nobody approves their own edits, except the Global Admin.",
      ],
      screen: [
        {
          label: "Month and Send For Approval",
          text: "Picks an open month and sends the edits. With statements ticked, the ticked ones go; otherwise all edited ones shown.",
        },
        {
          label: "All / Not Checked / Edited / Waiting / Returned",
          text: "Filters with counts. Not Checked shows what is still left to look at.",
        },
        {
          label: "Search and total",
          text: "Search by client, contract, address or elevator ID. Next to it, how many statements and elevators the month has and its amount without VAT: today's struck through, the coming one in bold.",
        },
        {
          label: "Statement row",
          text: "Client (and the address, when the contract has several statements), contract number, building type, elevators, stopped days, amount, status and a bin that deletes the statement. The fields change right here. A changed field turns yellow, with the old value under it.",
        },
        {
          label: "Elevator row",
          text: "The elevator's price, stopped days, building type and a bin that takes it off the statement. Under a new price, choose From This Month (changes the contract's price) or This Statement Only.",
        },
        {
          label: "Add elevator and note",
          text: "The elevator comes from the register (from another contract of the same client it moves) or is made new. If its building isn't in the register yet, choose New Building and type its address and type: it joins the register once approved. An address new to the contract gets its own statement; if that address has one already, add the elevator there. The Head Of Servicing sees the note.",
        },
      ],
      howTo: [
        {
          title: "How to correct prices quickly",
          steps: [
            "Press “Show elevators” and click the first elevator's price.",
            "Type the price and press Enter: the cursor goes to the next elevator. Escape takes back what you typed.",
            "You can paste a column of prices from Excel: it fills down from the chosen price, one per elevator.",
          ],
          note: "Before pasting, check that the elevators on screen are in the same order as in Excel.",
        },
        {
          title: "How to correct stopped days",
          steps: [
            "Press the stopped days on the elevator's row.",
            "Type the days, for example 12-16, choose the reason and press “Add days”. The first and last day are included.",
            "To take a stop off, press the cross next to it.",
          ],
        },
        {
          title: "How to change many statements at once",
          steps: [
            "Tick the statements on the left.",
            "Press “Change all ticked” and choose one price for every elevator, a percentage or the building type.",
            "Tick the statements that are right and press “Mark as checked”.",
          ],
        },
        {
          title: "How to send the edits",
          steps: [
            "Press “Send for approval”. The statements move to Waiting and the head gets a notification.",
            "Until there is a decision, you can press “Take back” and go on.",
            "A returned statement shows the reason: press “Edit again” or “Leave statement as it is”.",
          ],
        },
        {
          title: "How to delete a statement you don't need",
          steps: [
            "Press the bin at the end of the statement's row. To delete several, tick them and press “Delete ticked”.",
            "Write the reason and confirm. “Put back” undoes it.",
            "Press “Send for approval”. The statement is deleted once the Head Of Servicing approves.",
          ],
          note: "The contract stays, so the statement comes back when the month is generated again. To stop statements for good, terminate the contract. With a correction of an approved statement, only the correction is deleted.",
        },
      ],
      statuses: [
        {
          label: "Check / Checked",
          text: "Your own mark that the statement is right. It goes away by itself when the statement's data changes.",
        },
        {
          label: "Edits",
          text: "The statement has edits not sent yet, with the total with VAT they give.",
        },
        {
          label: "Waiting For Approval",
          text: "The edits are sent. Until they are decided, the statement can't be approved and the month can't close.",
        },
        { label: "Returned", text: "The Head Of Servicing sent the edits back with a reason." },
      ],
      mistakes: [
        {
          problem: "“These edits are not saved” under a statement.",
          fix: "The reason is written there, for example the days don't fit the month. Correct the field and the edits save.",
        },
        {
          problem: "The month or statement isn't there.",
          fix: "Only drafts of open months are here. Generate the month under Billing Months first; open an approved statement and press “Correct”.",
        },
      ],
    },
  },
};
