-- CRM revision 2 T1 (ADR-087): the bot records a false call or a rescue (people
-- freed) in the lift's history at once, as service log kinds of their own.
ALTER TABLE "servicing"."service_log_entry" DROP CONSTRAINT "service_log_kind_ck";--> statement-breakpoint
ALTER TABLE "servicing"."service_log_entry" ADD CONSTRAINT "service_log_kind_ck" CHECK ("servicing"."service_log_entry"."kind" IN ('maintenance_visit','repair','inspection','emergency_call','note','document','false_call','rescue'));