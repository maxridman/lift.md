import type { Release } from "../engine/news";

/** CRM update 2026.12.25.1 on crm.lift.md: error reports in Suggestions. */
export const v20261225_1: Release = {
  name: "2026.12.25.1",
  date: "2026-12-25",
  items: [
    {
      id: "suggestions-error-reports",
      section: "overview",
      text: {
        ro: "Raportează O Eroare: orice angajat poate trimite o eroare din CRM din fila Ajutor a oricărei ferestre, din Propuneri sau din meniul de pe telefon. Formularul întreabă ce s-a întâmplat, ce trebuia să se întâmple și cum se repetă; Administratorul Global vede erorile cu filtrul Tip.",
        ru: "Сообщить Об Ошибке: любой сотрудник может отправить ошибку CRM из вкладки «Справка» любого окна, из «Предложений» или из меню на телефоне. Форма спрашивает, что произошло, что должно было произойти и как это повторить; Главный Администратор видит ошибки фильтром «Тип».",
        en: "Report an Error: any staff member can send a CRM error from the Help tab of any window, from Suggestions or from the phone menu. The form asks what happened, what should have happened and how to repeat it; the Global Admin finds errors with the Kind filter.",
      },
      help: "suggestions",
    },
  ],
};
