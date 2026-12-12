-- One live payment per bank line: a voided wrong match frees the line for a new match (M3 phase 6, ADR-057 amends ADR-055).
ALTER TABLE "billing"."payment" DROP CONSTRAINT "payment_bank_transaction_id_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "payment_bank_tx_active_uq" ON "billing"."payment" USING btree ("bank_transaction_id") WHERE "billing"."payment"."voided_at" IS NULL;