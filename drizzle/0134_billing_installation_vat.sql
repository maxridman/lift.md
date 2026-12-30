-- Installation work in residential buildings carries 20 % VAT from 2026-12-30 (ADR-122, Max
-- the same day): only the maintenance service is exempt there. Written by hand, data only.
-- The exempt rule seeded by 0036 ends the day before and stays as history, so submitted
-- offers keep the rule they were priced with. If accounting already ended that rule,
-- neither statement does anything: its own newer rule stays.
UPDATE billing.vat_rule
   SET effective = daterange(lower(effective), DATE '2026-12-30', '[)')
 WHERE id = '0193f1c2-0000-7000-8000-00000000b102'
   AND upper_inf(effective) AND lower(effective) < DATE '2026-12-30';--> statement-breakpoint
INSERT INTO billing.vat_rule (id, building_type, line_kind, treatment, rate_bp, legal_basis, effective)
SELECT '0193f1c2-0000-7000-8000-00000000b203', 'residential', 'project_work', 'standard', 2000,
       'Cota standard TVA 20% conform art.96 lit.a) CF RM', '[2026-12-30,)'
 WHERE EXISTS (
   SELECT 1 FROM billing.vat_rule
    WHERE id = '0193f1c2-0000-7000-8000-00000000b102' AND upper(effective) = DATE '2026-12-30')
ON CONFLICT DO NOTHING;
