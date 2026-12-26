import type { Release } from "../engine/news";

/** CRM update 2026.12.26.1 on crm.lift.md: suppliers' quotes and their delivered cost. */
export const v20261226_1: Release = {
  name: "2026.12.26.1",
  date: "2026-12-26",
  items: [
    {
      id: "purchase-quotes",
      section: "projects",
      text: {
        ro: "Cereri De Achiziție: cardul nou „Oferte și Prețuri” compară ofertele furnizorilor după costul cu livrare, în lei: marfă, transport, vamă și TVA. Oferta aleasă completează comanda, iar după comandă se înregistrează suma plătită. Îl văd Achizițiile, Contabilitatea, Conducerea și administratorii.",
        ru: "Заявки На Закупку: новая карточка «Предложения и Цены» сравнивает предложения поставщиков по цене с доставкой в леях: товар, перевозка, таможня и НДС. Выбранное предложение подставляется в заказ, а после заказа записывают сумму оплаты. Карточку видят Закупки, Бухгалтерия, Руководство и администраторы.",
        en: "Purchase Requests: the new Quotes and Prices card compares suppliers' offers by their delivered cost in lei: goods, freight, customs and VAT. The chosen quote fills in the order, and the amount paid is recorded once ordered. Procurement, Accounting, Management and administrators see it.",
      },
      help: "purchase-requests",
    },
  ],
};
