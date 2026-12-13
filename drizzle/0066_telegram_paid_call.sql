-- M5 phase 10 (ADR-063): per-sender and daily totals of paid speech-to-text and model calls, so one
-- sender (or a flood) can't run up the ElevenLabs and Anthropic bills. Grants come from 0057's defaults.
CREATE TABLE "telegram"."paid_call" (
	"tg_user_id" bigint NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"calls" integer NOT NULL,
	CONSTRAINT "paid_call_tg_user_id_day_kind_pk" PRIMARY KEY("tg_user_id","day","kind"),
	CONSTRAINT "paid_call_kind_ck" CHECK ("telegram"."paid_call"."kind" IN ('stt','llm')),
	CONSTRAINT "paid_call_calls_ck" CHECK ("telegram"."paid_call"."calls" >= 1)
);
