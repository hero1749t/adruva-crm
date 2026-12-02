-- Prevent premature client creation on Lead Won before Meeting + 8-Point Handoff
DROP TRIGGER IF EXISTS trigger_lead_won ON public.leads;
DROP TRIGGER IF EXISTS on_lead_won ON public.leads;
