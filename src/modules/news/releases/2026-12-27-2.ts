import type { Release } from "../engine/news";

/** CRM update 2026.12.27.2 on crm.lift.md: deleting in Shared Files is a right of its own (ADR-111). */
export const v20261227_2: Release = {
  name: "2026.12.27.2",
  date: "2026-12-27",
  items: [
    {
      id: "files-delete-right",
      section: "overview",
      text: {
        ro: "Fișiere Comune: ștergerea este acum un drept separat. „Poate edita” permite încărcarea, dosare noi și redenumirea, iar „Poate șterge” permite și ștergerea. Cine putea edita până acum a primit „Poate șterge”, deci nu a pierdut nimic. Cine gestionează dosarul poate schimba dreptul prin „Partajează”.",
        ru: "Общие Файлы: удаление теперь отдельное право. «Редактирование» позволяет загружать, создавать папки и переименовывать, а «Удаление» ещё и удалять. Все, у кого было «Редактирование», получили «Удаление» и ничего не потеряли. Кто управляет папкой, может изменить право через «Доступ».",
        en: "Shared Files: deleting is now a right of its own. “Can edit” lets people upload, make folders and rename; “Can delete” lets them delete too. Everyone who could edit now has “Can delete”, so nobody lost anything. Whoever manages the folder can change it under “Share”.",
      },
      help: "files",
    },
  ],
};
