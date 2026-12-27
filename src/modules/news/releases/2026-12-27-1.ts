import type { Release } from "../engine/news";

/** CRM update 2026.12.27.1 on crm.lift.md: staff are told before My Files opens to the Global Admin. */
export const v20261227_1: Release = {
  name: "2026.12.27.1",
  date: "2026-12-27",
  items: [
    {
      id: "my-files-global-admin",
      section: "overview",
      text: {
        ro: "Fișierele Mele: într-o actualizare apropiată, Administratorul Global va putea deschide fișierele din „Fișierele Mele” ale tuturor angajaților. Până acum le vedeați doar dvs. Dacă aveți acolo ceva personal, descărcați-l și ștergeți-l acum: fișierele șterse Administratorul Global nu le va vedea.",
        ru: "Мои Файлы: в одном из ближайших обновлений Главный Администратор сможет открывать «Мои Файлы» всех сотрудников. До сих пор их видели только вы. Если там есть личное, скачайте и удалите его сейчас: удалённые файлы Главный Администратор не увидит.",
        en: "My Files: in one of the next updates the Global Admin will be able to open everyone's My Files. Until now only you could see them. If you keep anything personal there, download and delete it now: the Global Admin will not see deleted files.",
      },
      help: "files",
    },
  ],
};
