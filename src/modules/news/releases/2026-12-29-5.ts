import type { Release } from "../engine/news";

/** CRM update 2026.12.29.5 on crm.lift.md: new buildings in the edits, a statement's PDF by itself. */
export const v20261229_5: Release = {
  name: "2026.12.29.5",
  date: "2026-12-29",
  items: [
    {
      id: "act-edits-new-building",
      section: "finance",
      text: {
        ro: "Corectarea Actelor: puteți adăuga un ascensor și când clădirea lui nu este încă în registru. Scrieți adresa și tipul clădirii chiar acolo.",
        ru: "Правка Актов: можно добавить лифт, даже если его здания ещё нет в реестре. Адрес и тип здания впишите прямо там.",
        en: "Edit Statements: you can add an elevator even when its building isn't in the register yet. Type the building's address and type right there.",
      },
      help: "act-edits",
    },
    {
      id: "statement-pdf-by-itself",
      section: "finance",
      text: {
        ro: "PDF-ul unui act aprobat apare singur pe pagina actului după câteva secunde, fără reîncărcare.",
        ru: "PDF утверждённого акта сам появляется на странице акта через несколько секунд, перезагружать её не нужно.",
        en: "An approved statement's PDF now shows by itself on its page after a few seconds, with no reload.",
      },
    },
  ],
};
