import type { Release } from "../engine/news";

/** CRM update 2026.12.29.5 on crm.lift.md: sorting everywhere, the default view, rate charts (ADR-115). */
export const v20261229_5: Release = {
  name: "2026.12.29.5",
  date: "2026-12-29",
  items: [
    {
      id: "sort-every-column",
      section: "overview",
      text: {
        ro: "Tabele: orice coloană cu date se sortează la un clic pe titlul ei. Primul clic crescător, al doilea descrescător, al treilea readuce ordinea inițială. Merge și în Corectarea Actelor: rândurile nu își schimbă locul cât timp corectați.",
        ru: "Таблицы: любая колонка с данными сортируется по нажатию на её заголовок. Первое нажатие по возрастанию, второе по убыванию, третье возвращает исходный порядок. Работает и в Правке Актов: строки не прыгают, пока вы правите.",
        en: "Tables: every column with data sorts when you click its heading. The first click sorts up, the second down, the third brings back the list's own order. It works in Edit Statements too: rows stay in place while you edit.",
      },
    },
    {
      id: "default-view",
      section: "overview",
      text: {
        ro: "Butonul Vizualizări are acum Implicit: scoate căutarea, filtrele și sortarea și arată din nou coloanele obișnuite.",
        ru: "В кнопке «Виды» появился пункт «По умолчанию»: убирает поиск, фильтры и сортировку и возвращает обычные колонки.",
        en: "The Views button now has Default: it clears the search, filters and sorting and brings back the usual columns.",
      },
    },
    {
      id: "rate-charts",
      section: "overview",
      text: {
        ro: "Cursuri Valutare: grafice pe o săptămână, 30 de zile, un trimestru și un an. În bara de sus cursul are două zecimale, iar cel complet este în fereastra care se deschide.",
        ru: "Курсы Валют: графики за неделю, 30 дней, квартал и год. В верхней панели курс с двумя цифрами после запятой, полный курс в открывшемся окне.",
        en: "Exchange Rates: charts over a week, 30 days, a quarter and a year. The top bar shows two decimals; the full rate is in the window it opens.",
      },
      help: "currency",
    },
  ],
};
