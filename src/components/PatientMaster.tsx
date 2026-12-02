import React, { useState, useEffect } from 'react';
import { normalizePrn } from '../utils/prn';
import { findPatients } from '../utils/patientSearch';
import { earlierVisits } from '../utils/visitHistory';
import { FIELD_ORDER, cleanAddress, cleanName, cleanPhone, indianMobile, validatePatientForm, type PatientField } from '../utils/patientForm';
import { ageFromDob, formatAge, formatAgeShort } from '../utils/age';
import { formatFullName, titleForGender } from '../utils/names';
import { CASE_BEFORE_TAKING_MAX, caseBeforeTakingProblem } from '../utils/vitals';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { Patient, Gender, AgeUnit, Vitals } from '../types';
import { BarcodeView } from './BarcodeView';
import { 
  Check, 
  UserPlus, 
  ArrowRight, 
  RefreshCw,
  Search,
  RotateCw,
  Activity,
  Scale,
  Stethoscope,
  CheckCircle2,
  UserCheck,
  Calendar,
  Phone,
  MapPin,
  Clock,
  Heart,
  FileSpreadsheet,
  Camera,
  Upload,
  X,
  Loader2,
  Trash2
} from 'lucide-react';
import { ExportDataModal } from './ExportDataModal';
import { uploadPatientPhoto, getPatientPhotoSrc } from '../services/photoStorageService';
import { PatientAvatar } from './PatientAvatar';

