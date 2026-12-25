import type { Release } from "../engine/news";

/** CRM update 2026.12.24.2 on crm.lift.md: elevator IDs "L10001" replace "BO 1234 P 2" (ADR-102). */
export const v20261224_2: Release = {
  name: "2026.12.24.2",
  date: "2026-12-24",
  items: [
    {
      id: "elevator-ids",
      section: "register",
      text: {
        ro: "Fiecare ascensor are acum un cod scurt de 6 caractere: litera tipului (L ascensor, P platformă, E escalator, T travelator) și un număr unic, de exemplu L10001. Codul nu mai conține zona; câmpul „Zonă cod” al blocului a dispărut.",
        ru: "У каждого лифта теперь короткий код из 6 символов: буква типа (L лифт, P платформа, E эскалатор, T траволатор) и уникальный номер, например L10001. В коде больше нет района, поле «Район кода» у дома убрано.",
        en: "Every elevator now has a short 6-character code: the kind's letter (L elevator, P platform, E escalator, T travelator) and a unique number, for example L10001. The code no longer holds an area; the building's Code area field is gone.",
      },
      help: "elevators",
    },
  ],
};
