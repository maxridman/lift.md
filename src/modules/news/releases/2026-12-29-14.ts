import type { Release } from "../engine/news";

/** CRM update 2026.12.29.14 on crm.lift.md: a calendar in Tasks, meetings with reminders, a calendar link. */
export const v20261229_14: Release = {
  name: "2026.12.29.14",
  date: "2026-12-29",
  items: [
    {
      id: "tasks-calendar",
      section: "overview",
      text: {
        ro: "Sarcini are acum un Calendar: lună, săptămână, zi și agendă, cu sarcinile cu termen și întâlnirile dvs. O sarcină se mută trăgând-o în altă zi, iar la sarcină puteți pune și o oră cu mementouri.",
        ru: "В «Задачах» появился Календарь: месяц, неделя, день и список, с задачами со сроком и вашими встречами. Задачу можно перенести, перетащив её на другой день, а у задачи теперь можно указать время с напоминаниями.",
        en: "Tasks now has a Calendar: month, week, day and agenda, with tasks that have a due date and your meetings. Drag a task to another day to move it, and give a task a time with reminders.",
      },
      help: "tasks",
    },
    {
      id: "meetings",
      section: "overview",
      text: {
        ro: "Întâlnirile se planifică în calendar: participanți, loc, ascensor, proiect sau client, repetare și mementouri. Invitații răspund Vin, Poate sau Nu vin în CRM sau direct din Telegram; timpul colegilor apare doar ca Ocupat.",
        ru: "Встречи планируются в календаре: участники, место, лифт, проект или клиент, повтор и напоминания. Приглашённые отвечают «Приду», «Возможно» или «Не приду» в CRM или прямо в Telegram; время коллег видно только как «Занят».",
        en: "Plan meetings on the calendar: participants, place, elevator, project or client, repeats and reminders. Invited people answer Going, Maybe or Not going in the CRM or straight from Telegram; colleagues' time shows only as Busy.",
      },
      help: "tasks",
    },
    {
      id: "calendar-link",
      section: "overview",
      text: {
        ro: "În Profil, „Link de calendar” vă arată întâlnirile și sarcinile din CRM în Google Calendar, Outlook sau pe telefon.",
        ru: "В Профиле «Ссылка на календарь» показывает встречи и задачи из CRM в Google Календаре, Outlook или на телефоне.",
        en: "In Profile, “Calendar link” shows your CRM meetings and tasks in Google Calendar, Outlook or on your phone.",
      },
      help: "profile",
    },
  ],
};