export const PatientMaster: React.FC = () => {
  const { 
    patients, 
    visits,
    addPatient, 
    updatePatient,
    generateNextPrn, 
    createOpdVisit, 
    updateVisit,
    setActiveTab, 
    setSelectedPatientId
  } = useClinic();
  const { isDoctor, isReceptionist, user } = useAuth();
  const clinicCode = user?.clinicCode || 'PEACE';

  // Intake Mode: 'new' = New Patient Registration, 'followup' = Follow-up Patient Triage
  const [intakeMode, setIntakeMode] = useState<'new' | 'followup'>('new');

  // Follow-up specific state
  const [followUpSearch, setFollowUpSearch] = useState('');
  const [selectedFollowUpPatient, setSelectedFollowUpPatient] = useState<Patient | null>(null);
  const [followUpWeight, setFollowUpWeight] = useState('');
  const [followUpPulse, setFollowUpPulse] = useState('');
  const [followUpBpSys, setFollowUpBpSys] = useState('');
  const [followUpBpDia, setFollowUpBpDia] = useState('');
  const [followUpCaseBeforeTaking, setFollowUpCaseBeforeTaking] = useState('');
  const [followUpCaseBeforeTakingError, setFollowUpCaseBeforeTakingError] = useState('');
  const [followUpDispatchToast, setFollowUpDispatchToast] = useState<string | null>(null);

  // Editing state (null for new patient, patient ID when editing an existing patient)
  const [editingPatientId, setEditingPatientId] = useState<string | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // New Patient Form State
  const [prn, setPrn] = useState<string>(generateNextPrn());
  const [title, setTitle] = useState('Mr.');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [surname, setSurname] = useState('');
  const [guardianPrefix, setGuardianPrefix] = useState('Father');
  const [guardianName, setGuardianName] = useState('');
  const [mothersName, setMothersName] = useState('');
  const [gender, setGender] = useState<Gender>('Male');
  const [age, setAge] = useState<number | ''>('');
  const [ageUnit, setAgeUnit] = useState<AgeUnit>('Years');
  const [dob, setDob] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // Single Address and City
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Pune');

  // Single Referral
  const [refByDoctor, setRefByDoctor] = useState('SELF');
  const [refToDoctor, setRefToDoctor] = useState('SELF');

  // Before Case Taking: saved on the OPD visit created by "Proceed to OPD", never on the patient.
  const [caseBeforeTaking, setCaseBeforeTaking] = useState('');
  const [caseBeforeTakingError, setCaseBeforeTakingError] = useState('');

  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [previewSrc, setPreviewSrc] = useState<string>('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isWebcamOpen, setIsWebcamOpen] = useState(false);
  const [webcamError, setWebcamError] = useState<string | null>(null);

  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const pendingUploadPromiseRef = React.useRef<Promise<string> | null>(null);

  // Start webcam stream
  const startWebcam = async () => {
    setWebcamError(null);
    setIsWebcamOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 640 },
          facingMode: 'user',
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: any) {
      console.warn('[Webcam] Could not access camera:', err);
      setWebcamError('Unable to access webcam. Please check camera permissions or upload an image file.');
    }
  };

  // Stop webcam stream cleanly
  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setIsWebcamOpen(false);
    setWebcamError(null);
  };

  // Ensure stream attaches when video element mounts
  useEffect(() => {
    if (isWebcamOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [isWebcamOpen]);

  // Clean up webcam stream on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  const processAndUploadPhoto = (source: Blob | File) => {
    // 1. Instant 0ms preview for receptionist
    const localPreview = URL.createObjectURL(source);
    setPreviewSrc(localPreview);

    // 2. Background upload to the private patient-photos bucket (folder = clinic id)
    setIsUploadingPhoto(true);
    const uploadPromise = uploadPatientPhoto(source, user?.clinicId || '', 2500)
      .then(uploadedUrl => {
        setPhotoUrl(uploadedUrl);
        return uploadedUrl;
      })
      .catch(err => {
        console.warn('[PatientMaster] Photo upload failed, using fallback:', err);
        return '';
      })
      .finally(() => {
        setIsUploadingPhoto(false);
        pendingUploadPromiseRef.current = null;
      });

    pendingUploadPromiseRef.current = uploadPromise;
  };

  const handleCaptureFrame = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const size = Math.min(video.videoWidth, video.videoHeight) || 400;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sx = (video.videoWidth - size) / 2;
    const sy = (video.videoHeight - size) / 2;
    ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);

    stopWebcam();

    canvas.toBlob(blob => {
      if (!blob) return;
      processAndUploadPhoto(blob);
    }, 'image/jpeg', 0.88);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processAndUploadPhoto(file);
    e.target.value = '';
  };

  const handleRemovePhoto = () => {
    setPhotoUrl('');
    setPreviewSrc('');
    pendingUploadPromiseRef.current = null;
  };

  const [saveNotification, setSaveNotification] = useState<string | null>(null);

  // Live date and time for header
  const [nowDateStr, setNowDateStr] = useState('');
  const [nowTimeStr, setNowTimeStr] = useState('');

  useEffect(() => {
    const updateDateTime = () => {
      const now = new Date();
      const d = String(now.getDate()).padStart(2, '0');
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const y = String(now.getFullYear()).slice(-2);
      setNowDateStr(`${d}-${m}-${y}`);
      setNowTimeStr(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }));
    };
    updateDateTime();
    const interval = setInterval(updateDateTime, 30000);
    return () => clearInterval(interval);
  }, []);

  // The date of birth is the source of truth: when it is set, the age is worked out from it.
  const handleDobChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newDob = e.target.value;
    setDob(newDob);
    const fromDob = ageFromDob(newDob);
    if (fromDob) {
      setAge(fromDob.age);
      setAgeUnit(fromDob.unit);
    }
  };

  // Typing an age means the exact birth date is unknown, so any old date of birth is dropped.
  const handleAgeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
    setAge(digits ? Number(digits) : '');
    setDob('');
    setFieldErrors(er => ({ ...er, age: undefined, dob: undefined }));
  };

  const handleGenderChange = (g: Gender) => {
    setGender(g);
    setTitle(t => titleForGender(g, t));
  };

  const hasDob = ageFromDob(dob) !== null;
  const todayIso = new Date().toISOString().split('T')[0];

  // Messages for fields that are still wrong after pressing Save (shown in red under each field).
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<PatientField, string>>>({});
  const [saving, setSaving] = useState(false);
  const clearError = (f: PatientField) => setFieldErrors(e => (e[f] ? { ...e, [f]: undefined } : e));
  const errorBorder = (f: PatientField) => (fieldErrors[f] ? ' border-rose-600 dark:border-rose-500 ring-1 ring-rose-600' : '');
  const FieldError: React.FC<{ f: PatientField }> = ({ f }) =>
    fieldErrors[f] ? <p id={`pm-${f}-error`} className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-400">{fieldErrors[f]}</p> : null;
  const fieldA11y = (f: PatientField) => ({ id: `pm-${f}`, 'aria-invalid': Boolean(fieldErrors[f]), 'aria-describedby': fieldErrors[f] ? `pm-${f}-error` : undefined });

  // What gets saved: the age worked out from the date of birth, else the age that was typed.
  const ageToSave = () => {
    const fromDob = ageFromDob(dob);
    return fromDob
      ? { age: fromDob.age, ageUnit: fromDob.unit, dob }
      : { age: Number(age) || 0, ageUnit, dob: '' };
  };

  // Check if entered PRN is already assigned to another patient
  const conflictingPatient = prn.trim()
    ? patients.find(
        p => p.id !== editingPatientId && p.prn && normalizePrn(p.prn) === normalizePrn(prn)
      )
    : null;
  const isDuplicatePrn = !!conflictingPatient;

  // The HomeOS Patient ID is made by the database when the patient is saved, and never changes.
  const editingHpId = patients.find(p => p.id === editingPatientId)?.hpId || '';

  // Same first name, surname and mobile number as someone already registered here: probably the same
  // person. A friendly warning only (twins and families exist), never a block.
  const possibleDuplicate = (() => {
    if (editingPatientId) return null;
    const mobile = indianMobile(phone);
    const fn = firstName.trim().toLowerCase(), sn = surname.trim().toLowerCase();
    if (!mobile || !fn || !sn) return null;
    return patients.find(p => (p.firstName || '').trim().toLowerCase() === fn && (p.surname || '').trim().toLowerCase() === sn && indianMobile(p.phone || '') === mobile) || null;
  })();

  // Auto-sync PRN only for NEW patients (never override an existing patient's PRN being edited)
  useEffect(() => {
    if (!editingPatientId) {
      const isTaken = patients.some(
        p => p.prn && p.prn.trim().toLowerCase() === prn.trim().toLowerCase()
      );
      if (isTaken || !prn.trim()) {
        setPrn(generateNextPrn());
      }
    }
  }, [patients, editingPatientId]);

  const resetForm = () => {
    stopWebcam();
    setFieldErrors({});
    setEditingPatientId(null);
    setPrn(generateNextPrn());
    setTitle('Mr.');
    setFirstName('');
    setMiddleName('');
    setSurname('');
    setGuardianPrefix('Father');
    setGuardianName('');
    setMothersName('');
    setGender('Male');
    setAge('');
    setDob('');
    setEmail('');
    setPhone('');
    setAddress('');
    setCity('Pune');
    setRefByDoctor('SELF');
    setRefToDoctor('SELF');
    setCaseBeforeTaking('');
    setCaseBeforeTakingError('');
    setPhotoUrl('');
    setPreviewSrc('');
  };

  const handleSavePatient = async (andGoToOpd = false) => {
    if (saving) return; // a second click while saving would register the patient twice
    const problems = validatePatientForm({
      firstName, middleName, surname, guardianName, mothersName,
      age, ageUnit, dob: ageFromDob(dob) ? dob : (dob ? dob : ''), phone, address, city, refByDoctor,
    }, todayIso);
    if (Object.keys(problems).length) {
      setFieldErrors(problems);
      const first = FIELD_ORDER.find(f => problems[f]);
      if (first) document.getElementById(`pm-${first}`)?.focus();
      return;
    }
    setFieldErrors({});

    if (isDuplicatePrn && conflictingPatient) {
      alert(`PRN NO "${prn}" is already assigned to ${formatFullName(conflictingPatient)}. Each patient must have a unique PRN.`);
      return;
    }

    // Proceed to OPD also creates the visit, so the intake note must be written before it can.
    // Save Record alone still works: there is no visit yet, and a visit note cannot live on a patient.
    if (andGoToOpd) {
      const noteProblem = caseBeforeTakingProblem(caseBeforeTaking);
      if (noteProblem) {
        setCaseBeforeTakingError(noteProblem);
        document.getElementById('pm-caseBeforeTaking')?.focus();
        return;
      }
    }
    setCaseBeforeTakingError('');

    setSaving(true);
    try {
      await savePatientNow(andGoToOpd);
    } finally {
      setSaving(false);
    }
  };

  const savePatientNow = async (andGoToOpd: boolean) => {
    const cleanMobile = indianMobile(phone);

    // Await any in-flight background photo upload with quick safeguard timeout
    let finalPhotoUrl = photoUrl;
    if (pendingUploadPromiseRef.current) {
      try {
        // Wait for the photo upload. The on-screen preview (blob:) only lives in this tab, so it is never saved.
        const uploaded = await Promise.race([
          pendingUploadPromiseRef.current,
          new Promise<string>(resolve => setTimeout(() => resolve(''), 10000))
        ]);
        if (uploaded && !uploaded.startsWith('blob:')) finalPhotoUrl = uploaded;
      } catch {
        finalPhotoUrl = photoUrl && !photoUrl.startsWith('blob:') ? photoUrl : '';
      }
    }

    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = String(now.getFullYear()).slice(-2);
    const dateStr = `${d}-${m}-${y}`;
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    if (editingPatientId) {
      // UPDATE EXISTING PATIENT (Preserves permanent PRN and updates patient in-place)
      updatePatient(editingPatientId, {
        prn,
        title,
        firstName,
        middleName,
        surname,
        guardianPrefix,
        guardianName,
        mothersName,
        gender,
        ...ageToSave(),
        email,
        phone: cleanMobile,
        streetBuilding: address.trim(),
        city: city.trim() || 'Pune',
        refByDoctor: refByDoctor || 'SELF',
        refToDoctor: refToDoctor || 'SELF',
        photoUrl: finalPhotoUrl || '',
      });

      setSaveNotification(`Patient ${formatFullName({ title, firstName, surname })} (PRN: ${prn}) updated successfully!`);
      setTimeout(() => setSaveNotification(null), 3500);

      if (andGoToOpd) {
        createOpdVisit(editingPatientId, false, { caseBeforeTaking: caseBeforeTaking.trim() });
        setActiveTab('opd');
      } else {
        resetForm();
      }
    } else {
      // NEW PATIENT REGISTRATION (Assigns next available sequential PRN)
      const newPatient = addPatient({
        prn,
        title,
        firstName,
        middleName,
        surname,
        guardianPrefix,
        guardianName,
        mothersName,
        gender,
        ...ageToSave(),
        email,
        phone: cleanMobile,
        houseNo: '',
        streetBuilding: address.trim(),
        villageArea: '',
        city: city.trim() || 'Pune',
        state: '',
        country: 'India',
        refByDoctor: refByDoctor || 'SELF',
        refToDoctor: refToDoctor || 'SELF',
        photoUrl: finalPhotoUrl || '',
        registeredDate: dateStr,
        registeredTime: timeStr,
      });

      setSaveNotification(`New patient ${formatFullName({ title, firstName, surname })} (PRN: ${newPatient.prn}) registered successfully!`);
      setTimeout(() => setSaveNotification(null), 3500);

      if (andGoToOpd) {
        createOpdVisit(newPatient.id, true, { caseBeforeTaking: caseBeforeTaking.trim() }, newPatient);
        setActiveTab('opd');
      } else {
        resetForm();
      }
    }
  };

  const loadPatientForEditing = (p: Patient) => {
    setEditingPatientId(p.id);
    setPrn(p.prn);
    setTitle(p.title || 'Mr.');
    setFirstName(p.firstName || '');
    setMiddleName(p.middleName || '');
    setSurname(p.surname || '');
    setGuardianPrefix(p.guardianPrefix || 'Father');
    setGuardianName(p.guardianName || '');
    setMothersName(p.mothersName || '');
    setGender(p.gender || 'Male');
    const savedAge = ageFromDob(p.dob);
    setAge(savedAge ? savedAge.age : p.age ? p.age : '');
    setAgeUnit(savedAge ? savedAge.unit : p.ageUnit || 'Years');
    setDob(savedAge ? p.dob : '');
    setEmail(p.email || '');
    setPhone(p.phone || '');
    
    // Support legacy address structures
    const existingAddr = p.streetBuilding || [p.houseNo, p.villageArea].filter(Boolean).join(', ');
    setAddress(existingAddr);
    setCity(p.city || 'Pune');
    
    setRefByDoctor(p.refByDoctor || 'SELF');
    setRefToDoctor(p.refToDoctor || 'SELF');
    // The note belongs to the visit about to be created, so editing a patient starts it blank.
    setCaseBeforeTaking('');
    setCaseBeforeTakingError('');
    setPhotoUrl(p.photoUrl || '');
    setPreviewSrc('');
    setSelectedPatientId(p.id);
    setIntakeMode('new');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Follow-up search matching
  // Spelling mistakes allowed; best match first (exact PRN on top).
  const matchingFollowUpPatients = findPatients(patients, followUpSearch, 30).map(h => h.patient);

  // When patient is selected for follow-up, get previous visit vitals
  // Newest first, so "latest" really is the last visit and not whichever came first in the list.
  const selectedPatientVisits = selectedFollowUpPatient ? earlierVisits(visits, selectedFollowUpPatient.id) : [];
  const latestPastVisit = selectedPatientVisits[0];

  const handleSelectFollowUpPatient = (p: Patient) => {
    setSelectedFollowUpPatient(p);
    setFollowUpSearch('');
    // Preload previous vitals or leave blank for fresh check-in
    setFollowUpWeight('');
    setFollowUpPulse('');
    setFollowUpBpSys('');
    setFollowUpBpDia('');
    setFollowUpCaseBeforeTaking('');
    setFollowUpCaseBeforeTakingError('');
  };

  const handleProceedFollowUp = () => {
    if (!selectedFollowUpPatient) {
      alert('Please search and select a patient first.');
      return;
    }

    const noteProblem = caseBeforeTakingProblem(followUpCaseBeforeTaking);
    if (noteProblem) {
      setFollowUpCaseBeforeTakingError(noteProblem);
      document.getElementById('fu-caseBeforeTaking')?.focus();
      return;
    }

    const initialVitals: Partial<Vitals> = {
      weightKg: followUpWeight ? Number(followUpWeight) : '',
      pulseBpm: followUpPulse ? Number(followUpPulse) : '',
      bpSys: followUpBpSys ? Number(followUpBpSys) : '',
      bpDia: followUpBpDia ? Number(followUpBpDia) : '',
      caseBeforeTaking: followUpCaseBeforeTaking.trim(),
    };

    const newVisit = createOpdVisit(selectedFollowUpPatient.id, false, initialVitals);
    setFollowUpCaseBeforeTaking('');
    setFollowUpCaseBeforeTakingError('');

    if (isDoctor) {
      updateVisit(newVisit.id, { status: 'In Consultation' });
      setActiveTab('casepaper');
    } else {
      updateVisit(newVisit.id, { status: 'Waiting' });
      const patName = formatFullName({ title: selectedFollowUpPatient.title, firstName: selectedFollowUpPatient.firstName, surname: selectedFollowUpPatient.surname });
      setFollowUpDispatchToast(
        `Token #${newVisit.opdNo} (${patName}) sent to Doctor queue with Weight: ${followUpWeight || '--'} kg, Pulse: ${followUpPulse || '--'} bpm.`
      );
      setSelectedFollowUpPatient(null);
      setFollowUpWeight('');
      setFollowUpPulse('');
      setFollowUpBpSys('');
      setFollowUpBpDia('');
      setTimeout(() => setFollowUpDispatchToast(null), 4500);
    }
  };

  return (
    <div className="app-page space-y-5">
      {/* Toast Notifications */}
      {saveNotification && (
        <div className="animate-toast bg-teal-800 text-white px-4 py-2.5 rounded-lg shadow-sm flex items-center justify-between text-xs font-semibold">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-teal-200" />
            <span>{saveNotification}</span>
          </div>
        </div>
      )}

      {followUpDispatchToast && (
        <div className="animate-toast bg-teal-900 dark:bg-teal-800 text-white px-4 py-3 rounded-xl shadow-md flex items-center justify-between text-xs font-medium border border-teal-700">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{followUpDispatchToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setFollowUpDispatchToast(null)}
            className="text-teal-200 hover:text-white px-2 py-0.5 rounded cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TOP HEADER: Patient Intake Choice (New Patient vs Follow-Up Patient) */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-teal-800 dark:text-teal-400" />
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Front Desk Patient Intake
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Choose whether to register a first-time patient or triage an existing follow-up
          </p>
        </div>

        {/* Primary Option Switcher */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700/80">
          <button
            type="button"
            onClick={() => setIntakeMode('new')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              intakeMode === 'new'
                ? 'bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-300 shadow-xs border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>New Patient</span>
          </button>

          <button
            type="button"
            onClick={() => setIntakeMode('followup')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              intakeMode === 'followup'
                ? 'bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-300 shadow-xs border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Follow-Up Patient</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MODE 1: FOLLOW-UP PATIENT INTAKE (Quick search -> Weight & Pulse -> Consultant) */}
      {/* ========================================================================= */}
      {intakeMode === 'followup' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs relative">
          {/* Banner */}
          <div className="bg-slate-800 dark:bg-slate-900/95 text-white px-5 py-3 flex items-center justify-between border-b border-slate-700 dark:border-slate-800 rounded-t-xl">
            <div className="flex items-center gap-2.5">
              <span className="bg-teal-900/80 text-teal-200 px-2 py-0.5 rounded text-[11px] font-mono">Follow-Up</span>
              <h2 className="text-sm font-bold tracking-wide">Quick Follow-Up Triage & Vitals</h2>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-300 font-mono">
              <span>{nowDateStr || 'Today'}</span>
              <span>•</span>
              <span>{nowTimeStr || 'Now'}</span>
            </div>
          </div>

          <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
            {/* Step 1: Select / Search Existing Patient */}
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                1. Select Patient
              </label>

              {!selectedFollowUpPatient ? (
                <div className="relative">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-400" />
                    <input
                      type="text"
                      value={followUpSearch}
                      onChange={e => setFollowUpSearch(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-base sm:text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500 focus:bg-white dark:focus:bg-slate-900 font-medium"
                    />
                  </div>

                  {/* Autocomplete Dropdown - floats outside card without clipping */}
                  {followUpSearch.trim() && (
                    <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl z-50 max-h-72 overflow-y-auto">
                      {matchingFollowUpPatients.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          No matching registered patient found. You can switch to "New Patient" above.
                        </div>
                      ) : (
                        matchingFollowUpPatients.map(p => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleSelectFollowUpPatient(p)}
                            className="w-full p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between cursor-pointer transition-colors"
                          >
                            <div>
                              <div className="font-semibold text-xs text-slate-900 dark:text-slate-100">
                                {formatFullName(p)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {formatAgeShort(p) || '—'} / {p.gender} • {p.phone} • {p.city}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-teal-800 dark:text-teal-400 text-xs bg-teal-50 dark:bg-teal-950/60 px-2 py-1 rounded border border-teal-200 dark:border-teal-800/60">
                              {p.prn}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}

                  {/* Quick Select from Recent Patients if search is empty */}
                  {!followUpSearch.trim() && patients.length > 0 && (
                    <div className="pt-2">
                      <span className="text-[11px] text-slate-400 dark:text-slate-400 font-medium block mb-1.5">
                        Or select recent registered patient:
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {patients.slice(0, 5).map(p => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleSelectFollowUpPatient(p)}
                            className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-teal-900 dark:hover:text-teal-300 font-medium cursor-pointer transition-colors flex items-center gap-1.5"
                          >
                            <span>{formatFullName({ title: p.title, firstName: p.firstName, surname: p.surname })}</span>
                            <span className="font-mono text-[10px] text-slate-400 dark:text-slate-400">({p.prn})</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Selected Patient Dossier Banner */
                <div className="bg-teal-50/70 dark:bg-slate-950 p-4 rounded-xl border border-teal-200 dark:border-teal-900/40 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-teal-800 text-white flex items-center justify-center font-bold text-xs">
                      {selectedFollowUpPatient.firstName[0]}{selectedFollowUpPatient.surname[0]}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                          {formatFullName(selectedFollowUpPatient)}
                        </span>
                        <span className="font-mono font-bold text-xs text-teal-800 dark:text-teal-400 bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-teal-200 dark:border-teal-800/80">
                          {selectedFollowUpPatient.prn}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400 mt-1">
                        <span>{formatAgeShort(selectedFollowUpPatient) || '—'} • {selectedFollowUpPatient.gender}</span>
                        <span>•</span>
                        <span>{selectedFollowUpPatient.phone || 'No phone'}</span>
                        <span>•</span>
                        <span>{selectedFollowUpPatient.city || 'Pune'}</span>
                        {selectedPatientVisits.length > 0 && (
                          <>
                            <span>•</span>
                            <span className="text-teal-800 dark:text-teal-400 font-medium">
                              Visit #{selectedPatientVisits.length + 1} (Last: {latestPastVisit?.date})
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedFollowUpPatient(null)}
                    className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-white dark:hover:bg-slate-900 rounded-lg border border-slate-300 dark:border-slate-700 transition-colors cursor-pointer"
                  >
                    Change Patient
                  </button>
                </div>
              )}
            </div>

            {/* Step 2: Ask Weight & Pulse Rate (The core requirement) */}
            {selectedFollowUpPatient && (
              <div className="bg-slate-50/70 dark:bg-slate-950/70 p-5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-900 dark:text-teal-400">
                      2. Follow-Up Vitals
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 dark:text-slate-400">
                    Just ask Weight & Pulse Rate
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* Weight (kg) */}
                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Scale className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span>Weight (kg) *</span>
                      </label>
                      {latestPastVisit?.vitals?.weightKg ? (
                        <span className="text-[10px] text-slate-400 font-mono">
                          Last: {latestPastVisit.vitals.weightKg} kg
                        </span>
                      ) : null}
                    </div>
                    <input
                      type="number"
                      step="0.1"
                      value={followUpWeight}
                      onChange={e => setFollowUpWeight(e.target.value)}
                      autoFocus
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm font-bold rounded-md border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                    />
                  </div>

                  {/* Pulse Rate (bpm) */}
                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Heart className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                        <span>Pulse Rate (bpm) *</span>
                      </label>
                      {latestPastVisit?.vitals?.pulseBpm ? (
                        <span className="text-[10px] text-slate-400 font-mono">
                          Last: {latestPastVisit.vitals.pulseBpm} bpm
                        </span>
                      ) : null}
                    </div>
                    <input
                      type="number"
                      value={followUpPulse}
                      onChange={e => setFollowUpPulse(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm font-bold rounded-md border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                    />
                  </div>

                  {/* Optional BP: Systolic */}
                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        BP Systolic (mmHg)
                      </label>
                      <span className="text-[10px] text-slate-400">Optional</span>
                    </div>
                    <input
                      type="number"
                      value={followUpBpSys}
                      onChange={e => setFollowUpBpSys(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm rounded-md border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                    />
                  </div>

                  {/* Optional BP: Diastolic */}
                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        BP Diastolic (mmHg)
                      </label>
                      <span className="text-[10px] text-slate-400">Optional</span>
                    </div>
                    <input
                      type="number"
                      value={followUpBpDia}
                      onChange={e => setFollowUpBpDia(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm rounded-md border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>

                {/* Before Case Taking: required before the consultant can take the case */}
                <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="fu-caseBeforeTaking" className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Before Case Taking <span aria-hidden="true" className="text-rose-600">*</span>
                    </label>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Required to proceed</span>
                  </div>
                  <textarea
                    id="fu-caseBeforeTaking"
                    rows={2}
                    maxLength={CASE_BEFORE_TAKING_MAX}
                    value={followUpCaseBeforeTaking}
                    onChange={e => {
                      setFollowUpCaseBeforeTaking(e.target.value);
                      if (followUpCaseBeforeTakingError) setFollowUpCaseBeforeTakingError('');
                    }}
                    placeholder="Enter observation before case taking..."
                    aria-required="true"
                    aria-invalid={Boolean(followUpCaseBeforeTakingError)}
                    aria-describedby={followUpCaseBeforeTakingError ? 'fu-caseBeforeTaking-error' : undefined}
                    className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-md border resize-none outline-hidden transition-colors ${followUpCaseBeforeTakingError
                      ? 'border-rose-600 dark:border-rose-500 ring-1 ring-rose-600/50'
                      : 'border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20'}`}
                  />
                  {followUpCaseBeforeTakingError && (
                    <p id="fu-caseBeforeTaking-error" role="alert" className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                      {followUpCaseBeforeTakingError}
                    </p>
                  )}
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                    Saved with this visit and shown to the doctor on the case paper.
                  </p>
                </div>

                {/* Step 3: Proceed to Consultant Button */}
                <div className="pt-2 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFollowUpPatient(null);
                      setFollowUpWeight('');
                      setFollowUpPulse('');
                      setFollowUpBpSys('');
                      setFollowUpBpDia('');
                      setFollowUpCaseBeforeTaking('');
                      setFollowUpCaseBeforeTakingError('');
                    }}
                    className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer transition-colors"
                  >
                    Clear
                  </button>

                  <button
                    type="button"
                    onClick={handleProceedFollowUp}
                    className="px-6 py-2.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-[0.99] text-white rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center gap-2"
                  >
                    <Stethoscope className="w-4 h-4" />
                    <span>Proceed to Consultant</span>
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE 2: NEW PATIENT REGISTRATION (Form22 Clean Intake) */}
      {/* ========================================================================= */}
      {intakeMode === 'new' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs relative">
          {/* Form22 Header Banner */}
          <div className="bg-teal-800 dark:bg-slate-900/90 text-white px-4 sm:px-5 py-3 flex items-center justify-between border-b border-teal-700/50 dark:border-slate-800 rounded-t-xl">
            <div className="flex items-center gap-2.5">
              <span className="bg-teal-950/60 dark:bg-slate-950 px-2 py-0.5 rounded text-[11px] font-mono text-teal-200 dark:text-teal-400">Form22</span>
              <h2 className="text-sm sm:text-base font-bold tracking-wide">
                {editingPatientId ? `Edit Patient Record: ${firstName} ${surname}` : 'New Patient Master Registration'}
              </h2>
              {editingPatientId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="ml-2 text-xs bg-white/20 hover:bg-white/30 text-white px-2.5 py-0.5 rounded cursor-pointer transition-colors"
                >
                  Cancel & Switch to New
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-teal-100 dark:text-teal-300 font-mono">
              <span>Date: {nowDateStr || 'Today'}</span>
              <span>•</span>
              <span>{nowTimeStr || 'Now'}</span>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* PRN & Barcode Top Bar */}
            <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">PRN NO:</span>
                  {editingPatientId ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={prn}
                        readOnly
                        className="font-mono font-bold text-teal-900 dark:text-teal-300 text-base sm:text-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1 w-28 text-center cursor-not-allowed shadow-inner"
                        title="Permanent Matched PRN (Locked for existing patients)"
                      />
                      <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800 px-2 py-0.5 rounded">
                        Permanent Matched PRN
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={prn}
                        onChange={e => setPrn(e.target.value.toUpperCase())}
                        className={`font-mono font-bold text-base sm:text-lg rounded-lg px-3 py-1 w-28 text-center outline-none shadow-2xs transition-colors ${
                          isDuplicatePrn
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-2 border-rose-500 focus:border-rose-600'
                            : 'text-teal-900 dark:text-teal-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-teal-600'
                        }`}
                        title="Patient Registration Number (Sequential, defaults to next available: 0001, 0002...)"
                      />
                      <button
                        type="button"
                        onClick={() => setPrn(generateNextPrn())}
                        title="Generate next available sequential PRN"
                        className="text-slate-400 hover:text-teal-800 dark:hover:text-teal-400 p-1.5 hover:bg-white dark:hover:bg-slate-800 rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* HomeOS Patient ID: one ID, unique across every clinic */}
                <div className="text-[11px] text-slate-600 dark:text-slate-400" data-testid="patient-id-line">
                  Patient ID:{' '}
                  {editingHpId
                    ? <span className="font-mono font-bold text-teal-800 dark:text-teal-300 select-all">{editingHpId}</span>
                    : <span className="italic">created when you save</span>}
                </div>

                {possibleDuplicate && (
                  <div role="status" className="text-xs text-amber-900 dark:text-amber-200 font-medium bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-2.5 py-1.5 rounded-md">
                    This looks like <strong>{formatFullName(possibleDuplicate)}</strong> (PRN {possibleDuplicate.prn}), who is already registered with the same mobile number. For a returning patient, use <strong>Follow-up</strong> below instead of registering again.
                  </div>
                )}

                {/* Duplicate PRN warning banner */}
                {isDuplicatePrn && conflictingPatient && (
                  <div className="text-xs text-rose-700 dark:text-rose-400 font-medium bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-2.5 py-1 rounded-md">
                    ⚠️ PRN <strong>{prn}</strong> is already assigned to <strong>{formatFullName(conflictingPatient)}</strong>. PRN must be unique!
                  </div>
                )}
              </div>

              {/* Patient Photo Avatar & Webcam/Upload Controls */}
              <div className="flex items-center gap-3 bg-white dark:bg-slate-900 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
                <div className="relative">
                  <PatientAvatar
                    photoUrl={previewSrc || photoUrl}
                    name={`${firstName} ${surname}`.trim() || 'Patient'}
                    size="lg"
                  />
                  {isUploadingPhoto && (
                    <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-white animate-spin" />
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Patient Photo
                    </span>
                    {photoUrl && !previewSrc && (photoUrl.startsWith('photo:') || photoUrl.startsWith('https://')) && (
                      <span className="text-[9px] font-mono px-1.5 py-0.2 bg-teal-50 dark:bg-teal-950/80 text-teal-700 dark:text-teal-300 rounded border border-teal-200 dark:border-teal-800">
                        Cloud Synced
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={startWebcam}
                      title="Open Webcam to capture patient photo"
                      className="px-2.5 py-1 bg-teal-50 dark:bg-teal-950/70 hover:bg-teal-100 dark:hover:bg-teal-900 border border-teal-200 dark:border-teal-800/80 text-teal-800 dark:text-teal-300 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Camera</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Upload photo from computer"
                      className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload</span>
                    </button>

                    {(previewSrc || photoUrl) && (
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        title="Remove photo"
                        className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="w-40">
                <BarcodeView value={editingHpId || prn} />
              </div>
            </div>

            {/* BASIC DETAILS Section */}
            <div className="bg-slate-50/60 dark:bg-slate-950/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400">
                  Basic Patient Details
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-400">* Required for OPD Card</span>
              </div>

              {/* Name Row: Title, First, Middle, Surname */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Title</label>
                  <select
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                  >
                    <option>Mr.</option>
                    <option>Mrs.</option>
                    <option>Miss</option>
                    <option>Master</option>
                    <option>Dr.</option>
                    <option>Baby</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="pm-firstName" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">F.Name *</label>
                  <input
                    type="text"
                    value={firstName}
                    onChange={e => { setFirstName(cleanName(e.target.value)); clearError('firstName'); }}
                    {...fieldA11y('firstName')}
                    autoComplete="off"
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('firstName')}`}
                  />
                  <FieldError f="firstName" />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="pm-middleName" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">M.Name</label>
                  <input
                    type="text"
                    value={middleName}
                    onChange={e => { setMiddleName(cleanName(e.target.value)); clearError('middleName'); }}
                    {...fieldA11y('middleName')}
                    autoComplete="off"
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('middleName')}`}
                  />
                  <FieldError f="middleName" />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="pm-surname" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">S.Name (Surname) *</label>
                  <input
                    type="text"
                    value={surname}
                    onChange={e => { setSurname(cleanName(e.target.value)); clearError('surname'); }}
                    {...fieldA11y('surname')}
                    autoComplete="off"
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('surname')}`}
                  />
                  <FieldError f="surname" />
                </div>
              </div>

              {/* Guardian & Mother's Name */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Guardian Relation</label>
                  <select
                    value={guardianPrefix}
                    onChange={e => setGuardianPrefix(e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                  >
                    <option>Father</option>
                    <option>Husband</option>
                    <option>Mother</option>
                    <option>Guardian</option>
                    <option>Self</option>
                  </select>
                </div>
                <div className="sm:col-span-5">
                  <label htmlFor="pm-guardianName" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Guardian Name</label>
                  <input
                    type="text"
                    value={guardianName}
                    onChange={e => { setGuardianName(cleanName(e.target.value)); clearError('guardianName'); }}
                    {...fieldA11y('guardianName')}
                    autoComplete="off"
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('guardianName')}`}
                  />
                  <FieldError f="guardianName" />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="pm-mothersName" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Mother's Name</label>
                  <input
                    type="text"
                    value={mothersName}
                    onChange={e => { setMothersName(cleanName(e.target.value)); clearError('mothersName'); }}
                    {...fieldA11y('mothersName')}
                    autoComplete="off"
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('mothersName')}`}
                  />
                  <FieldError f="mothersName" />
                </div>
              </div>

              {/* Sex, Age, DOB, Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                {/* Sex Radios */}
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Sex</label>
                  <div className="flex items-center gap-3 p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="gender"
                        checked={gender === 'Male'}
                        onChange={() => handleGenderChange('Male')}
                        className="text-teal-600"
                      />
                      <span>Male</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="gender"
                        checked={gender === 'Female'}
                        onChange={() => handleGenderChange('Female')}
                        className="text-teal-600"
                      />
                      <span>Female</span>
                    </label>
                  </div>
                </div>

                {/* Age */}
                <div className="sm:col-span-3">
                  <label htmlFor="pm-age" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Age *</label>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={age}
                      onChange={handleAgeChange}
                      {...fieldA11y('age')}
                      disabled={hasDob}
                      title={hasDob ? 'Worked out from the date of birth. Clear the date of birth to type an age instead.' : undefined}
                      className={`w-20 p-2 disabled:opacity-70 disabled:cursor-not-allowed bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('age')}`}
                    />
                    <select
                      value={ageUnit}
                      disabled={hasDob}
                      onChange={e => setAgeUnit(e.target.value as AgeUnit)}
                      className="p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                    >
                      <option>Years</option>
                      <option>Months</option>
                      <option>Days</option>
                    </select>
                  </div>
                  <FieldError f="age" />
                </div>

                {/* Date of Birth */}
                <div className="sm:col-span-3">
                  <label htmlFor="pm-dob" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={dob}
                    max={todayIso}
                    min="1900-01-01"
                    onChange={e => { handleDobChange(e); setFieldErrors(er => ({ ...er, age: undefined, dob: undefined })); }}
                    {...fieldA11y('dob')}
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('dob')}`}
                  />
                  <FieldError f="dob" />
                </div>

                {/* Phone */}
                <div className="sm:col-span-3">
                  <label htmlFor="pm-phone" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Phone / Mobile</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="10-digit mobile"
                    value={phone}
                    onChange={e => { setPhone(cleanPhone(e.target.value)); clearError('phone'); }}
                    {...fieldA11y('phone')}
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500 font-mono placeholder:text-slate-400${errorBorder('phone')}`}
                  />
                  <FieldError f="phone" />
                </div>
              </div>


            </div>

            {/* CONTACT ADDRESS Section: Single Address & Single City Text Box */}
            <div className="bg-slate-50/60 dark:bg-slate-950/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400 block border-b border-slate-200 dark:border-slate-800 pb-2">
                Contact Address
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8">
                  <label htmlFor="pm-address" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={e => { setAddress(cleanAddress(e.target.value)); clearError('address'); }}
                    {...fieldA11y('address')}
                    autoComplete="off"
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('address')}`}
                  />
                  <FieldError f="address" />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="pm-city" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={e => { setCity(cleanName(e.target.value)); clearError('city'); }}
                    {...fieldA11y('city')}
                    autoComplete="off"
                    className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500${errorBorder('city')}`}
                  />
                  <FieldError f="city" />
                </div>
              </div>
            </div>

            {/* REFERRAL Section: Single Referral Box */}
            <div className="bg-slate-50/60 dark:bg-slate-950/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400 block border-b border-slate-200 dark:border-slate-800 pb-2">
                Referral
              </span>

              <div>
                <label htmlFor="pm-refByDoctor" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Referred By</label>
                <input
                  type="text"
                  value={refByDoctor}
                  onChange={e => { setRefByDoctor(cleanName(e.target.value, 60)); clearError('refByDoctor'); }}
                  {...fieldA11y('refByDoctor')}
                  autoComplete="off"
                  className={`w-full sm:w-1/2 p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500 font-semibold${errorBorder('refByDoctor')}`}
                />
                <FieldError f="refByDoctor" />
              </div>
            </div>

            {/* Before Case Taking: required to proceed, saved on the new OPD visit */}
            <div className="bg-slate-50/60 dark:bg-slate-950/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400 block border-b border-slate-200 dark:border-slate-800 pb-2">
                Before Case Taking
              </span>

              <div>
                <label htmlFor="pm-caseBeforeTaking" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Observation before case taking <span aria-hidden="true" className="text-rose-600">*</span>
                </label>
                <textarea
                  id="pm-caseBeforeTaking"
                  rows={3}
                  maxLength={CASE_BEFORE_TAKING_MAX}
                  value={caseBeforeTaking}
                  onChange={e => {
                    setCaseBeforeTaking(e.target.value);
                    if (caseBeforeTakingError) setCaseBeforeTakingError('');
                  }}
                  placeholder="Enter observation before case taking..."
                  aria-required="true"
                  aria-invalid={Boolean(caseBeforeTakingError)}
                  aria-describedby={caseBeforeTakingError ? 'pm-caseBeforeTaking-error' : undefined}
                  className={`w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border resize-none outline-hidden transition-colors ${caseBeforeTakingError
                    ? 'border-rose-600 dark:border-rose-500 ring-1 ring-rose-600'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500'}`}
                />
                {caseBeforeTakingError && (
                  <p id="pm-caseBeforeTaking-error" role="alert" className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                    {caseBeforeTakingError}
                  </p>
                )}
                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                  Required when you press Proceed to OPD. It is saved with the new OPD visit and shown to the doctor.
                </p>
              </div>
            </div>

            {/* Main Action Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer text-center"
              >
                {editingPatientId ? 'Cancel Edit' : 'Cancel / Reset'}
              </button>

              <button
                type="button"
                onClick={() => handleSavePatient(false)}
                disabled={isDuplicatePrn || saving}
                className={`min-h-[44px] px-5 py-2 rounded-lg text-white text-xs font-semibold shadow-xs transition-colors flex items-center justify-center gap-2 ${
                  isDuplicatePrn
                    ? 'bg-slate-400 cursor-not-allowed opacity-60'
                    : 'bg-slate-800 hover:bg-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 cursor-pointer'
                }`}
                title={isDuplicatePrn ? 'Cannot save duplicate PRN' : undefined}
              >
                <UserPlus className="w-4 h-4" />
                <span>{saving ? 'Saving…' : editingPatientId ? 'Update Patient' : 'Save Record'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSavePatient(true)}
                disabled={isDuplicatePrn || saving}
                className={`min-h-[44px] px-5 py-2 rounded-lg text-white text-xs font-semibold shadow-xs transition-colors flex items-center justify-center gap-2 ${
                  isDuplicatePrn
                    ? 'bg-slate-400 cursor-not-allowed opacity-60'
                    : 'bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 cursor-pointer'
                }`}
                title={isDuplicatePrn ? 'Cannot proceed with duplicate PRN' : undefined}
              >
                <span>{editingPatientId ? 'Update & Proceed to OPD' : 'Proceed to OPD'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Directory of registered patients */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h3 className="font-semibold text-slate-800 dark:text-slate-100 text-sm">Recent Registered Patients ({patients.length})</h3>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              className="px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-teal-800 dark:text-teal-300 rounded-md font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
              title="Export Client Data to Excel / CSV with Date Filters"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Export Excel</span>
            </button>
            <span className="text-xs text-slate-400 dark:text-slate-400 hidden sm:inline">Click any patient for Follow-up or Edit</span>
          </div>
        </div>

        <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
          <table className="w-full text-left text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <th className="p-2.5 font-semibold font-mono">PRN</th>
                <th className="p-2.5 font-semibold font-mono">Patient ID</th>
                <th className="p-2.5 font-semibold">Full Name</th>
                <th className="p-2.5 font-semibold">Age / Gender</th>
                <th className="p-2.5 font-semibold">Phone</th>
                <th className="p-2.5 font-semibold">City</th>
                <th className="p-2.5 font-semibold">Ref By</th>
                <th className="p-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {patients.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400 dark:text-slate-400 text-xs">
                    No patients registered yet in this clinic vault. Complete the Form22 intake above to register your first patient.
                  </td>
                </tr>
              ) : (
                patients.map(p => (
                <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="p-2.5 font-mono font-bold text-teal-800 dark:text-teal-400">{p.prn}</td>
                  <td className="p-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">{p.hpId || '—'}</td>
                  <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">
                    {formatFullName(p)}
                  </td>
                  <td className="p-2.5 text-slate-600 dark:text-slate-400">
                    {formatAge(p) || '—'} • {p.gender}
                  </td>
                  <td className="p-2.5 font-mono text-slate-600 dark:text-slate-400">{p.phone}</td>
                  <td className="p-2.5 text-slate-600 dark:text-slate-400">{p.city}</td>
                  <td className="p-2.5 text-slate-600 dark:text-slate-400">{p.refByDoctor}</td>
                  <td className="p-2.5 text-right space-x-2">
                    {/* Quick Follow-Up Button */}
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectFollowUpPatient(p);
                        setIntakeMode('followup');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-2.5 py-1 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 rounded font-medium cursor-pointer transition-colors"
                      title="Quick follow-up intake for this patient"
                    >
                      Follow-up
                    </button>

                    <button
                      onClick={() => loadPatientForEditing(p)}
                      className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded font-medium cursor-pointer transition-colors"
                    >
                      Edit
                    </button>

                    {isDoctor ? (
                      <button
                        onClick={() => {
                          createOpdVisit(p.id);
                          setActiveTab('casepaper');
                        }}
                        className="px-2.5 py-1 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded font-medium cursor-pointer transition-colors"
                      >
                        Open Case
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          createOpdVisit(p.id);
                          setActiveTab('opd');
                        }}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded font-medium cursor-pointer transition-colors"
                        title="Queue patient in OPD for vitals intake"
                      >
                        Queue in OPD
                      </button>
                    )}
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Webcam Viewfinder Modal */}
      {isWebcamOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-300 dark:border-slate-800 shadow-2xl overflow-hidden max-w-sm w-full animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-teal-400" />
                <h3 className="font-bold text-xs">Patient Webcam Capture</h3>
              </div>
              <button
                type="button"
                onClick={stopWebcam}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {webcamError ? (
                <div className="p-4 text-xs text-rose-600 bg-rose-50 dark:bg-rose-950/50 rounded-xl border border-rose-200 dark:border-rose-900 text-center">
                  {webcamError}
                </div>
              ) : (
                <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-black flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {/* Target frame guide */}
                  <div className="absolute inset-5 border-2 border-dashed border-teal-400/60 rounded-full pointer-events-none" />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={stopWebcam}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                {!webcamError && (
                  <button
                    type="button"
                    onClick={handleCaptureFrame}
                    className="px-4 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Capture Photo</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Export Records Modal */}
      <ExportDataModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        defaultPreset="today"
      />
    </div>
  );
};
