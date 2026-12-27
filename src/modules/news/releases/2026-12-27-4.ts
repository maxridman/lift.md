import type { Release } from "../engine/news";

/** CRM update 2026.12.27.4 on crm.lift.md: the bin in Files (ADR-111). */
export const v20261227_4: Release = {
  name: "2026.12.27.4",
  date: "2026-12-27",
  items: [
    {
      id: "files-bin",
      section: "overview",
      text: {
        ro: "Fișiere: în partea de jos a arborelui de dosare este acum „Coș”. Dosarele și fișierele șterse rămân acolo 30 de zile și se pot restabili cu un buton, un dosar cu tot ce avea în el. După 30 de zile se șterg definitiv.",
        ru: "Файлы: внизу дерева папок появилась «Корзина». Удалённые папки и файлы лежат там 30 дней, и их можно восстановить одной кнопкой, папку вместе со всем, что в ней было. Через 30 дней они удаляются навсегда.",
        en: "Files: there is now a Bin at the bottom of the folder tree. Deleted folders and files stay there for 30 days and come back with one button, a folder with everything that was in it. After 30 days they are deleted for good.",
      },
      help: "files",
    },
  ],
};
