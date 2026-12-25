import type { Release } from "../engine/news";

/** CRM update 2026.12.25.5 on crm.lift.md: working through a shared inbox. */
export const v20261225_5: Release = {
  name: "2026.12.25.5",
  date: "2026-12-25",
  items: [
    {
      id: "mail-shared-queue",
      section: "overview",
      text: {
        ro: "Cutii comune: o conversație poate fi atribuită unui coleg, închisă și redeschisă. Dosarele sunt „Deschise”, „Atribuite” și „Închise”, iar responsabilul primește o notificare când clientul răspunde.",
        ru: "Общие ящики: переписку можно назначить коллеге, закрыть и открыть снова. Папки: «Открытые», «Назначенные» и «Закрытые», а ответственный получает уведомление, когда клиент отвечает.",
        en: "Shared inboxes: a conversation can be assigned to a colleague, closed and reopened. The folders are Open, Assigned and Done, and the assignee gets a notification when the client answers.",
      },
      help: "mail",
    },
    {
      id: "mail-create",
      section: "overview",
      text: {
        ro: "Din e-mail în lucru: butonul „Creează” dintr-o conversație face un raport de oprire, o cerere de achiziție sau o sarcină de proiect. Din ele vă puteți întoarce la e-mail.",
        ru: "Из письма в работу: кнопка «Создать» в переписке заводит сообщение о простое, заявку на закупку или задачу проекта. Из них можно вернуться к письму.",
        en: "From mail to work: the Create button in a conversation makes an idle report, a purchase request or a project task. Each links back to the email.",
      },
      help: "mail",
    },
    {
      id: "mail-client-link",
      section: "overview",
      text: {
        ro: "Clientul unei conversații se poate lega sau dezlega manual, dacă CRM-ul nu l-a recunoscut corect.",
        ru: "Клиента переписки можно привязать или отвязать вручную, если CRM определила его неверно.",
        en: "You can link or unlink the client of a conversation by hand when the CRM did not recognise it correctly.",
      },
      help: "mail",
    },
  ],
};
