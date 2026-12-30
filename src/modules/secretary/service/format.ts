import type { PersonRow, SettingsRow } from "../db/secretary";
import type { CallLocale } from "../engine/limits";
import { type Character, NO_FORMAT, type PersonFormat } from "../engine/persona";

export const characterOf = (row: SettingsRow): Character => ({
  names: { ro: row.nameRo, ru: row.nameRu, en: row.nameEn },
  tone: row.tone,
  answerLength: row.answerLength,
  jokes: row.jokes,
  instructions: row.instructions,
});

export const formatOf = (row: PersonRow | null): PersonFormat =>
  row
    ? {
        language: row.language,
        address: { ro: row.addressRo, ru: row.addressRu, en: row.addressEn },
        tone: row.tone,
        answerLength: row.answerLength,
        jokes: row.jokes,
        instructions: row.instructions,
      }
    : NO_FORMAT;

/** The person's set language, else the one they use the CRM in. */
export const languageOf = (row: PersonRow | null, ui: CallLocale): CallLocale =>
  row?.language ?? ui;
