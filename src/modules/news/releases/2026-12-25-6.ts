import type { Release } from "../engine/news";

/** CRM update 2026.12.25.6 on crm.lift.md: help that shows the steps on the real screen. */
export const v20261225_6: Release = {
  name: "2026.12.25.6",
  date: "2026-12-25",
  items: [
    {
      id: "help-show-me",
      section: "overview",
      text: {
        ro: "Ajutorul arată pe ecran: în fila „Ajutor”, butonul „Arată pe ecran” vă duce cu un cursor prin paginile și butoanele reale. Există peste 120 de scenarii, pentru aproape toate ferestrele CRM. Butoanele care schimbă date le apăsați doar dvs.",
        ru: "Справка показывает на экране: во вкладке «Справка» кнопка «Показать на экране» ведёт курсором по настоящим страницам и кнопкам. Есть больше 120 сценариев, почти для всех окон CRM. Кнопки, которые меняют данные, нажимаете только вы.",
        en: "Help shows you on screen: on the Help tab, Show Me on Screen takes you with a cursor through the real pages and buttons. There are over 120 scenarios, for almost every CRM window. Only you press the buttons that change data.",
      },
      help: "stops",
    },
  ],
};
