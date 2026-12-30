import type { Release } from "../engine/news";

/** CRM update 2026.12.30.8 on crm.lift.md: permissions by section, with search and switches. */
export const v20261230_8: Release = {
  name: "2026.12.30.8",
  date: "2026-12-30",
  items: [
    {
      id: "permission-sections",
      section: "administration",
      text: {
        ro: "Drepturile de pe pagina utilizatorului sunt acum în opt secțiuni, ca în meniul din stânga. Sus se vede ce diferă de rol, iar un drept se găsește prin căutare sau cu filtrele „Are”, „Nu are” și „Sensibile”. Dreptul se acordă sau se retrage cu un comutator. Aceleași secțiuni și căutarea sunt și pe pagina rolului.",
        ru: "Права на странице пользователя теперь разложены по восьми разделам, как в левом меню. Сверху видно, что отличается от роли, а нужное право находится поиском или фильтрами «Есть», «Нет» и «Важные». Право выдаётся и отзывается переключателем. Те же разделы и поиск есть на странице роли.",
        en: "Permissions on a user's page are now in eight sections, like the left menu. What differs from the role is on top, and you can find a permission by search or with the filters “Has”, “Doesn't have” and “Sensitive”. A switch grants or revokes it. The role page has the same sections and search.",
      },
      help: "users",
    },
  ],
};
