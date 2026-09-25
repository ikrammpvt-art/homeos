import React, { useState, useEffect } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { Patient, Gender, AgeUnit } from '../types';
import { BarcodeView } from './BarcodeView';
import { 
  Check, 
  UserPlus, 
  ArrowRight, 
  RefreshCw
} from 'lucide-react';

export const PatientMaster: React.FC = () => {
  const { 
    patients, 
    addPatient, 
    generateNextPrn, 
    createOpdVisit, 
    setActiveTab, 
    setSelectedPatientId
  } = useClinic();
  const { isDoctor } = useAuth();

  const [prn, setPrn] = useState<string>(generateNextPrn());
  const [title, setTitle] = useState('Mr.');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [surname, setSurname] = useState('');
  const [guardianPrefix, setGuardianPrefix] = useState('Father');
  const [guardianName, setGuardianName] = useState('');
  const [mothersName, setMothersName] = useState('');
  const [gender, setGender] = useState<Gender>('Male');
  const [age, setAge] = useState<number | ''>(25);
  const [ageUnit, setAgeUnit] = useState<AgeUnit>('Years');
  const [dob, setDob] = useState('2001-12-30');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // Single Address and City
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Pune');

  // Single Referral
  const [refByDoctor, setRefByDoctor] = useState('SELF');
  const [refToDoctor, setRefToDoctor] = useState('SELF');

  const [photoUrl, setPhotoUrl] = useState<string>('');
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

  // Auto calculate age from DOB
  const handleDobChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newDob = e.target.value;
    setDob(newDob);
    if (newDob) {
      const birth = new Date(newDob);
      const today = new Date();
      let calculatedAge = today.getFullYear() - birth.getFullYear();
      const m = today.getMonth() - birth.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
        calculatedAge--;
      }
      if (calculatedAge >= 0) {
        setAge(calculatedAge);
        setAgeUnit('Years');
      }
    }
  };

  const resetForm = () => {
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
    setPhotoUrl('');
  };

  const handleSavePatient = (andGoToOpd = false) => {
    if (!firstName.trim() || !surname.trim()) {
      alert('Please enter at least First Name and Surname.');
      return;
    }

    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = String(now.getFullYear()).slice(-2);
    const dateStr = `${d}-${m}-${y}`;
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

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
      age: Number(age) || 0,
      ageUnit,
      dob: dob || '2000-01-01',
      email,
      phone,
      houseNo: '',
      streetBuilding: address,
      villageArea: '',
      city: city || 'Pune',
      state: '',
      country: 'India',
      refByDoctor: refByDoctor || 'SELF',
      refToDoctor: refToDoctor || 'SELF',
      photoUrl: photoUrl || '',
      registeredDate: dateStr,
      registeredTime: timeStr,
    });

    setSaveNotification(`Patient ${title} ${firstName} ${surname} (PRN: ${newPatient.prn}) registered successfully!`);
    setTimeout(() => setSaveNotification(null), 3500);

    if (andGoToOpd) {
      createOpdVisit(newPatient.id, true);
      setActiveTab('opd');
    } else {
      resetForm();
    }
  };

  const loadPatientForEditing = (p: Patient) => {
    setPrn(p.prn);
    setTitle(p.title || 'Mr.');
    setFirstName(p.firstName || '');
    setMiddleName(p.middleName || '');
    setSurname(p.surname || '');
    setGuardianPrefix(p.guardianPrefix || 'Father');
    setGuardianName(p.guardianName || '');
    setMothersName(p.mothersName || '');
    setGender(p.gender || 'Male');
    setAge(p.age ?? '');
    setAgeUnit(p.ageUnit || 'Years');
    setDob(p.dob || '');
    setEmail(p.email || '');
    setPhone(p.phone || '');
    
    // Support legacy address structures
    const existingAddr = p.streetBuilding || [p.houseNo, p.villageArea].filter(Boolean).join(', ');
    setAddress(existingAddr);
    setCity(p.city || 'Pune');
    
    setRefByDoctor(p.refByDoctor || 'SELF');
    setRefToDoctor(p.refToDoctor || 'SELF');
    setPhotoUrl(p.photoUrl || '');
    setSelectedPatientId(p.id);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Toast Notification */}
      {saveNotification && (
        <div className="bg-teal-800 text-white px-4 py-2.5 rounded-lg shadow-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-teal-200" />
            <span className="font-semibold text-xs">{saveNotification}</span>
          </div>
        </div>
      )}

      {/* Main Card replicating Form22 / Patient Master */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {/* Form22 Header Banner */}
        <div className="bg-teal-800 dark:bg-slate-900/90 text-white px-5 py-3 flex items-center justify-between border-b border-teal-700/50 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="bg-teal-950/60 dark:bg-slate-950 px-2 py-0.5 rounded text-[11px] font-mono text-teal-200 dark:text-teal-400">Form22</span>
            <h2 className="text-base font-bold tracking-wide">Patient Master Registration</h2>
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
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">PRN NO:</span>
              <span className="font-mono font-bold text-teal-900 dark:text-teal-400 text-base sm:text-lg">{prn}</span>
              <button
                type="button"
                onClick={() => setPrn(generateNextPrn())}
                title="Generate new PRN"
                className="text-slate-400 hover:text-teal-800 dark:hover:text-teal-400 p-1.5 hover:bg-white dark:hover:bg-slate-800 rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            <div className="w-56">
              <BarcodeView value={prn} />
            </div>
          </div>

          {/* BASIC DETAILS Section */}
          <div className="bg-slate-50/60 dark:bg-slate-950/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400">
                Basic Patient Details
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">* Required for OPD Card</span>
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
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">F.Name *</label>
                <input
                  type="text"
                  value={firstName}
                  onChange={e => setFirstName(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">M.Name</label>
                <input
                  type="text"
                  value={middleName}
                  onChange={e => setMiddleName(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">S.Name (Surname) *</label>
                <input
                  type="text"
                  value={surname}
                  onChange={e => setSurname(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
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
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Guardian Name</label>
                <input
                  type="text"
                  value={guardianName}
                  onChange={e => setGuardianName(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Mother's Name</label>
                <input
                  type="text"
                  value={mothersName}
                  onChange={e => setMothersName(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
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
                      onChange={() => setGender('Male')}
                      className="text-teal-600"
                    />
                    <span>Male</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      name="gender"
                      checked={gender === 'Female'}
                      onChange={() => setGender('Female')}
                      className="text-teal-600"
                    />
                    <span>Female</span>
                  </label>
                </div>
              </div>

              {/* Age */}
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Age</label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    value={age}
                    onChange={e => setAge(e.target.value ? Number(e.target.value) : '')}
                    className="w-20 p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                  />
                  <select
                    value={ageUnit}
                    onChange={e => setAgeUnit(e.target.value as AgeUnit)}
                    className="p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                  >
                    <option>Years</option>
                    <option>Months</option>
                    <option>Days</option>
                  </select>
                </div>
              </div>

              {/* Date of Birth */}
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Date of Birth</label>
                <input
                  type="date"
                  value={dob}
                  onChange={handleDobChange}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {/* Phone */}
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Phone / Mobile</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500 font-mono"
                />
              </div>
            </div>

            {/* Email */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Email Id :-</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          {/* CONTACT ADDRESS Section: Single Address & Single City Text Box */}
          <div className="bg-slate-50/60 dark:bg-slate-950/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400 block border-b border-slate-200 dark:border-slate-800 pb-2">
              Contact Address
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={e => setCity(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          {/* REFERRAL Section: Single Referral Box */}
          <div className="bg-slate-50/60 dark:bg-slate-950/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400 block border-b border-slate-200 dark:border-slate-800 pb-2">
              Referral
            </span>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Referred By</label>
              <input
                type="text"
                value={refByDoctor}
                onChange={e => setRefByDoctor(e.target.value)}
                className="w-full sm:w-1/2 p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-teal-500 font-semibold"
              />
            </div>
          </div>

          {/* Main Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer"
            >
              Cancel / Reset
            </button>

            <button
              type="button"
              onClick={() => handleSavePatient(false)}
              className="px-5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              <span>Save Record</span>
            </button>

            <button
              type="button"
              onClick={() => handleSavePatient(true)}
              className="px-5 py-2 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer flex items-center gap-2"
            >
              <span>Proceed to OPD</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Directory of registered patients */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h3 className="font-semibold text-slate-800 dark:text-slate-100 text-sm">Recent Registered Patients ({patients.length})</h3>
          </div>
          <span className="text-xs text-slate-400 dark:text-slate-500">Click any patient to edit or load</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <th className="p-2.5 font-semibold font-mono">PRN</th>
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
                  <td colSpan={7} className="p-8 text-center text-slate-400 dark:text-slate-500 text-xs">
                    No patients registered yet in this clinic vault. Complete the Form22 intake above to register your first patient.
                  </td>
                </tr>
              ) : (
                patients.map(p => (
                <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="p-2.5 font-mono font-bold text-teal-800 dark:text-teal-400">{p.prn}</td>
                  <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">
                    {p.title} {p.firstName} {p.middleName} {p.surname}
                  </td>
                  <td className="p-2.5 text-slate-600 dark:text-slate-400">
                    {p.age} {p.ageUnit} • {p.gender}
                  </td>
                  <td className="p-2.5 font-mono text-slate-600 dark:text-slate-400">{p.phone}</td>
                  <td className="p-2.5 text-slate-600 dark:text-slate-400">{p.city}</td>
                  <td className="p-2.5 text-slate-600 dark:text-slate-400">{p.refByDoctor}</td>
                  <td className="p-2.5 text-right space-x-2">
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
    </div>
  );
};
