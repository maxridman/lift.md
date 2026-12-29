import type { Release } from "../engine/news";

/** CRM update 2026.12.29.11 on crm.lift.md: password links by SMS too. */
export const v20261229_11: Release = {
  name: "2026.12.29.11",
  date: "2026-12-29",
  items: [
    {
      id: "invite-by-sms",
      section: "administration",
      text: {
        ro: "Utilizatori: invitația și „Resetează parola” vin acum și prin SMS, cu un link scurt, dacă angajatul are telefon. E-mailul pleacă în continuare. Funcționează linkul deschis primul; cel din SMS confirmă și telefonul pentru codurile prin SMS.",
        ru: "Пользователи: приглашение и «Сбросить пароль» теперь приходят и по SMS, короткой ссылкой, если у сотрудника указан телефон. Письмо по-прежнему отправляется. Сработает ссылка, открытая первой; ссылка из SMS заодно подтверждает телефон для кодов по SMS.",
        en: "Users: the invite and “Reset password” now also come by SMS, as a short link, when the person has a phone. The email still goes out. Whichever link is opened first works; the SMS one also confirms the phone for SMS codes.",
      },
      help: "users",
    },
  ],
};
