/** The assistant module's public API (ADR-105, docs/ARCHITECTURE.md section 4.2). */
export {
  MAX_AUDIO_BYTES,
  MAX_QUESTION,
  MAX_VOICE_SECONDS,
  QUESTIONS_PER_DAY,
} from "./engine/limits";
export type { AssistantModel, ModelReply, Speaker, Transcriber } from "./ports";
export {
  askByVoiceSchema,
  askQuestionSchema,
  guideIdSchema,
  questionIdSchema,
  saveBudgetSchema,
} from "./schemas";
export {
  ANSWER_SUBSCRIBER,
  askByVoice,
  askQuestion,
  getAssistantGuide,
  getMyConversation,
  getMyQuestion,
  getMySpeech,
  QUESTION_ASKED,
  type QuestionView,
  requestSpeech,
  SPEAK_SUBSCRIBER,
  SPEECH_REQUESTED,
} from "./service/ask";
export { answerQuestion, type AnswerOutcome, MAX_OUTPUT, sweepAssistant } from "./service/answer";
export { type AskModel, decideAnswer } from "./service/decide";
export { callCost } from "./engine/cost";
export type { ArticleSource, CheckedAnswer } from "./engine/prompt";
export {
  type AssistantUse,
  getAssistantUse,
  getSecretaryUse,
  type LineUse,
  saveAssistantBudget,
} from "./service/budget";
export { type PaidSearchCall, runPaidSearchCall, searchCost } from "./service/paid-search";
export {
  cancelTalk,
  reserveTalk,
  reserveVoice,
  settleTalk,
  settleVoice,
} from "./service/paid-secretary";
export { speakAnswer, type SpeakOutcome } from "./service/speak";
