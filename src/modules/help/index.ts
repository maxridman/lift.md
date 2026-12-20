/** The help module's public API (ADR-100, docs/ARCHITECTURE.md section 4.2). */
export {
  HELP_LOCALES,
  HELP_SECTIONS,
  type HelpArticleText,
  type HelpArticleView,
  type HelpLocale,
  type HelpSection,
} from "./engine/article";
export {
  getHelpArticle,
  getHelpForPage,
  type HelpListItem,
  listHelpArticles,
  searchHelp,
} from "./service/read";
