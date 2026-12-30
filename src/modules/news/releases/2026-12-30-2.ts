import type { Release } from "../engine/news";

/** CRM update 2026.12.30.2 on crm.lift.md: dispatcher link and UPS on the elevator, UPS discharge reminder (ADR-118). */
export const v20261230_2: Release = {
  name: "2026.12.30.2",
  date: "2026-12-30",
  items: [
    {
      id: "elevator-link-ups",
      section: "register",
      text: {
        ro: "Pagina ascensorului arată acum legătura cu dispecerul (GSM sau cablu telefonic) și dacă există UPS. Tehnicianul le completează și de pe telefon, iar lista ascensoarelor are filtre pentru ambele.",
        ru: "На странице лифта теперь видно, есть ли связь с диспетчером (GSM или телефонный кабель) и есть ли UPS. Техник может заполнить это и с телефона, а в списке лифтов есть фильтры по обоим.",
        en: "An elevator's page now shows the dispatcher link (GSM or phone cable) and whether there is a UPS. Technicians can fill it in from the phone too, and the elevator list filters by both.",
      },
      help: "elevators",
    },
    {
      id: "ups-discharge-reminder",
      section: "servicing",
      text: {
        ro: "O dată la 6 luni CRM-ul amintește tehnicienilor ascensorului să descarce complet UPS-ul, ca bateria să țină mai mult. După descărcare apăsați „Înregistrează descărcarea completă”.",
        ru: "Раз в 6 месяцев CRM напоминает техникам лифта полностью разрядить UPS, чтобы аккумулятор служил дольше. После разряда нажмите «Записать полный разряд».",
        en: "Every 6 months the CRM reminds the elevator's technicians to discharge the UPS completely, so the battery lasts longer. Once done, press “Record full discharge”.",
      },
      help: "phone",
    },
  ],
};
