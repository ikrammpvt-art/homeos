BEGIN;

ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sheet_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.patients DROP CONSTRAINT IF EXISTS patients_prn_key;
CREATE UNIQUE INDEX IF NOT EXISTS patients_clinic_prn_unique ON public.patients (clinic_code, prn);
CREATE UNIQUE INDEX IF NOT EXISTS patients_clinic_id_unique ON public.patients (clinic_code, id);

ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS clinic_code TEXT;
ALTER TABLE public.certificates ADD COLUMN IF NOT EXISTS raw_data JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS raw_data JSONB NOT NULL DEFAULT '{}'::jsonb;
UPDATE public.certificates c SET clinic_code = p.clinic_code FROM public.patients p
WHERE c.patient_id = p.id AND c.clinic_code IS NULL;
ALTER TABLE public.certificates ALTER COLUMN clinic_code SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_certificates_clinic ON public.certificates (clinic_code);

ALTER TABLE public.visits DROP CONSTRAINT IF EXISTS visits_patient_id_fkey;
ALTER TABLE public.visits DROP CONSTRAINT IF EXISTS visits_tenant_patient_fkey;
ALTER TABLE public.visits ADD CONSTRAINT visits_tenant_patient_fkey
FOREIGN KEY (clinic_code, patient_id) REFERENCES public.patients (clinic_code, id) ON DELETE CASCADE;
ALTER TABLE public.certificates DROP CONSTRAINT IF EXISTS certificates_patient_id_fkey;
ALTER TABLE public.certificates DROP CONSTRAINT IF EXISTS certificates_tenant_patient_fkey;
ALTER TABLE public.certificates ADD CONSTRAINT certificates_tenant_patient_fkey
FOREIGN KEY (clinic_code, patient_id) REFERENCES public.patients (clinic_code, id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.prevent_tenant_move() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.clinic_code IS DISTINCT FROM NEW.clinic_code THEN
    RAISE EXCEPTION 'Records cannot be moved between clinics';
  END IF;
  RETURN NEW;
END;
$$;
DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['patients', 'visits', 'certificates'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS prevent_tenant_move ON public.%I', table_name);
    EXECUTE format('CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_tenant_move()', table_name);
  END LOOP;
END;
$$;

DO $$
DECLARE policy_record RECORD;
BEGIN
  FOR policy_record IN SELECT schemaname, tablename, policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN ('clinics', 'patients', 'visits', 'audit_logs', 'sheet_config', 'certificates') LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', policy_record.policyname, policy_record.schemaname, policy_record.tablename);
  END LOOP;
END;
$$;
REVOKE ALL ON public.clinics, public.patients, public.visits, public.audit_logs, public.sheet_config, public.certificates FROM anon, authenticated;
GRANT ALL ON public.clinics, public.patients, public.visits, public.audit_logs, public.sheet_config, public.certificates TO service_role;

CREATE TABLE IF NOT EXISTS public.clinic_prn_sequences (
  clinic_code TEXT PRIMARY KEY,
  last_prn BIGINT NOT NULL DEFAULT 0
);
ALTER TABLE public.clinic_prn_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_prn_sequences FROM anon, authenticated;
GRANT ALL ON public.clinic_prn_sequences TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_clinic_prn(requested_clinic TEXT) RETURNS BIGINT
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE next_prn BIGINT;
BEGIN
  IF requested_clinic IS NULL OR requested_clinic !~ '^[A-Z0-9_-]+$' OR requested_clinic = 'GUEST' THEN
    RAISE EXCEPTION 'Valid clinic code is required';
  END IF;
  INSERT INTO public.clinic_prn_sequences (clinic_code, last_prn)
  VALUES (requested_clinic, COALESCE((SELECT MAX(prn::BIGINT) FROM public.patients
    WHERE clinic_code = requested_clinic AND prn ~ '^[0-9]+$'), 0) + 1)
  ON CONFLICT (clinic_code) DO UPDATE SET last_prn = GREATEST(clinic_prn_sequences.last_prn,
    COALESCE((SELECT MAX(prn::BIGINT) FROM public.patients WHERE clinic_code = requested_clinic AND prn ~ '^[0-9]+$'), 0)) + 1
  RETURNING last_prn INTO next_prn;
  RETURN next_prn;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_clinic_prn(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_clinic_prn(TEXT) TO service_role;

COMMIT;
