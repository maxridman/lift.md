import type { Release } from "../engine/news";

/** CRM update 2026.12.29.15 on crm.lift.md: the serial number on the Elevators list (improvement request #2). */
export const v20261229_15: Release = {
  name: "2026.12.29.15",
  date: "2026-12-29",
  items: [
    {
      id: "elevator-serial-number",
      section: "register",
      text: {
        ro: "Lista ascensoarelor are coloana „Număr de serie”, care se poate sorta. Căutarea de deasupra listei și căutarea generală găsesc ascensorul și după o parte din numărul de serie.",
        ru: "В списке лифтов появился столбец «Серийный номер», по нему можно сортировать. Поиск над списком и общий поиск находят лифт и по части серийного номера.",
        en: "The Elevators list has a sortable Serial number column. The search above the list and the global search find an elevator by part of its serial number too.",
      },
      help: "elevators",
      suggestions: [2],
    },
  ],
};
