-- =========================================================================
-- SANJEEVANI HOMEOCARE - SUPABASE POSTGRESQL PRODUCTION DATABASE SCHEMA
-- Cloud Database Architecture for Patients, Visits, Audit Logs & Multi-Tenancy
-- =========================================================================

-- Enable UUID extension if needed
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. CLINICS TABLE (Multi-Tenant Clinic Vault)
CREATE TABLE IF NOT EXISTS public.clinics (
    id TEXT PRIMARY KEY,
    clinic_code TEXT UNIQUE NOT NULL,
    clinic_name TEXT NOT NULL,
    doctor_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    registration_no TEXT,
    doctor_pin TEXT,
    doctor_password TEXT,
    reception_pin TEXT DEFAULT '1234',
    reception_login_id TEXT,
    reception_password TEXT,
    reception_staff_name TEXT DEFAULT 'Front Desk Staff',
    auth_method TEXT DEFAULT 'google',
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- 2. PATIENTS TABLE (Form22 Demographics, PRN, Photo & Barcodes)
CREATE TABLE IF NOT EXISTS public.patients (
    id TEXT PRIMARY KEY,
    prn TEXT NOT NULL,
    clinic_code TEXT NOT NULL DEFAULT 'PEACE',
    clinic_id TEXT,
    title TEXT,
    first_name TEXT NOT NULL,
    middle_name TEXT,
    surname TEXT NOT NULL,
    guardian_prefix TEXT,
    guardian_name TEXT,
    mothers_name TEXT,
    gender TEXT,
    age NUMERIC,
    age_unit TEXT DEFAULT 'Years',
    dob DATE,
    email TEXT,
    phone TEXT,
    house_no TEXT,
    street_building TEXT,
    village_area TEXT,
    city TEXT,
    state TEXT,
    country TEXT DEFAULT 'India',
    ref_by_doctor TEXT,
    ref_to_doctor TEXT,
    photo_url TEXT,
    registered_date TEXT,
    registered_time TEXT,
    raw_data JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- 3. VISITS & CONSULTATIONS TABLE (OPD Paper, Trajectory, Rubrics, Generals, Vitals)
CREATE TABLE IF NOT EXISTS public.visits (
    id TEXT PRIMARY KEY,
    clinic_code TEXT NOT NULL DEFAULT 'PEACE',
    patient_id TEXT REFERENCES public.patients(id) ON DELETE CASCADE,
    prn TEXT NOT NULL,
    opd_no TEXT NOT NULL,
    visit_no INTEGER DEFAULT 1,
    date TEXT NOT NULL,
    time TEXT,
    status TEXT DEFAULT 'Completed',
    is_new_patient BOOLEAN DEFAULT FALSE,
    vitals JSONB DEFAULT '{}'::jsonb,
    symptoms JSONB DEFAULT '[]'::jsonb,
    case_history JSONB DEFAULT '{}'::jsonb,
    physical_generals JSONB DEFAULT '{}'::jsonb,
    mind_languages JSONB DEFAULT '{}'::jsonb,
    functional_matrix JSONB DEFAULT '{}'::jsonb,
    prescriptions JSONB DEFAULT '[]'::jsonb,
    prescription_language TEXT DEFAULT 'English',
    follow_up_date TEXT,
    doctor_notes TEXT,
    fees_charged NUMERIC DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- 4. AUDIT LOGS TABLE (Immutable Medical-Legal Compliance Ledger)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY,
    timestamp TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    actor_name TEXT NOT NULL,
    role TEXT NOT NULL,
    clinic_code TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT,
    severity TEXT DEFAULT 'info',
    ip_address TEXT
);

-- 5. SHEET CONFIG TABLE (Google Sheet Real-Time Sync Settings)
CREATE TABLE IF NOT EXISTS public.sheet_config (
    id TEXT PRIMARY KEY DEFAULT 'primary',
    sheet_url TEXT,
    webhook_url TEXT,
    auto_sync_enabled BOOLEAN DEFAULT TRUE,
    last_synced_at TIMESTAMPTZ,
    total_synced_rows INTEGER DEFAULT 0
);

-- 6. CERTIFICATES & CASE DOCUMENTS
CREATE TABLE IF NOT EXISTS public.certificates (
    id TEXT PRIMARY KEY,
    patient_id TEXT REFERENCES public.patients(id) ON DELETE CASCADE,
    clinic_code TEXT NOT NULL,
    raw_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    prn TEXT NOT NULL,
    certificate_type TEXT NOT NULL,
    title TEXT,
    content TEXT,
    issued_date TEXT,
    doctor_name TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- =========================================================================
-- INDEXES FOR HIGH-PERFORMANCE MEDICAL LOOKUPS
-- =========================================================================
CREATE INDEX IF NOT EXISTS idx_patients_prn ON public.patients (prn);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON public.patients (phone);
CREATE INDEX IF NOT EXISTS idx_patients_clinic ON public.patients (clinic_code);
CREATE INDEX IF NOT EXISTS idx_visits_clinic ON public.visits (clinic_code);
CREATE INDEX IF NOT EXISTS idx_visits_patient_id ON public.visits (patient_id);
CREATE INDEX IF NOT EXISTS idx_visits_prn ON public.visits (prn);
CREATE INDEX IF NOT EXISTS idx_visits_opd_no ON public.visits (opd_no);
CREATE INDEX IF NOT EXISTS idx_audit_clinic ON public.audit_logs (clinic_code, timestamp DESC);

-- =========================================================================
-- INITIAL SEED DATA (Default Sanjeevani & PEACE Clinics)
-- =========================================================================
INSERT INTO public.clinics (id, clinic_code, clinic_name, doctor_name, email, phone, registration_no, doctor_pin, reception_pin, reception_login_id, reception_password, reception_staff_name, auth_method)
VALUES 
    ('clinic-default-1', 'PEACE', 'PEACE Clinical Homeopathy & Research Center', 'Dr. Ekram Qureshi', 'ekramqureshi@gmail.com', '+91 98765 43210', 'MCH/2020/5512', 'DR-2026', '1234', 'reception@peaceclinic.in', 'peace123', 'Pooja (Front Desk)', 'google'),
    ('clinic-default-2', 'SANJEEVANI', 'Sanjeevani Classical Homeo Clinic', 'Dr. A. K. Kulkarni', 'dr.kulkarni.homoeo@gmail.com', '+91 98220 12345', 'BOM/1998/1420', 'DOCTOR77', '1234', 'reception@sanjeevani.in', 'sanjeevani123', 'Front Desk Staff', 'google')
ON CONFLICT (clinic_code) DO NOTHING;

INSERT INTO public.sheet_config (id, sheet_url, webhook_url, auto_sync_enabled, total_synced_rows)
VALUES ('primary', 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit', '', TRUE, 18)
ON CONFLICT (id) DO NOTHING;

-- =========================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =========================================================================
ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sheet_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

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
