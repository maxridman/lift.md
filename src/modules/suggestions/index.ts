/** The suggestions module's public API (improvement requests, ADR-100 part C). */
export {
  BUG_KIND,
  MAX_FILES,
  OPEN_STATUSES,
  SUGGESTION_KINDS,
  SUGGESTION_STATUSES,
  SUGGESTION_URGENCIES,
  type SuggestionKind,
  type SuggestionStatus,
  type SuggestionUrgency,
  type TaskListItem,
  type TaskListLabels,
  taskListText,
} from "./engine/suggestions";
export {
  commentSuggestionSchema,
  listSuggestionsSchema,
  setSuggestionStatusSchema,
  submitSuggestionSchema,
  suggestionIdSchema,
  voteSuggestionSchema,
} from "./schemas";
export {
  commentSuggestion,
  countSuggestions,
  findSuggestionsByNumber,
  getSuggestion,
  listSuggestions,
  notifySuggestionManagers,
  setSuggestionStatus,
  submitSuggestion,
  type Suggestion,
  type SuggestionDetail,
  SUGGESTION_FILES,
  SUGGESTION_NOTICE,
  SUGGESTION_NOTICE_SUBSCRIBER,
  supportSuggestion,
} from "./service/suggestions";
