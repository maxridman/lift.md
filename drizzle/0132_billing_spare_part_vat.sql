-- Spare parts carry 20 % VAT in every building (ADR-122, Max 2026-12-30): only the
-- maintenance service in residential buildings is exempt. Written by hand, data only.
-- Fixed ids and no conflict target: a re-run skips both rows, and so does a rule the
-- accountant already entered for the same building type (vat_rule_no_overlap).
INSERT INTO billing.vat_rule (id, building_type, line_kind, treatment, rate_bp, legal_basis, effective)
VALUES
  ('0193f1c2-0000-7000-8000-00000000b201', 'commercial', 'spare_part', 'standard', 2000,
   'Cota standard TVA 20% conform art.96 lit.a) CF RM', '[2020-01-01,)'),
  ('0193f1c2-0000-7000-8000-00000000b202', 'residential', 'spare_part', 'standard', 2000,
   'Cota standard TVA 20% conform art.96 lit.a) CF RM', '[2020-01-01,)')
ON CONFLICT DO NOTHING;
