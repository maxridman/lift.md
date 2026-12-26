/** The help module's public API (ADR-100, docs/ARCHITECTURE.md section 4.2). */
export {
  HELP_LOCALES,
  HELP_SECTIONS,
  type HelpArticleText,
  type HelpArticleView,
  type HelpLocale,
  type HelpSection,
} from "./engine/article";
export type { HelpGuideStepView, HelpGuideView } from "./engine/guide";
export {
  getHelpArticle,
  getHelpForPage,
  getHelpGuide,
  type HelpListItem,
  listHelpArticles,
  searchHelp,
} from "./service/read";
export { archiveNoteSchema, listNotesSchema, saveNoteSchema } from "./schemas";
export {
  archiveHelpNote,
  HELP_NOTE_IMAGES,
  type HelpNotes,
  type HelpNoteView,
  listHelpNotes,
  saveHelpNote,
} from "./service/notes";
