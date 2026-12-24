import type { Release } from "../engine/news";

/** CRM update 2026.12.24.1 on crm.lift.md: card headers no longer overlap their buttons. */
export const v20261224_1: Release = {
  name: "2026.12.24.1",
  date: "2026-12-24",
  items: [
    {
      id: "card-header-wrap",
      section: "register",
      text: {
        ro: "Titlul unui card nu mai este acoperit de butoanele lui: când nu încap pe un rând, butoanele trec dedesubt (de exemplu, cardul Locație de pe pagina ascensorului).",
        ru: "Заголовок карточки больше не перекрывается её кнопками: если они не помещаются в строку, кнопки переносятся ниже (например, карточка «Местоположение» на странице лифта).",
        en: "A card's title is no longer covered by its buttons: when they don't fit on one line, the buttons move below (for example, the Location card on an elevator's page).",
      },
    },
  ],
};
