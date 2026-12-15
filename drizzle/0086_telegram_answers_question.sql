-- CRM revision 2 T1 (ADR-087): typed words that answered "which lift?" only
-- pick the lift; the structurer never turns them into a note for the office.
ALTER TABLE "telegram"."message" ADD COLUMN "answers_question" boolean DEFAULT false NOT NULL;