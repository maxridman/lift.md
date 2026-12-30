import type { Release } from "../engine/news";

/** CRM update 2026.12.30.5 on crm.lift.md: push notifications on computers and phones (ADR-119). */
export const v20261230_5: Release = {
  name: "2026.12.30.5",
  date: "2026-12-30",
  items: [
    {
      id: "web-push",
      section: "overview",
      text: {
        ro: "Notificările CRM vin acum și pe calculator, și pe telefon, chiar când CRM-ul este închis. Apăsați „Activează” pe pagina de start sau în Profil. Pe iPhone adăugați mai întâi CRM-ul pe ecranul principal, pagina arată pașii.",
        ru: "Уведомления CRM теперь приходят на компьютер и телефон, даже когда CRM закрыта. Нажмите «Включить» на стартовой странице или в Профиле. На iPhone сначала добавьте CRM на экран «Домой», страница покажет шаги.",
        en: "CRM notifications now arrive on your computer and phone, even when the CRM is closed. Press “Turn On” on the start page or in your Profile. On an iPhone, add the CRM to the Home Screen first; the page shows the steps.",
      },
      help: "profile",
    },
    {
      id: "web-push-settings",
      section: "overview",
      text: {
        ro: "În Profil, la „Notificări”, alegeți ce tipuri vin ca push, trimiteți un test și dezactivați un dispozitiv. Orele de liniște și limita pe 10 minute sunt valabile și pentru push.",
        ru: "В Профиле, в «Уведомлениях», выберите, какие виды приходят как push, пришлите пробное или отключите устройство. Тихие часы и лимит за 10 минут действуют и для push.",
        en: "In your Profile, under Notifications, choose which kinds come as push, send a test or turn a device off. Quiet hours and the 10-minute limit apply to push too.",
      },
      help: "profile",
    },
  ],
};
