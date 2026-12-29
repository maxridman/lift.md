import type { HelpArticle } from "../engine/article";

/** Servicing > Statement Edits To Approve: accounting's edits, decided by the head (ADR-114). */
export const actApprovals: HelpArticle = {
  id: "act-approvals",
  section: "servicing",
  routes: ["/servicing/act-edits"],
  permissions: ["billing.act_edit.approve"],
  related: ["act-edits", "stops", "elevator-board"],
  screenshots: ["list"],
  guides: [
    {
      id: "approve-act-edits",
      howTo: 0,
      permissions: ["billing.act_edit.approve"],
      steps: [
        { textStep: 1, page: "/servicing/act-edits", target: "act-approvals.approve-ticked" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Правки Актов",
      captions: [
        "Правки на согласование: выбор нескольких актов, карточка акта с правками и кнопки.",
      ],
      purpose:
        "Сюда приходят правки актов от бухгалтерии: цены, дни простоя, лифты, номер договора и тип здания. Видно, что было, что станет и как изменится сумма. Пока вы не согласуете, в акте и договоре ничего не меняется.",
      access: [
        "Согласуют правки Руководитель Обслуживания и Главный Администратор.",
        "Свои правки согласовать нельзя; это может только Главный Администратор.",
      ],
      screen: [
        {
          label: "Согласовать выбранные",
          text: "Согласует сразу все отмеченные акты. Перед этим показана общая сумма: сколько было и сколько станет.",
        },
        {
          label: "Выбрать все и поиск",
          text: "Отмечает все показанные акты. Поиск по клиенту, договору, адресу или ID лифта.",
        },
        {
          label: "Карточка акта",
          text: "Клиент, договор, кто и когда отправил, сумма с НДС до и после. Ниже каждая правка: зачёркнуто старое, жирным новое, и пояснение бухгалтерии. «Удалить акт» удаляет черновик целиком, причина написана рядом.",
        },
        {
          label: "Вернуть и Согласовать",
          text: "«Согласовать» применяет правки сразу. «Вернуть» отправляет их назад с вашей причиной.",
        },
      ],
      howTo: [
        {
          title: "Как согласовать много актов сразу",
          steps: [
            "Просмотрите карточки и нажмите «Выбрать все» или отметьте нужные акты.",
            "Нажмите «Согласовать выбранные», проверьте общую сумму и подтвердите.",
          ],
        },
        {
          title: "Как согласовать только часть правок",
          steps: [
            "В карточке снимите галочку с правки, с которой не согласны. Сумма пересчитается.",
            "Нажмите «Согласовать отмеченные» и напишите причину. Остальные правки вернутся в бухгалтерию.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "«Данные акта изменились, сумма пересчитана».",
          fix: "После отправки изменился простой, запчасть или цена. На карточке уже новая сумма: проверьте её и согласуйте ещё раз.",
        },
        {
          problem: "«Данные акта изменились после этой правки».",
          fix: "Правка устарела. Верните её: бухгалтерия сделает её заново.",
        },
      ],
    },
    ro: {
      title: "Corectări De Acte",
      captions: [
        "Corectări de aprobat: alegerea mai multor acte, cardul actului cu corectările și butoanele.",
      ],
      purpose:
        "Aici ajung corectările actelor de la contabilitate: prețuri, zile de oprire, ascensoare, numărul contractului și tipul clădirii. Se vede ce era, ce va fi și cum se schimbă suma. Până nu aprobați, în act și în contract nu se schimbă nimic.",
      access: [
        "Corectările le aprobă Șeful Deservirii și Administratorul Global.",
        "Propriile corectări nu se pot aproba; poate doar Administratorul Global.",
      ],
      screen: [
        {
          label: "Aprobă cele alese",
          text: "Aprobă deodată toate actele bifate. Înainte arată suma totală: cât era și cât va fi.",
        },
        {
          label: "Alege toate și căutarea",
          text: "Bifează toate actele afișate. Căutare după client, contract, adresă sau ID-ul ascensorului.",
        },
        {
          label: "Cardul actului",
          text: "Clientul, contractul, cine și când a trimis, suma cu TVA înainte și după. Mai jos fiecare corectare: tăiat ce era, cu litere groase ce va fi, și nota contabilității. „Șterge actul” șterge toată ciorna, motivul e alături.",
        },
        {
          label: "Returnează și Aprobă",
          text: "„Aprobă” aplică imediat corectările. „Returnează” le trimite înapoi cu motivul dvs.",
        },
      ],
      howTo: [
        {
          title: "Cum aprobați multe acte deodată",
          steps: [
            "Priviți cardurile și apăsați „Alege toate” sau bifați actele dorite.",
            "Apăsați „Aprobă cele alese”, verificați suma totală și confirmați.",
          ],
        },
        {
          title: "Cum aprobați doar o parte din corectări",
          steps: [
            "Pe card, debifați corectarea cu care nu sunteți de acord. Suma se recalculează.",
            "Apăsați „Aprobă cele bifate” și scrieți motivul. Restul se întorc la contabilitate.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "„Datele actului s-au schimbat, totalul a fost recalculat”.",
          fix: "După trimitere s-a schimbat o oprire, o piesă sau un preț. Pe card e deja suma nouă: verificați-o și aprobați încă o dată.",
        },
        {
          problem: "„Datele actului s-au schimbat după această corectare”.",
          fix: "Corectarea e veche. Returnați-o: contabilitatea o va face din nou.",
        },
      ],
    },
    en: {
      title: "Statement Edits",
      captions: [
        "Edits to approve: ticking several statements, a statement's card with its edits, and the buttons.",
      ],
      purpose:
        "Accounting's edits of statements arrive here: prices, stopped days, elevators, contract number and building type. You see what was there, what it becomes and how the amount changes. Nothing changes on the statement or the contract until you approve.",
      access: [
        "The Head Of Servicing and the Global Admin approve edits.",
        "Nobody approves their own edits, except the Global Admin.",
      ],
      screen: [
        {
          label: "Approve ticked",
          text: "Approves every ticked statement at once. It first shows their total: what it was and what it becomes.",
        },
        {
          label: "Tick all and search",
          text: "Ticks every statement shown. Search by client, contract, address or elevator ID.",
        },
        {
          label: "Statement card",
          text: "The client, contract, who sent it and when, and the amount with VAT before and after. Below, each edit: the old value struck through, the new one in bold, and accounting's note. Delete statement removes the whole draft, with the reason beside it.",
        },
        {
          label: "Return and Approve",
          text: "Approve applies the edits at once. Return sends them back with your reason.",
        },
      ],
      howTo: [
        {
          title: "How to approve many statements at once",
          steps: [
            "Look through the cards and press “Tick all”, or tick the ones you want.",
            "Press “Approve ticked”, check the total and confirm.",
          ],
        },
        {
          title: "How to approve only some of the edits",
          steps: [
            "On the card, untick the edit you don't agree with. The amount is counted again.",
            "Press “Approve ticked edits” and write why. The rest goes back to accounting.",
          ],
        },
      ],
      mistakes: [
        {
          problem: "“The statement's data changed, so the total was counted again”.",
          fix: "A stop, part or price changed after the edits were sent. The card shows the new amount: check it and approve again.",
        },
        {
          problem: "“The statement's data changed since this edit was made”.",
          fix: "The edit is out of date. Return it and accounting will make it again.",
        },
      ],
    },
  },
};
