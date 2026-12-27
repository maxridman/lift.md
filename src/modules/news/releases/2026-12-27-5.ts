import type { Release } from "../engine/news";

/** CRM update 2026.12.27.5 on crm.lift.md: external links in Files (ADR-111). */
export const v20261227_5: Release = {
  name: "2026.12.27.5",
  date: "2026-12-27",
  items: [
    {
      id: "files-links",
      section: "overview",
      text: {
        ro: "Fișiere: un fișier sau un dosar se poate trimite acum în afara companiei printr-un link cu parolă și termen, din meniul ⋮, „Link Extern”. Destinatarul nu are nevoie de cont și poate doar descărca. În „Linkurile Mele” vedeți de câte ori s-a descărcat și puteți închide linkul oricând.",
        ru: "Файлы: файл или папку теперь можно отправить за пределы компании ссылкой с паролем и сроком действия, через меню ⋮, «Внешняя Ссылка». Получателю не нужна учётная запись, он может только скачать. В «Моих Ссылках» видно, сколько раз скачали, и ссылку можно закрыть в любой момент.",
        en: "Files: a file or folder can now be sent outside the company as a link with a password and an end date, from the ⋮ menu, External Link. The recipient needs no account and can only download. My Links shows how often it was downloaded, and you can close a link at any time.",
      },
      help: "files",
    },
  ],
};
