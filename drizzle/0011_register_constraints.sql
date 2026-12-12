-- Register constraints Drizzle can't express (docs/DATABASE.md section 3).
-- One contract per elevator at a time: coverage periods of one elevator never
-- overlap. Adjacent ranges ([a,b) and [b,c)) and open-ended ranges are allowed.
-- A unit cancelled as a mistake (cancelled_at) no longer counts.
ALTER TABLE register.contract_unit
  ADD CONSTRAINT contract_unit_no_overlap
  EXCLUDE USING gist (elevator_id WITH =, coverage WITH &&) WHERE (cancelled_at IS NULL);
--> statement-breakpoint
-- At most one fee applies to a unit on any day.
ALTER TABLE register.fee_version
  ADD CONSTRAINT fee_version_no_overlap
  EXCLUDE USING gist (contract_unit_id WITH =, effective WITH &&);
--> statement-breakpoint
-- Fees and contract units are history: corrections end a period and start a
-- new one, they never delete. Clients, buildings and elevators are archived.
-- (lift_app has no DELETE on register tables by default, migration 0002.)
COMMENT ON TABLE register.fee_version IS 'Monthly fee net of VAT per contract unit; periods start on the 1st and never overlap.';
--> statement-breakpoint
-- Who created or changed a register row (cross-schema FKs are hand-written, ADR-002).
ALTER TABLE register.client
  ADD CONSTRAINT client_created_by_fk FOREIGN KEY (created_by) REFERENCES identity."user"(id),
  ADD CONSTRAINT client_updated_by_fk FOREIGN KEY (updated_by) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE register.building
  ADD CONSTRAINT building_created_by_fk FOREIGN KEY (created_by) REFERENCES identity."user"(id),
  ADD CONSTRAINT building_updated_by_fk FOREIGN KEY (updated_by) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE register.elevator
  ADD CONSTRAINT elevator_created_by_fk FOREIGN KEY (created_by) REFERENCES identity."user"(id),
  ADD CONSTRAINT elevator_updated_by_fk FOREIGN KEY (updated_by) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE register.contract
  ADD CONSTRAINT contract_created_by_fk FOREIGN KEY (created_by) REFERENCES identity."user"(id),
  ADD CONSTRAINT contract_updated_by_fk FOREIGN KEY (updated_by) REFERENCES identity."user"(id);
--> statement-breakpoint
ALTER TABLE register.fee_version
  ADD CONSTRAINT fee_version_created_by_fk FOREIGN KEY (created_by) REFERENCES identity."user"(id);
