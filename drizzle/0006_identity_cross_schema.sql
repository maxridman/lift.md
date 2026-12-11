-- M1 phase 3: foreign keys from other schemas to identity."user", added here
-- in hand-written SQL so module schema files never import each other
-- (docs/DATABASE.md section 1, ADR-002). Users are never hard-deleted.
ALTER TABLE audit.audit_log
  ADD CONSTRAINT audit_log_actor_fk FOREIGN KEY (actor_id) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE audit.audit_log
  ADD CONSTRAINT audit_log_on_behalf_of_fk FOREIGN KEY (on_behalf_of) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE platform.outbox
  ADD CONSTRAINT outbox_actor_fk FOREIGN KEY (actor_id) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE platform.idempotency_key
  ADD CONSTRAINT idempotency_key_actor_fk FOREIGN KEY (actor_id) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE platform.integration_credential
  ADD CONSTRAINT integration_credential_rotated_by_fk FOREIGN KEY (rotated_by) REFERENCES identity."user"(id);
--> statement-breakpoint
-- Hard delete where soft delete isn't the rule: Better Auth removes sessions
-- and used verification tokens; removing an override is audited by the service.
GRANT DELETE ON identity.session, identity.verification, identity.user_permission_override TO lift_app;
--> statement-breakpoint
-- The catalog is written only by syncCatalog in the migrate step (owner role):
-- the app can read roles and permissions but never grant itself one.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON identity.role, identity.permission, identity.role_permission FROM lift_app;
