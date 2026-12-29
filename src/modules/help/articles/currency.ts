import type { HelpArticle } from "../engine/article";

/** Overview > Exchange Rates and the top bar's rates (ADR-107). */
export const currency: HelpArticle = {
  id: "currency",
  section: "overview",
  routes: ["/currency"],
  permissions: ["currency.read"],
  related: ["purchase-requests", "sales-contracts"],
  screenshots: ["page", "bar"],
  guides: [
    {
      id: "count-currency",
      howTo: 0,
      permissions: ["currency.read"],
      steps: [
        { textStep: 0, page: "/currency", target: "currency.operation" },
        { textStep: 1, page: "/currency", target: "currency.code" },
        { textStep: 2, page: "/currency", target: "currency.amount" },
      ],
    },
    {
      id: "set-bank-rates",
      howTo: 1,
      permissions: ["currency.manage"],
      steps: [
        { textStep: 0, page: "/currency", target: "currency.set-bank" },
        { textStep: 1, page: "/currency", target: "bank-rates.rates" },
        { textStep: 2, page: "/currency", target: "bank-rates.submit" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Курсы Валют",
      captions: [
        "Страница «Курсы Валют»: курс в верхней панели, последние курсы, калькулятор, кнопка «Вписать Курс Банка» и график.",
        "Окно, которое открывается по нажатию на курс в верхней панели.",
      ],
      purpose:
        "Курс валют для договоров и расчётов. Договоры составляются по курсу FinComBank, филиал № 3, поэтому он показан рядом с официальным курсом Национального банка.",
      access: [
        "Курсы и калькулятор видят все сотрудники.",
        "CRM берёт курс FinComBank сама. Исправить его могут Бухгалтерия, Администратор и Главный Администратор.",
      ],
      screen: [
        {
          label: "Курс в верхней панели",
          text: "Виден в каждом окне: сколько стоят евро и доллар, когда банк их продаёт, с двумя цифрами после запятой. Полный курс в открывшемся окне и на странице. Пока курса FinComBank на сегодня нет, показан курс Национального банка с пометкой «НБМ». На телефоне виден только евро. Нажатие открывает все курсы и калькулятор.",
        },
        {
          label: "Последние Курсы",
          text: "«Нацбанк» — официальный курс, CRM берёт его сама каждое утро. «Банк Покупает» и «Банк Продаёт» — курс кассы FinComBank, филиал № 3: CRM обновляет его каждый рабочий час через сервис AllRatesToday. Под таблицей сказано, какие курсы вписаны вручную. Дата под цифрой значит, что курс не сегодняшний.",
        },
        {
          label: "Калькулятор",
          text: "Пересчитывает валюту в леи и обратно. «Покупаем Валюту» считает по курсу, по которому банк продаёт, «Продаём Валюту» — по которому покупает.",
        },
        {
          label: "Вписать Курс Банка",
          text: "Открывает форму с курсами покупки и продажи на день, если нужен другой курс или CRM его не получила. Кнопку видят только те, кто может исправить курс.",
        },
        {
          label: "История Курсов",
          text: "График выбранной валюты за неделю, 30 дней, квартал или год: курс Нацбанка и курсы, по которым банк продаёт и покупает. Наведите на график, чтобы увидеть курс дня. Ниже те же дни таблицей, например для договора, подписанного раньше.",
        },
      ],
      howTo: [
        {
          title: "Как посчитать сумму в леях или в валюте",
          steps: [
            "В калькуляторе выберите операцию: покупаем валюту, продаём или считаем по курсу Нацбанка.",
            "Выберите валюту.",
            "Впишите сумму в одно из двух полей: второе посчитается само.",
          ],
          note: "То же окно открывается по нажатию на курс в верхней панели.",
        },
        {
          title: "Как вписать курс FinComBank вручную",
          steps: [
            "Нажмите «Вписать Курс Банка».",
            "Впишите курс покупки и продажи банка, филиал № 3. Ненужные валюты оставьте пустыми.",
            "Сохраните: курс сразу появится в верхней панели у всех.",
          ],
          note: "Ошиблись — впишите курс на тот же день ещё раз; валюты с пустыми полями не изменятся. Вписанный курс CRM на этот день уже не меняет. Кто и что вписал, остаётся в журнале.",
        },
      ],
      mistakes: [
        {
          problem: "В верхней панели «НБМ», а не FinComBank.",
          fix: "Курс FinComBank на сегодня ещё не получен: CRM читает его с понедельника по субботу с 9 до 18 часов. Если он нужен раньше, впишите его вручную.",
        },
        {
          problem: "Не сохраняется: курс продажи ниже курса покупки.",
          fix: "Числа перепутаны местами. Банк продаёт валюту дороже, чем покупает.",
        },
      ],
    },
    ro: {
      title: "Cursuri Valutare",
      captions: [
        "Pagina Cursuri Valutare: cursul din bara de sus, ultimele cursuri, calculatorul, butonul Introdu Cursul Băncii și graficul.",
        "Fereastra care se deschide la un clic pe cursul din bara de sus.",
      ],
      purpose:
        "Cursul valutar pentru contracte și calcule. Contractele se fac la cursul FinComBank, sucursala nr. 3, de aceea el apare lângă cursul oficial al Băncii Naționale.",
      access: [
        "Cursurile și calculatorul le văd toți angajații.",
        "CRM ia singur cursul FinComBank. Îl pot corecta Contabilitate, Administrator și Administrator Global.",
      ],
      screen: [
        {
          label: "Cursul din bara de sus",
          text: "Se vede în fiecare fereastră: cât costă euro și dolarul când banca le vinde, cu două zecimale. Cursul complet este în fereastra care se deschide și pe pagină. Cât timp lipsește cursul FinComBank de azi, apare cel al Băncii Naționale, cu „BNM”. Pe telefon se vede doar euro. Un clic deschide toate cursurile și calculatorul.",
        },
        {
          label: "Ultimele Cursuri",
          text: "„Banca Națională” e cursul oficial, luat de CRM în fiecare dimineață. „Banca Cumpără” și „Banca Vinde” sunt cursul casei FinComBank, sucursala nr. 3: CRM îl actualizează în fiecare oră de lucru prin serviciul AllRatesToday. Sub tabel scrie ce cursuri au fost introduse manual. O dată sub cifră înseamnă că acel curs nu e de azi.",
        },
        {
          label: "Calculator",
          text: "Trece valuta în lei și invers. „Cumpărăm Valută” folosește cursul la care banca vinde, „Vindem Valută” pe cel la care cumpără.",
        },
        {
          label: "Introdu Cursul Băncii",
          text: "Deschide formularul cu cursul de cumpărare și de vânzare pentru o zi, dacă trebuie alt curs sau CRM nu l-a primit. Butonul îl văd doar cei care pot corecta cursul.",
        },
        {
          label: "Istoricul Cursurilor",
          text: "Graficul valutei alese pe o săptămână, 30 de zile, un trimestru sau un an: cursul Băncii Naționale și cursurile la care banca vinde și cumpără. Treceți cu mouse-ul peste grafic pentru cursul zilei. Mai jos, aceleași zile în tabel, de exemplu pentru un contract semnat mai devreme.",
        },
      ],
      howTo: [
        {
          title: "Cum calculați o sumă în lei sau în valută",
          steps: [
            "În calculator alegeți operațiunea: cumpărăm valută, vindem sau calculăm la cursul Băncii Naționale.",
            "Alegeți valuta.",
            "Introduceți suma într-unul din cele două câmpuri: celălalt se calculează singur.",
          ],
          note: "Aceeași fereastră se deschide la un clic pe cursul din bara de sus.",
        },
        {
          title: "Cum introduceți manual cursul FinComBank",
          steps: [
            "Apăsați „Introdu Cursul Băncii”.",
            "Introduceți cursul de cumpărare și de vânzare al băncii, sucursala nr. 3. Valutele de care nu aveți nevoie rămân goale.",
            "Salvați: cursul apare imediat în bara de sus la toți.",
          ],
          note: "Ați greșit? Introduceți din nou cursul pentru aceeași zi; valutele lăsate goale nu se schimbă. CRM nu mai schimbă cursul introdus pentru acea zi. Cine și ce a introdus rămâne în jurnal.",
        },
      ],
      mistakes: [
        {
          problem: "În bara de sus scrie „BNM”, nu FinComBank.",
          fix: "Cursul FinComBank de azi încă nu a fost primit: CRM îl citește de luni până sâmbătă, între orele 9 și 18. Dacă vă trebuie mai devreme, introduceți-l manual.",
        },
        {
          problem: "Nu se salvează: cursul de vânzare e mai mic decât cel de cumpărare.",
          fix: "Cifrele sunt inversate. Banca vinde valuta mai scump decât o cumpără.",
        },
      ],
    },
    en: {
      title: "Exchange Rates",
      captions: [
        "The Exchange Rates page: the rate in the top bar, the latest rates, the calculator, the Set Bank Rates button and the chart.",
        "The window that opens from the rate in the top bar.",
      ],
      purpose:
        "Exchange rates for contracts and sums. Contracts follow FinComBank's rate, branch no. 3, so it is shown beside the National Bank's official rate.",
      access: [
        "Everyone on staff sees the rates and the calculator.",
        "The CRM reads FinComBank's rate by itself. Accounting, Administrator and the Global Admin can correct it.",
      ],
      screen: [
        {
          label: "The rate in the top bar",
          text: "In every window: what the euro and the dollar cost when the bank sells them, with two decimals. The full rate is in the window it opens and on the page. While there is no FinComBank rate for today, it shows the National Bank's, marked NBM. On a phone only the euro is shown. A click opens all rates and the calculator.",
        },
        {
          label: "Latest Rates",
          text: "National Bank is the official rate, which the CRM reads every morning. Bank Buys and Bank Sells are the cash desk rate of FinComBank, branch no. 3: the CRM updates it every working hour through the AllRatesToday service. Under the table it says which rates were entered by hand. A date under a figure means that rate is not today's.",
        },
        {
          label: "Calculator",
          text: "Turns currency into lei and back. We Buy Currency counts by the rate the bank sells at, We Sell Currency by the rate it buys at.",
        },
        {
          label: "Set Bank Rates",
          text: "Opens the form with the buying and selling rates of a day, for when you need another rate or the CRM didn't get one. Only those who can correct the rate see the button.",
        },
        {
          label: "Rate History",
          text: "A chart of the chosen currency over a week, 30 days, a quarter or a year: the National Bank's rate and the rates the bank sells and buys at. Point at the chart to see a day's rate. Below it are the same days in a table, for example for a contract signed earlier.",
        },
      ],
      howTo: [
        {
          title: "How to count an amount in lei or in currency",
          steps: [
            "In the calculator choose the operation: we buy currency, we sell it, or the National Bank's rate.",
            "Choose the currency.",
            "Type the amount in one of the two fields: the other is counted for you.",
          ],
          note: "The same window opens from the rate in the top bar.",
        },
        {
          title: "How to enter FinComBank's rate by hand",
          steps: [
            "Click “Set Bank Rates”.",
            "Enter the bank's buying and selling rates, branch no. 3. Leave the currencies you don't need empty.",
            "Save: the rate shows in everyone's top bar at once.",
          ],
          note: "Made a mistake? Enter the rate for the same day again; currencies left empty don't change. The CRM no longer changes a rate you entered for that day. Who entered what stays in the audit log.",
        },
      ],
      mistakes: [
        {
          problem: "The top bar says NBM, not FinComBank.",
          fix: "Today's FinComBank rate hasn't arrived yet: the CRM reads it from Monday to Saturday between 9:00 and 18:00. If you need it earlier, enter it by hand.",
        },
        {
          problem: "It doesn't save: the selling rate is below the buying rate.",
          fix: "The figures are swapped. The bank sells a currency for more than it buys it.",
        },
      ],
    },
  },
};
