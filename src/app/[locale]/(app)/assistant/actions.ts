"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import {
  askQuestion,
  askQuestionSchema,
  getAssistantGuide,
  getMyConversation,
  guideIdSchema,
  questionIdSchema,
  requestSpeech,
} from "@/modules/assistant";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/* The assistant's panel (ADR-105); each service checks assistant.use and answers its author only. */

export async function askAssistantAction(raw: unknown) {
  return runAction(
    raw,
    askQuestionSchema,
    async (ctx, input) => askQuestion(getDb(), ctx, { ...input, locale: await getLocale() }),
    { name: "assistant.askQuestion" },
  );
}

export async function loadConversationAction(raw: unknown) {
  return runAction(
    raw,
    z.object({}),
    async (ctx) => getMyConversation(getDb(), ctx, { locale: await getLocale() }),
    { name: "assistant.getMyConversation" },
  );
}

export async function speakAnswerAction(raw: unknown) {
  return runAction(
    raw,
    questionIdSchema,
    async (ctx, input) => requestSpeech(getDb(), ctx, { ...input, locale: await getLocale() }),
    { name: "assistant.requestSpeech" },
  );
}

export async function assistantGuideAction(raw: unknown) {
  return runAction(
    raw,
    guideIdSchema,
    async (ctx, input) => getAssistantGuide(ctx, { ...input, locale: await getLocale() }),
    { name: "assistant.getAssistantGuide" },
  );
}
