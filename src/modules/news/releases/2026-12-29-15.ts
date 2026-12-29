import type { Release } from "../engine/news";

/** CRM update 2026.12.29.15 on crm.lift.md: a start page for each role, with My Tasks and Customize (ADR-117). */
export const v20261229_15: Release = {
  name: "2026.12.29.15",
  date: "2026-12-29",
  items: [
    {
      id: "start-page",
      section: "overview",
      text: {
        ro: "Pagina de start este acum a dvs.: cifrele principale ale rolului, ce necesită atenție, sarcinile dvs. și întâlnirile de azi. O sarcină se închide sau se adaugă direct de aici.",
        ru: "Стартовая страница теперь ваша: главные цифры вашей роли, что требует внимания, ваши задачи и встречи на сегодня. Задачу можно закрыть или добавить прямо отсюда.",
        en: "The start page is now yours: your role's main figures, what needs attention, your tasks and today's meetings. Close or add a task right there.",
      },
      help: "home",
    },
    {
      id: "start-page-customize",
      section: "overview",
      text: {
        ro: "Butonul „Personalizează” mută, ascunde și aduce înapoi blocurile paginii de start, doar pentru dvs. Blocurile din vechea Prezentare Generală care nu mai apar sunt acolo, la „Blocuri Ascunse”.",
        ru: "Кнопка «Настроить» переставляет, скрывает и возвращает блоки стартовой страницы, только для вас. Блоки прежнего «Обзора», которых не видно сразу, лежат там же, в «Скрытых Блоках».",
        en: "The “Customize” button moves, hides and brings back the start page's blocks, only for you. Blocks of the old Overview that no longer show are there, under Hidden Blocks.",
      },
      help: "home",
    },
  ],
};
