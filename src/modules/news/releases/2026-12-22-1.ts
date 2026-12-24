import type { Release } from "../engine/news";

/** CRM update 2026.12.22.1 on crm.lift.md: contract files and the orange "no contract file" marker (ADR-101). */
export const v20261222_1: Release = {
  name: "2026.12.22.1",
  date: "2026-12-22",
  items: [
    {
      id: "contract-files",
      section: "register",
      text: {
        ro: "Contractele au acum cardul Documente: exemplarul semnat și alte versiuni (PDF, Word .docx, poze), deschise direct în CRM. Pe pagina clientului sunt documentele tuturor contractelor lui, iar pe pagina ascensorului linkul spre contractul semnat. Contabilitatea, Conducerea și Administrația adaugă fișiere.",
        ru: "У договоров появилась карточка «Документы»: подписанный экземпляр и другие версии (PDF, Word .docx, фото), открываются прямо в CRM. На странице клиента собраны документы всех его договоров, на странице лифта есть ссылка на подписанный договор. Добавляют файлы Бухгалтерия, Руководство и Администрация.",
        en: "Contracts now have a Documents card: the signed copy and other versions (PDF, Word .docx, pictures), opened right in the CRM. A client's page gathers the documents of all its contracts, and an elevator's page links to the signed contract. Accounting, Management and Admin add the files.",
      },
      help: "contract-files",
    },
    {
      id: "contract-files-orange",
      section: "register",
      text: {
        ro: "Clienții și ascensoarele al căror contract de deservire nu are încă fișier sunt marcate cu portocaliu („Fără Fișier de Contract”), cu un filtru „Fișier Contract”. Contractele-ciornă care nu sunt în acte au eticheta „Nu e în Acte: de Verificat” și nu se facturează.",
        ru: "Клиенты и лифты, у договора на обслуживание которых ещё нет файла, подсвечены оранжевым («Нет Файла Договора»), есть фильтр «Файл Договора». Договоры-черновики, которых нет в актах, отмечены «Нет в Актах: Уточнить» и не начисляются.",
        en: 'Clients and elevators whose maintenance contract has no file yet are marked orange ("No Contract File"), with a "Contract File" filter. Draft contracts that are not in the statements of works are labelled "Not In Acts: Check" and are never billed.',
      },
      help: "contract-files",
    },
    {
      id: "contract-files-bulk",
      section: "register",
      text: {
        ro: "Import → Fișiere contracte: alegeți un dosar întreg de contracte; CRM găsește contractul după numărul de la începutul numelui fișierului, arată previzualizarea și atașează fișierele după confirmare.",
        ru: "Импорт → Файлы договоров: выберите целую папку договоров; CRM находит договор по номеру в начале имени файла, показывает предпросмотр и прикрепляет файлы после подтверждения.",
        en: "Import → Contract files: choose a whole folder of contracts; the CRM finds each contract by the number at the start of the file name, shows a preview and attaches the files once you confirm.",
      },
      help: "contract-files",
    },
  ],
};
