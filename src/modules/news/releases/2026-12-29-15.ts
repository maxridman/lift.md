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
    {
      id: "elevator-serial-reminder",
      section: "register",
      text: {
        ro: "Pagina ascensorului fără număr de serie amintește de el, și pe telefon. Tehnicianul, șeful de deservire, montajul sau administratorul îl adaugă acolo, de exemplu la prima vizită; câmpul rămâne opțional. După numărul întreg ascensorul se găsește și în căutarea de pe telefon, în sarcini și în botul Telegram.",
        ru: "Карточка лифта без серийного номера напоминает о нём, и на телефоне тоже. Техник, начальник обслуживания, монтаж или администратор добавляют его прямо там, например при первом визите; поле остаётся необязательным. По полному номеру лифт находится и в поиске на телефоне, в задачах и в Telegram-боте.",
        en: "The page of an elevator without a serial number reminds you of it, on the phone too. A technician, the head of servicing, installation or an admin adds it right there, for example on the first visit; the field stays optional. The whole number also finds the elevator in the phone search, in tasks and in the Telegram bot.",
      },
      help: "phone",
      suggestions: [2],
    },
  ],
};
