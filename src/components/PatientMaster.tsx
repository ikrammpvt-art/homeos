import React, { useState, useRef, useEffect } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { Patient, Gender, AgeUnit } from '../types';
import { BarcodeView } from './BarcodeView';
import { 
  Camera, 
  Upload, 
  Trash2, 
  Play, 
  Check, 
  UserPlus, 
  ArrowRight, 
  Search, 
  Phone, 
  MapPin, 
  Calendar,
  Sparkles,
  RefreshCw
} from 'lucide-react';

export const PatientMaster: React.FC = () => {
  const { 
    patients, 
    addPatient, 
    updatePatient, 
    generateNextPrn, 
    createOpdVisit, 
    setActiveTab, 
    setSelectedPatientId,
    selectedPatient
  } = useClinic();
  const { isDoctor, isReceptionist } = useAuth();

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

  // Address
  const [houseNo, setHouseNo] = useState('');
  const [streetBuilding, setStreetBuilding] = useState('');
  const [villageArea, setVillageArea] = useState('');
  const [city, setCity] = useState('Pune');
  const [state, setState] = useState('Maharashtra');
  const [country, setCountry] = useState('India');

  // Doctor Details
  const [refByDoctor, setRefByDoctor] = useState('SELF');
  const [refToDoctor, setRefToDoctor] = useState('SELF');

  // Photo / Webcam
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [isCameraActive, setIsCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [saveNotification, setSaveNotification] = useState<string | null>(null);

  // Clean up webcam on unmount to prevent camera hardware leaks
  useEffect(() => {
    return () => {
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach(track => track.stop());
      }
    };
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

  // Webcam Controls
  const startCamera = async () => {
    try {
      setIsCameraActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 400, height: 400 } });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      alert('Could not access webcam. Please check permissions or use image upload.');
      setIsCameraActive(false);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 320;
    canvas.height = videoRef.current.videoHeight || 320;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg');
      setPhotoUrl(dataUrl);
      stopCamera();
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setPhotoUrl(reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleClearPhoto = () => {
    stopCamera();
    setPhotoUrl('');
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
    setHouseNo('');
    setStreetBuilding('');
    setVillageArea('');
    setCity('Pune');
    setState('Maharashtra');
    setCountry('India');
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
      houseNo,
      streetBuilding,
      villageArea,
      city,
      state,
      country,
      refByDoctor,
      refToDoctor,
      photoUrl: photoUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400&auto=format&fit=crop&q=80',
      registeredDate: dateStr,
      registeredTime: timeStr,
    });

    setSaveNotification(`Patient ${title} ${firstName} ${surname} (PRN: ${newPatient.prn}) registered successfully!`);
    setTimeout(() => setSaveNotification(null), 3500);

    if (andGoToOpd) {
      // Create new OPD token and jump to consultation
      createOpdVisit(newPatient.id, true);
      setActiveTab('opd');
    } else {
      resetForm();
    }
  };

  const loadPatientForEditing = (p: Patient) => {
    setPrn(p.prn);
    setTitle(p.title);
    setFirstName(p.firstName);
    setMiddleName(p.middleName);
    setSurname(p.surname);
    setGuardianPrefix(p.guardianPrefix);
    setGuardianName(p.guardianName);
    setMothersName(p.mothersName);
    setGender(p.gender);
    setAge(p.age);
    setAgeUnit(p.ageUnit);
    setDob(p.dob);
    setEmail(p.email);
    setPhone(p.phone);
    setHouseNo(p.houseNo);
    setStreetBuilding(p.streetBuilding);
    setVillageArea(p.villageArea);
    setCity(p.city);
    setState(p.state);
    setCountry(p.country);
    setRefByDoctor(p.refByDoctor);
    setRefToDoctor(p.refToDoctor);
    setPhotoUrl(p.photoUrl || '');
    setSelectedPatientId(p.id);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Toast Notification */}
      {saveNotification && (
        <div className="bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-lg flex items-center justify-between animate-bounce">
          <div className="flex items-center gap-2">
            <Check className="w-5 h-5" />
            <span className="font-semibold text-sm">{saveNotification}</span>
          </div>
        </div>
      )}

      {/* Main Card replicating Form22 / Patient Master */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
        {/* Form22 Header Banner */}
        <div className="bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-800 text-white px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="bg-white/10 px-2.5 py-0.5 rounded text-xs font-mono text-teal-200">Form22</span>
            <h2 className="text-lg font-bold tracking-wide">PATIENT MASTER REGISTRATION</h2>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="bg-white/10 px-3 py-1 rounded-md flex items-center gap-2">
              <span className="text-teal-200 font-semibold">DATE:</span>
              <span className="font-mono font-bold">10-09-26</span>
            </div>
            <div className="bg-white/10 px-3 py-1 rounded-md flex items-center gap-2">
              <span className="text-teal-200 font-semibold">TIME:</span>
              <span className="font-mono font-bold">07:55 PM</span>
            </div>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Photo, Camera, Barcode, ATS Logo */}
          <div className="lg:col-span-4 flex flex-col items-center bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
            {/* PRN Display */}
            <div className="w-full bg-teal-50 border-2 border-teal-300 rounded-xl p-3 flex items-center justify-between shadow-xs">
              <span className="text-xs font-bold text-teal-800">PRN NO:</span>
              <span className="font-mono font-extrabold text-teal-950 text-base">{prn}</span>
              <button
                type="button"
                onClick={() => setPrn(generateNextPrn())}
                title="Generate new PRN"
                className="text-teal-600 hover:text-teal-800 p-1 hover:bg-teal-100 rounded"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {/* Photo Preview / Webcam Box */}
            <div className="w-64 h-64 bg-slate-200 rounded-xl border-2 border-dashed border-slate-300 overflow-hidden relative flex items-center justify-center shadow-inner">
              {isCameraActive ? (
                <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
              ) : photoUrl ? (
                <img src={photoUrl} alt="Patient" className="w-full h-full object-cover" />
              ) : (
                <div className="text-center p-4">
                  <Camera className="w-12 h-12 text-slate-400 mx-auto mb-2" />
                  <p className="text-xs text-slate-500 font-medium">No photo available</p>
                  <p className="text-[11px] text-slate-400">Capture or browse to upload</p>
                </div>
              )}
            </div>

            {/* Camera / Upload Action Buttons (matches Start, Capture, Browse, Clear from 1st screenshot) */}
            <div className="grid grid-cols-4 gap-2 w-full">
              {!isCameraActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-2 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 shadow-xs transition-all cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Start</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={capturePhoto}
                  className="px-2 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 shadow-xs transition-all animate-pulse cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Capture</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2 py-2 bg-slate-700 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 shadow-xs transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Browse</span>
              </button>

              <button
                type="button"
                onClick={handleClearPhoto}
                className="px-2 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 shadow-xs transition-all cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>

              <button
                type="button"
                onClick={resetForm}
                className="px-2 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 shadow-xs transition-all cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept="image/*"
              className="hidden"
            />

            {/* Barcode representation */}
            <div className="w-full pt-2">
              <BarcodeView value={prn} />
            </div>

            {/* ATS Brand Emblem */}
            <div className="pt-2 flex items-center gap-2 text-slate-400">
              <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center font-black text-xs">
                ats
              </div>
              <span className="text-[10px] font-semibold tracking-wider">ATS HEALTHCARE MATRIX</span>
            </div>
          </div>

          {/* Right Column: Demographics, Contact, and Doctor details */}
          <div className="lg:col-span-8 space-y-6">
            {/* BASIC DETAILS Section */}
            <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-teal-800">
                  Basic Patient Details
                </span>
                <span className="text-[11px] text-slate-400">* Required for OPD Card</span>
              </div>

              {/* Name Row: Prefix, First, Middle, Surname */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Title</label>
                  <select
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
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
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">F.Name *</label>
                  <input
                    type="text"
                    placeholder="First Name"
                    value={firstName}
                    onChange={e => setFirstName(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">M.Name</label>
                  <input
                    type="text"
                    placeholder="Middle Name"
                    value={middleName}
                    onChange={e => setMiddleName(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">S.Name (Surname) *</label>
                  <input
                    type="text"
                    placeholder="Surname"
                    value={surname}
                    onChange={e => setSurname(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {/* Guardian & Mother's Name */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Guardian Relation</label>
                  <select
                    value={guardianPrefix}
                    onChange={e => setGuardianPrefix(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                  >
                    <option>Father</option>
                    <option>Husband</option>
                    <option>Mother</option>
                    <option>Guardian</option>
                    <option>Self</option>
                  </select>
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Guardian Name</label>
                  <input
                    type="text"
                    placeholder="Guardian full name"
                    value={guardianName}
                    onChange={e => setGuardianName(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mother's Name</label>
                  <input
                    type="text"
                    placeholder="Mother's name"
                    value={mothersName}
                    onChange={e => setMothersName(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {/* Sex, Age, DOB, Email */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                {/* Sex Radios */}
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Sex</label>
                  <div className="flex items-center gap-3 p-2 bg-white rounded-lg border border-slate-300 text-xs">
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
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Age</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      value={age}
                      onChange={e => setAge(e.target.value ? Number(e.target.value) : '')}
                      placeholder="Age"
                      className="w-20 p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                    />
                    <select
                      value={ageUnit}
                      onChange={e => setAgeUnit(e.target.value as AgeUnit)}
                      className="p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                    >
                      <option>Years</option>
                      <option>Months</option>
                      <option>Days</option>
                    </select>
                  </div>
                </div>

                {/* Date of Birth */}
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={dob}
                    onChange={handleDobChange}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                {/* Phone */}
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Phone / Mobile</label>
                  <input
                    type="tel"
                    placeholder="+91 98234 56789"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500 font-mono"
                  />
                </div>
              </div>

              {/* Email */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Email Id :-</label>
                <input
                  type="email"
                  placeholder="patient@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>

            {/* CONTACT ADDRESS Section */}
            <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-200 space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-800 block border-b border-slate-200 pb-2">
                Contact Address
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">House No</label>
                  <input
                    type="text"
                    placeholder="Flat / House No"
                    value={houseNo}
                    onChange={e => setHouseNo(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-8">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Street / Building</label>
                  <input
                    type="text"
                    placeholder="Building name, Street, Landmark"
                    value={streetBuilding}
                    onChange={e => setStreetBuilding(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Village / Area</label>
                  <input
                    type="text"
                    placeholder="Area / Locality"
                    value={villageArea}
                    onChange={e => setVillageArea(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">City</label>
                  <select
                    value={city}
                    onChange={e => setCity(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300"
                  >
                    <option>Pune</option>
                    <option>Mumbai</option>
                    <option>Nagpur</option>
                    <option>Nashik</option>
                    <option>Kolhapur</option>
                    <option>Bangalore</option>
                    <option>Delhi</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">State</label>
                  <select
                    value={state}
                    onChange={e => setState(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300"
                  >
                    <option>Maharashtra</option>
                    <option>Karnataka</option>
                    <option>Gujarat</option>
                    <option>Delhi NCR</option>
                    <option>Goa</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Country</label>
                  <select
                    value={country}
                    onChange={e => setCountry(e.target.value)}
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300"
                  >
                    <option>India</option>
                    <option>UAE</option>
                    <option>USA</option>
                    <option>UK</option>
                  </select>
                </div>
              </div>
            </div>

            {/* DOCTOR DETAILS Section */}
            <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-200 space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-800 block border-b border-slate-200 pb-2">
                Doctor Details & Referral
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Ref. By . Dr.</label>
                  <input
                    type="text"
                    value={refByDoctor}
                    onChange={e => setRefByDoctor(e.target.value)}
                    placeholder="Doctor who referred (or SELF)"
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Ref. To Dr.</label>
                  <input
                    type="text"
                    value={refToDoctor}
                    onChange={e => setRefToDoctor(e.target.value)}
                    placeholder="Consultant Doctor (e.g. Dr. A. K. Kulkarni)"
                    className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500 font-semibold"
                  />
                </div>
              </div>
            </div>

            {/* Main Action Buttons (Replicating OPD and CANCEL) */}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={resetForm}
                className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold transition-all cursor-pointer"
              >
                CANCEL
              </button>

              <button
                type="button"
                onClick={() => handleSavePatient(false)}
                className="px-6 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-md transition-all cursor-pointer flex items-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>SAVE MASTER RECORD</span>
              </button>

              <button
                type="button"
                onClick={() => handleSavePatient(true)}
                className="px-7 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 active:scale-95 text-white text-xs font-extrabold shadow-lg shadow-teal-600/30 transition-all cursor-pointer flex items-center gap-2"
              >
                <span>PROCEED TO OPD</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Directory of registered patients for instant lookup */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-teal-600" />
            <h3 className="font-bold text-slate-800 text-sm">Recent Registered Patients ({patients.length})</h3>
          </div>
          <span className="text-xs text-slate-400">Click any patient to edit or load</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                <th className="p-2.5 font-bold">PRN</th>
                <th className="p-2.5 font-bold">Full Name</th>
                <th className="p-2.5 font-bold">Age / Gender</th>
                <th className="p-2.5 font-bold">Phone</th>
                <th className="p-2.5 font-bold">City</th>
                <th className="p-2.5 font-bold">Ref By</th>
                <th className="p-2.5 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {patients.map(p => (
                <tr key={p.id} className="hover:bg-teal-50/50 transition-colors">
                  <td className="p-2.5 font-mono font-bold text-teal-700">{p.prn}</td>
                  <td className="p-2.5 font-semibold text-slate-900">
                    {p.title} {p.firstName} {p.middleName} {p.surname}
                  </td>
                  <td className="p-2.5 text-slate-600">
                    {p.age} {p.ageUnit} • {p.gender}
                  </td>
                  <td className="p-2.5 font-mono text-slate-600">{p.phone}</td>
                  <td className="p-2.5 text-slate-600">{p.city}</td>
                  <td className="p-2.5 text-slate-600">{p.refByDoctor}</td>
                  <td className="p-2.5 text-right space-x-2">
                    <button
                      onClick={() => loadPatientForEditing(p)}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded font-medium cursor-pointer"
                    >
                      Edit
                    </button>
                    {isDoctor ? (
                      <button
                        onClick={() => {
                          createOpdVisit(p.id);
                          setActiveTab('casepaper');
                        }}
                        className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded font-medium cursor-pointer"
                      >
                        Open Case
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          createOpdVisit(p.id);
                          setActiveTab('opd');
                        }}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded font-medium cursor-pointer"
                        title="Queue patient in OPD for vitals intake"
                      >
                        Queue in OPD
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
