import type { Release } from "../engine/news";

/** CRM update 2026.12.20.6 on crm.lift.md: Day colours on the Elevator Board (PR #171). */
export const v20261220_6: Release = {
  name: "2026.12.20.6",
  date: "2026-12-20",
  items: [
    {
      id: "board-day-colours",
      section: "servicing",
      text: {
        ro: "Panoul Ascensoarelor: banda zilelor are acum patru culori. Verde a funcționat, roșu oprit și scăzut din factură, galben oprit dar facturat, gri o zi care urmează. Motivul opririi apare când țineți cursorul pe zi.",
        ru: "Панель Лифтов: у полосы дней теперь четыре цвета. Зелёный работал, красный стоял и вычтен из счёта, жёлтый стоял, но в счёте, серый день ещё не наступил. Причина простоя видна при наведении на день.",
        en: "Elevator Board: the day strip now has four colours. Green worked, red stopped and excluded from billing, yellow stopped but billed, grey a day still to come. Hover over a day to see why the elevator stopped.",
      },
      help: "elevator-board",
    },
  ],
};
