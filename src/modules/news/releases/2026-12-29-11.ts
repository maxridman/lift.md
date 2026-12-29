import type { Release } from "../engine/news";

/** CRM update 2026.12.29.11 on crm.lift.md: files drop anywhere on the Files page, and PDFs open there. */
export const v20261229_11: Release = {
  name: "2026.12.29.11",
  date: "2026-12-29",
  items: [
    {
      id: "files-pdf-in-place",
      section: "overview",
      text: {
        ro: "În Fișiere, documentele PDF se deschid direct în CRM. Descărcarea este în meniul ⋮ al fișierului.",
        ru: "В Файлах документы PDF открываются прямо в CRM. Скачать файл можно через его меню ⋮.",
        en: "In Files, PDF documents open right in the CRM. Downloading is in the file's ⋮ menu.",
      },
      help: "files",
    },
    {
      id: "files-drop-anywhere",
      section: "overview",
      text: {
        ro: "Fișierele din calculator pot fi trase oriunde pe pagina Fișiere, nu doar peste listă.",
        ru: "Файлы с компьютера можно перетащить в любое место страницы Файлы, а не только на список.",
        en: "Files from the computer can be dropped anywhere on the Files page, not only on the list.",
      },
      help: "files",
    },
  ],
};
