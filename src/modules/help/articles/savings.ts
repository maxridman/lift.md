import type { HelpArticle } from "../engine/article";

/** Procurement > Savings: what choosing quotes saved in a year (ADR-109). */
export const savings: HelpArticle = {
  id: "savings",
  section: "projects",
  routes: ["/procurement/savings"],
  permissions: ["procurement.read", "procurement.quote.read"],
  related: ["purchase-requests", "suppliers"],
  screenshots: ["report"],
  text: {
    ru: {
      title: "Экономия",
      captions: [
        "Экономия за год: сумма, сколько стоили эти позиции, сколько не посчитано и каждая позиция с тем, с чем её сравнили.",
      ],
      purpose:
        "Показывает, сколько дал выбор предложений: цену заказанных деталей против прошлой покупки того же номера или молдавской цены. Это оценка для снабжения и руководства, а не бухгалтерские данные.",
      access: [
        "Видят те, кто видит цены закупок: Закупки, Бухгалтерия, Руководство, Администратор и Главный Администратор.",
      ],
      screen: [
        {
          label: "Сэкономлено",
          text: "Сумма по посчитанным позициям за год. Если где-то вышло дороже, эта разница вычитается.",
        },
        {
          label: "Стоимость Этих Позиций",
          text: "Их стоимость с доставкой и НДС: по «Сумме Оплаты», а пока её нет, по выбранному предложению.",
        },
        {
          label: "Позиции Без Расчёта",
          text: "Сколько позиций не посчитано и сколько заказов сделано без выбранного предложения.",
        },
        {
          label: "Строка позиции",
          text: "Заявка, день заказа, продавец, стоимость, с чем сравнили и сколько сэкономлено. Если посчитать нельзя, вместо суммы указана причина.",
        },
      ],
      howTo: [
        {
          title: "Как посмотреть, на чём сэкономили",
          steps: [
            "Откройте «Проекты > Снабжение > Экономия».",
            "Посмотрите сумму за год и столбец «Сэкономлено» у каждой позиции.",
            "Нажмите номер заявки, чтобы увидеть все её предложения.",
          ],
          note: "CRM сравнивает с последним заказом того же номера детали, а если его нет, с самым дешёвым молдавским предложением в той же заявке. Лишние штуки из-за минимального заказа считаются расходом.",
        },
      ],
      statuses: [],
      mistakes: [
        {
          problem: "У позиции написано «Не с чем сравнить».",
          fix: "Впишите в заявке номер детали и добавьте хотя бы одно предложение из Молдовы до заказа.",
        },
        {
          problem: "У позиции написано «Полная стоимость неизвестна».",
          fix: "В выбранном предложении не заполнены все расходы. Впишите в заявке «Сумму Оплаты».",
        },
      ],
    },
    ro: {
      title: "Economii",
      captions: [
        "Economiile anului: suma, cât au costat aceste poziții, câte nu s-au calculat și fiecare poziție cu ce a fost comparată.",
      ],
      purpose:
        "Arată ce a adus alegerea ofertelor: costul pieselor comandate față de cumpărarea anterioară a aceluiași cod sau de un preț din Moldova. E o estimare pentru aprovizionare și conducere, nu date contabile.",
      access: [
        "O văd cei care văd prețurile de achiziție: Achiziții, Contabilitate, Conducere, Administrator și Administrator Global.",
      ],
      screen: [
        {
          label: "Economisit",
          text: "Suma pozițiilor calculate din an. Dacă undeva a ieșit mai scump, diferența se scade.",
        },
        {
          label: "Costul Acestor Poziții",
          text: "Costul lor cu livrare și TVA: după „Suma Plătită”, iar cât lipsește, după oferta aleasă.",
        },
        {
          label: "Poziții Necalculate",
          text: "Câte poziții nu s-au calculat și câte comenzi s-au făcut fără ofertă aleasă.",
        },
        {
          label: "Rândul poziției",
          text: "Cererea, ziua comenzii, vânzătorul, costul, cu ce s-a comparat și cât s-a economisit. Dacă nu se poate calcula, în locul sumei e motivul.",
        },
      ],
      howTo: [
        {
          title: "Cum vedeți la ce s-a economisit",
          steps: [
            "Deschideți „Proiecte > Aprovizionare > Economii”.",
            "Vedeți suma anului și coloana „Economisit” la fiecare poziție.",
            "Apăsați numărul cererii ca să vedeți toate ofertele ei.",
          ],
          note: "CRM compară cu ultima comandă a aceluiași cod de piesă, iar dacă nu există, cu cea mai ieftină ofertă din Moldova din aceeași cerere. Bucățile în plus din cauza comenzii minime se socotesc cheltuială.",
        },
      ],
      statuses: [],
      mistakes: [
        {
          problem: "La poziție scrie „Nu are cu ce se compara”.",
          fix: "Scrieți în cerere codul piesei și adăugați înainte de comandă cel puțin o ofertă din Moldova.",
        },
        {
          problem: "La poziție scrie „Costul complet nu e cunoscut”.",
          fix: "În oferta aleasă nu sunt completate toate costurile. Scrieți în cerere „Suma Plătită”.",
        },
      ],
    },
    en: {
      title: "Savings",
      captions: [
        "The year's savings: the sum, what these items cost, how many aren't counted, and each item with what it was compared with.",
      ],
      purpose:
        "Shows what choosing quotes brought: the cost of ordered parts against the previous purchase of the same number or a Moldovan price. It is an estimate for procurement and management, not accounting data.",
      access: [
        "Seen by those who see purchase prices: Procurement, Accounting, Management, Administrator and the Global Admin.",
      ],
      screen: [
        {
          label: "Saved",
          text: "The sum of the year's counted items. Where something cost more, the difference is taken off.",
        },
        {
          label: "Cost Of These Items",
          text: "Their cost with delivery and VAT: by the Amount Paid, and until it is typed, by the chosen quote.",
        },
        {
          label: "Items Not Counted",
          text: "How many items aren't counted, and how many orders were placed without a chosen quote.",
        },
        {
          label: "Item row",
          text: "The request, the day of the order, the seller, the cost, what it was compared with and how much was saved. When it can't be counted, the reason stands in place of the sum.",
        },
      ],
      howTo: [
        {
          title: "How to see where money was saved",
          steps: [
            "Open Projects > Procurement > Savings.",
            "Look at the year's sum and the Saved column of each item.",
            "Click a request's number to see all its quotes.",
          ],
          note: "The CRM compares with the last order of the same part number, or without one with the cheapest Moldovan quote on the same request. Extra pieces bought because of a minimum order count as cost.",
        },
      ],
      statuses: [],
      mistakes: [
        {
          problem: "An item says “Nothing to compare with”.",
          fix: "Write the part number on the request and add at least one quote from Moldova before ordering.",
        },
        {
          problem: "An item says “Full cost not known”.",
          fix: "The chosen quote doesn't have every cost. Type the Amount Paid on the request.",
        },
      ],
    },
  },
};
