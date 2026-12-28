import type { Release } from "../engine/news";

/** CRM update 2026.12.28.1 on crm.lift.md: quarterly statements of works (ADR-113). */
export const v20261228_1: Release = {
  name: "2026.12.28.1",
  date: "2026-12-28",
  items: [
    {
      id: "quarterly-statements",
      section: "finance",
      text: {
        ro: "Contracte: actul de lucrări se poate face acum o dată pe trimestru. În datele contractului, la „Act de lucrări”, apăsați „Schimbă” și alegeți trimestrul. În martie, iunie, septembrie și decembrie contractul primește un act și o factură pentru trei luni, cu opririle și piesele lor.",
        ru: "Договоры: акт выполненных работ теперь можно делать раз в квартал. В данных договора, в строке «Акт выполненных работ», нажмите «Изменить» и выберите квартал. В марте, июне, сентябре и декабре по договору будет один акт и один счёт за три месяца, с учётом простоев и запчастей.",
        en: "Contracts: the statement of works can now be made once a quarter. In Contract details, on the Statement of works line, click Change and choose the quarter. In March, June, September and December the contract gets one statement and one invoice for three months, with their stops and parts.",
      },
      help: "contracts",
    },
    {
      id: "late-parts",
      section: "finance",
      text: {
        ro: "Facturare: o piesă aprobată după închiderea lunii ei nu mai blochează actul contractului; ea intră în luna curentă, iar la un contract trimestrial în actul trimestrului, cât este ciornă.",
        ru: "Биллинг: запчасть, одобренная после закрытия её месяца, больше не мешает сформировать акт по договору; она попадает в текущий месяц, а у квартального договора в акт за квартал, пока он в черновике.",
        en: "Billing: a part approved after its month was closed no longer stops the contract's statement; it is billed in the current month, or on the quarter's statement of a quarterly contract while that is a draft.",
      },
      help: "billing-periods",
    },
  ],
};
