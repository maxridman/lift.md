import type { HelpArticle } from "../engine/article";
import { elevatorBoard } from "./elevator-board";
import { improvementRequests } from "./improvement-requests";
import { news } from "./news";
import { suggestions } from "./suggestions";

/** Every help article (ADR-100). A new article is added here and its pages leave the backlog. */
export const HELP_ARTICLES: readonly HelpArticle[] = [
  elevatorBoard,
  suggestions,
  improvementRequests,
  news,
];
