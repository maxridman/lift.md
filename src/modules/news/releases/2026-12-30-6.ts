import type { Release } from "../engine/news";

/** CRM update 2026.12.30.6 on crm.lift.md: a bar and a window while a page loads (ADR-121). */
export const v20261230_6: Release = {
  name: "2026.12.30.6",
  date: "2026-12-30",
  items: [
    {
      id: "page-loading",
      section: "overview",
      text: {
        ro: "Când o pagină se deschide mai greu, CRM-ul arată acum că lucrează: o linie sub bara de sus și un cerc lângă pagina din meniu, iar după 2 secunde o fereastră cu un ascensor în mișcare. După 10 secunde puteți încerca din nou sau rămâne pe pagina curentă.",
        ru: "Когда страница открывается долго, CRM теперь показывает, что работает: полоска под верхней панелью и кружок у пункта меню, а через 2 секунды окно с движущимся лифтом. Через 10 секунд можно повторить или остаться на текущей странице.",
        en: "When a page is slow to open, the CRM now shows that it is working: a line under the top bar and a spinner beside the menu item, and after 2 seconds a window with a moving elevator. After 10 seconds you can try again or stay on the current page.",
      },
    },
  ],
};
