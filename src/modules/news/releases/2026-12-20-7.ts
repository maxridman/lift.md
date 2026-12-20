import type { Release } from "../engine/news";

/** CRM update 2026.12.20.7 on crm.lift.md: Company Rules in Help (PR #172). */
export const v20261220_7: Release = {
  name: "2026.12.20.7",
  date: "2026-12-20",
  items: [
    {
      id: "help-company-notes",
      section: "overview",
      text: {
        ro: "Regulile Companiei în Ajutor: Administratorul Global și Administratorul adaugă sub orice articol regulile proprii ale firmei, cu linkuri și o imagine. Le vede oricine vede articolul.",
        ru: "Правила Компании в справке: Главный Администратор и Администратор добавляют под любой статьёй собственные правила фирмы, со ссылками и картинкой. Их видят все, кто видит статью.",
        en: "Company Rules in Help: the Global Admin and the Administrator add the company's own rules under any article, with links and a picture. Everyone who sees the article sees them.",
      },
      help: "stops",
    },
  ],
};
