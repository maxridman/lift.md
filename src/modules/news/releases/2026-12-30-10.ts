import type { Release } from "../engine/news";

/** CRM update 2026.12.30.10 on crm.lift.md: 20 % VAT on installation in residential buildings (ADR-122). */
export const v20261230_10: Release = {
  name: "2026.12.30.10",
  date: "2026-12-30",
  items: [
    {
      id: "installation-vat",
      section: "projects",
      text: {
        ro: "Instalarea ascensoarelor în clădiri rezidențiale are acum TVA 20 % în ofertele noi, la fel ca în cele comerciale. Ofertele deja trimise nu se schimbă. Fără TVA rămâne doar deservirea clădirilor rezidențiale.",
        ru: "Монтаж лифтов в жилых домах теперь идёт с НДС 20 % в новых офертах, как и в коммерческих зданиях. Уже отправленные оферты не меняются. Без НДС остаётся только обслуживание жилых домов.",
        en: "Elevator installation in residential buildings now carries 20 % VAT in new offers, as in commercial ones. Offers already submitted don't change. Only servicing residential buildings stays VAT-free.",
      },
    },
  ],
};
