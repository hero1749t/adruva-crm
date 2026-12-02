-- Add essential custom fields for scraped MQL CSV imports
INSERT INTO public.custom_field_definitions (entity_type, field_key, label, field_type, options, is_required, is_visible, sort_order)
VALUES
  ('lead', 'sector_code', 'Sector / Industry', 'text', '[]'::jsonb, false, true, -27),
  ('lead', 'location', 'Location (City / Country)', 'text', '[]'::jsonb, false, true, -26),
  ('lead', 'mql_score', 'MQL Score (8-Factor)', 'number', '[]'::jsonb, false, true, -25),
  ('lead', 'opportunity_id', 'Opportunity ID', 'text', '[]'::jsonb, false, true, -24)
ON CONFLICT (entity_type, field_key) DO UPDATE
SET
  label = EXCLUDED.label,
  field_type = EXCLUDED.field_type,
  is_visible = EXCLUDED.is_visible,
  sort_order = EXCLUDED.sort_order;
