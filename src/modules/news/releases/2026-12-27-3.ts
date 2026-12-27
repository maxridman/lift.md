import type { Release } from "../engine/news";

/** CRM update 2026.12.27.3 on crm.lift.md: the folder tree in Files, search, and the Global Admin's access to My Files (ADR-111). */
export const v20261227_3: Release = {
  name: "2026.12.27.3",
  date: "2026-12-27",
  items: [
    {
      id: "files-folder-tree",
      section: "overview",
      text: {
        ro: "Fișiere: în stânga este acum arborele de dosare, ca în Windows, cu Fișierele Mele și dosarele comune. Puteți căuta fișiere după nume în toate dosarele la care aveți acces, puteți lăsa doar documentele, fotografiile sau video-urile și puteți trece de la listă la pictograme. Ajutorul se deschide cu butonul „?”.",
        ru: "Файлы: слева теперь дерево папок, как в Windows, с Моими Файлами и общими папками. Можно искать файлы по названию во всех папках, куда у вас есть доступ, оставить только документы, фото или видео и переключить список на плитки. Справка открывается кнопкой «?».",
        en: "Files: the folder tree is now on the left, as in Windows, with My Files and the shared folders. You can find files by name in every folder you have access to, keep only documents, photos or videos, and switch the list to tiles. Help opens with the “?” button.",
      },
      help: "files",
    },
    {
      id: "files-global-admin-open",
      section: "overview",
      text: {
        ro: "Fișierele Mele: Administratorul Global poate acum deschide și descărca fișierele personale ale angajaților, așa cum s-a anunțat. Nu le poate modifica, nu vede ce ați șters, iar fiecare descărcare se înregistrează.",
        ru: "Мои Файлы: Главный Администратор теперь может открывать и скачивать личные файлы сотрудников, как и было объявлено. Менять их он не может, удалённое вами не видит, а каждое скачивание записывается.",
        en: "My Files: the Global Admin can now open and download employees' own files, as announced. They can't change them, don't see what you deleted, and every download is recorded.",
      },
      help: "files",
    },
  ],
};
