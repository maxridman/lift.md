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
        ro: "Ajutorul arată pe ecran: în fila „Ajutor”, butonul „Arată pe ecran” vă duce cu un cursor prin paginile și butoanele reale. Există 10 scenarii: opriri, piese, clienți și ascensoare, actele lunii, extrasul bancar și sarcini. Butoanele care schimbă date le apăsați doar dvs.",
        ru: "Справка показывает на экране: во вкладке «Справка» кнопка «Показать на экране» ведёт курсором по настоящим страницам и кнопкам. Есть 10 сценариев: простои, запчасти, клиенты и лифты, акты месяца, банковская выписка и задачи. Кнопки, которые меняют данные, нажимаете только вы.",
        en: "Help shows you on screen: on the Help tab, Show Me on Screen takes you with a cursor through the real pages and buttons. There are 10 scenarios: stops, parts, clients and elevators, monthly statements, the bank statement and tasks. Only you press the buttons that change data.",
      },
      help: "stops",
    },
  ],
};
