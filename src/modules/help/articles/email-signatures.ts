import type { HelpArticle } from "../engine/article";

/** Administration > Email Signatures: the text under every sent message (M9, ADR-065). */
export const emailSignatures: HelpArticle = {
  id: "email-signatures",
  section: "administration",
  routes: ["/admin/mail/signatures"],
  permissions: ["mail.signature.manage"],
  related: ["mail", "shared-inboxes", "users"],
  screenshots: ["signatures"],
  guides: [
    {
      id: "set-signature",
      howTo: 0,
      permissions: ["mail.signature.manage"],
      steps: [
        { textStep: 0, page: "/admin/mail/signatures", target: "signatures.edit" },
        { textStep: 1, page: "/admin/mail/signatures", target: "signatures.text" },
        { textStep: 2, page: "/admin/mail/signatures", target: "signatures.preview" },
        { textStep: 3, page: "/admin/mail/signatures", target: "signatures.save" },
      ],
    },
  ],
  text: {
    ru: {
      title: "Подписи Писем",
      captions: ["«Подписи Писем»: общая подпись компании и список адресов."],
      purpose:
        "Здесь задаётся подпись, которая добавляется под каждым письмом, отправленным из CRM: общая для компании и отдельные для адресов.",
      access: [
        "Окно видят Главный Администратор и роли с правом менять подписи.",
        "Каждый сотрудник видит свою подпись в «Почтовых Аккаунтах», но изменить её сам не может.",
      ],
      screen: [
        {
          label: "Общая Подпись Компании",
          text: "Действует для всех адресов, у которых нет своей подписи. «Изменить» открывает форму.",
        },
        {
          label: "Адреса",
          text: "Ящики сотрудников и общие ящики. Метка «Общая» или «Своя» показывает, какая подпись стоит под письмами. «Изменить» задаёт отдельную подпись адреса.",
        },
      ],
      howTo: [
        {
          title: "Как задать общую подпись",
          steps: [
            "У карточки «Общая Подпись Компании» нажмите «Изменить».",
            "Напишите текст, например имя, телефон и адрес компании. Вместо {name}, {email} и {phone} подставятся данные каждого человека.",
            "Нажмите «Предпросмотр» и проверьте, как это выглядит.",
            "Нажмите «Сохранить».",
          ],
          note: "Новая подпись действует для писем, отправленных после сохранения.",
        },
        {
          title: "Как задать подпись одному адресу",
          steps: [
            "В списке «Адреса» нажмите «Изменить» у нужного адреса.",
            "Напишите текст и сохраните.",
          ],
          note: "Чтобы вернуть общую подпись, сохраните пустой текст.",
        },
      ],
      statuses: [],
      mistakes: [
        {
          problem: "Вместо телефона пустое место.",
          fix: "У сотрудника не указан телефон. Добавьте его в «Пользователях» или впишите номер прямо в подпись.",
        },
        {
          problem: "Картинка не появляется.",
          fix: "Картинку можно вставить только ссылкой, которая начинается с https.",
        },
      ],
    },
    ro: {
      title: "Semnături E-mail",
      captions: ["„Semnături E-mail”: semnătura comună a companiei și lista adreselor."],
      purpose:
        "Aici se setează semnătura adăugată sub fiecare mesaj trimis din CRM: una comună pentru companie și unele proprii pentru anumite adrese.",
      access: [
        "Fereastra o văd Administratorul Global și rolurile care pot modifica semnăturile.",
        "Fiecare angajat își vede semnătura în „Conturi de E-mail”, dar nu o poate schimba singur.",
      ],
      screen: [
        {
          label: "Semnătura Comună A Companiei",
          text: "Se aplică tuturor adreselor fără semnătură proprie. „Modifică” deschide formularul.",
        },
        {
          label: "Adrese",
          text: "Cutiile angajaților și cutiile comune. Eticheta „Comună” sau „Proprie” arată ce semnătură stă sub mesaje. „Modifică” setează semnătura proprie a adresei.",
        },
      ],
      howTo: [
        {
          title: "Cum setați semnătura comună",
          steps: [
            "Pe cardul „Semnătura Comună A Companiei” apăsați „Modifică”.",
            "Scrieți textul, de exemplu numele, telefonul și adresa companiei. În loc de {name}, {email} și {phone} apar datele fiecărei persoane.",
            "Apăsați „Previzualizare” și verificați cum arată.",
            "Apăsați „Salvează”.",
          ],
          note: "Semnătura nouă se aplică mesajelor trimise după salvare.",
        },
        {
          title: "Cum setați semnătura unei adrese",
          steps: [
            "În lista „Adrese” apăsați „Modifică” la adresa dorită.",
            "Scrieți textul și salvați.",
          ],
          note: "Ca să reveniți la semnătura comună, salvați un text gol.",
        },
      ],
      statuses: [],
      mistakes: [
        {
          problem: "În loc de telefon e un loc gol.",
          fix: "Angajatul nu are telefon în CRM. Adăugați-l în „Utilizatori” sau scrieți numărul direct în semnătură.",
        },
        {
          problem: "Imaginea nu apare.",
          fix: "O imagine se poate pune doar printr-un link care începe cu https.",
        },
      ],
    },
    en: {
      title: "Email Signatures",
      captions: ["Email Signatures: the company signature and the list of addresses."],
      purpose:
        "Here you set the signature that goes under every message sent from the CRM: one for the company, and own ones for single addresses.",
      access: [
        "The window is for the Global Admin and roles that may change signatures.",
        "Everyone sees their own signature in Mail Accounts but can't change it themselves.",
      ],
      screen: [
        {
          label: "Company Signature",
          text: "Used for every address without its own signature. “Edit” opens the form.",
        },
        {
          label: "Addresses",
          text: "Staff mailboxes and shared inboxes. The “Company” or “Own” label shows which signature their messages carry. “Edit” sets the address's own signature.",
        },
      ],
      howTo: [
        {
          title: "How to set the company signature",
          steps: [
            "On the “Company Signature” card press “Edit”.",
            "Write the text, such as the name, phone and company address. {name}, {email} and {phone} are replaced with each person's details.",
            "Press “Preview” and check how it looks.",
            "Press “Save”.",
          ],
          note: "The new signature applies to messages sent after you save it.",
        },
        {
          title: "How to set one address's signature",
          steps: [
            "In the “Addresses” list press “Edit” next to the address.",
            "Write the text and save.",
          ],
          note: "To go back to the company signature, save an empty text.",
        },
      ],
      statuses: [],
      mistakes: [
        {
          problem: "There is an empty space instead of the phone.",
          fix: "The person has no phone in the CRM. Add it in Users, or write the number into the signature.",
        },
        {
          problem: "A picture doesn't show.",
          fix: "A picture can only be a link that starts with https.",
        },
      ],
    },
  },
};
