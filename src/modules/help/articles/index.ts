import type { HelpArticle } from "../engine/article";
import { elevatorBoard } from "./elevator-board";

/** Every help article (ADR-100). A new article is added here and its pages leave the backlog. */
export const HELP_ARTICLES: readonly HelpArticle[] = [elevatorBoard];
