import type { Release } from "../engine/news";

/** CRM update 2026.12.30.7 on crm.lift.md: 20 % VAT on every spare part (ADR-122). */
export const v20261230_7: Release = {
  name: "2026.12.30.7",
  date: "2026-12-30",
  items: [
    {
      id: "parts-vat",
      section: "finance",
      text: {
        ro: "Piesele de schimb au acum TVA 20 % în orice clădire, fără să adăugați regula manual. Deservirea clădirilor rezidențiale rămâne fără TVA. Când un act le conține pe amândouă, PDF-ul arată din ce sumă se calculează TVA.",
        ru: "На запчасти теперь начисляется НДС 20 % в любом здании, правило вручную вносить не нужно. Обслуживание жилых домов остаётся без НДС. Если в акте есть и то и другое, в PDF указано, с какой суммы начислен НДС.",
        en: "Spare parts now carry 20 % VAT in every building, with no rule to add by hand. Servicing residential buildings stays VAT-free. When a statement has both, the PDF says which amount the VAT is on.",
      },
    },
  ],
};
