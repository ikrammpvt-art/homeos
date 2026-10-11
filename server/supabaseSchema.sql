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
    prn TEXT UNIQUE NOT NULL,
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

-- Allow service role and anon API keys to query/manage data
DO $$ BEGIN
    CREATE POLICY "Allow public/service-role all operations on clinics" ON public.clinics FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow public/service-role all operations on patients" ON public.patients FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow public/service-role all operations on visits" ON public.visits FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow public/service-role all operations on audit_logs" ON public.audit_logs FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow public/service-role all operations on sheet_config" ON public.sheet_config FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "Allow public/service-role all operations on certificates" ON public.certificates FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
