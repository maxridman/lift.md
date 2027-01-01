import type { Release } from "../engine/news";

/** CRM update 2027.01.01.1 on crm.lift.md: the secretary keeps to the call's language and answers sooner (ADR-123). */
export const v20270101_1: Release = {
  name: "2027.01.01.1",
  date: "2027-01-01",
  items: [
    {
      id: "secretary-keeps-language",
      section: "overview",
      text: {
        ro: "Secretara ține limba apelului până la capăt și nu mai trece la engleză.",
        ru: "Секретарь держит язык звонка до конца ответа и не переходит на английский.",
        en: "The secretary keeps to the language of the call until the end of the answer.",
      },
    },
    {
      id: "secretary-answers-sooner",
      section: "overview",
      text: {
        ro: "Răspunde mai repede: începe să caute de la prima pauză din întrebare.",
        ru: "Она отвечает быстрее: начинает искать уже в первой паузе вашего вопроса.",
        en: "She answers sooner: she starts looking in the first pause of your question.",
      },
    },
  ],
};
