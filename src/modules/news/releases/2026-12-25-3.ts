import type { Release } from "../engine/news";

/** CRM update 2026.12.25.3 on crm.lift.md: writing mail, attachments and signatures. */
export const v20261225_3: Release = {
  name: "2026.12.25.3",
  date: "2026-12-25",
  items: [
    {
      id: "mail-answer",
      section: "overview",
      text: {
        ro: "Răspunsuri și mesaje noi: în E-mail puteți răspunde, răspunde tuturor, redirecționa și scrie un mesaj nou, cu fotografii și documente atașate. Mesajul pleacă din cutia dvs. Gmail sau din cutia comună.",
        ru: "Ответы и новые письма: в «Почте» можно ответить, ответить всем, переслать и написать новое письмо, приложив фото и документы. Письмо уходит с вашего ящика Gmail или с общего ящика.",
        en: "Answers and new messages: in Mail you can reply, reply all, forward and write a new message with photos and documents attached. It goes out from your Gmail mailbox or the shared inbox.",
      },
      help: "mail",
    },
    {
      id: "mail-attachments",
      section: "overview",
      text: {
        ro: "Atașamentele se deschid: apăsați pe fișierul de sub mesaj ca să vedeți un PDF, o fotografie sau un video, sau salvați-l în Fișiere.",
        ru: "Вложения открываются: нажмите на файл под письмом, чтобы посмотреть PDF, фото или видео, или сохраните его в «Файлы».",
        en: "Attachments open: press a file under a message to see a PDF, photo or video, or save it to Files.",
      },
      help: "mail",
    },
    {
      id: "email-signatures",
      section: "administration",
      text: {
        ro: "Semnături E-mail: Administratorul Global setează semnătura companiei și semnături proprii pentru anumite adrese; ele se adaugă singure sub fiecare mesaj trimis din CRM.",
        ru: "Подписи Писем: Главный Администратор задаёт подпись компании и отдельные подписи для адресов; они сами добавляются под каждым письмом из CRM.",
        en: "Email Signatures: the Global Admin sets the company signature and own ones for single addresses; they go under every message sent from the CRM by themselves.",
      },
      help: "email-signatures",
    },
  ],
};
