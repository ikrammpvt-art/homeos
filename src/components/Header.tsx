import React, { useState, useEffect } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { Search, Clock, Calendar, Shield, User, AlertCircle, Sparkles, Lock, Key, ShieldCheck, LogOut, ChevronDown } from 'lucide-react';

export const Header: React.FC = () => {
  const { stats, searchQuery, setSearchQuery, patients, setSelectedPatientId, setCurrentVisitId, visits, setActiveTab } = useClinic();
  const { user, isDoctor, isReceptionist, setIsLoginModalOpen, logout } = useAuth();
  const [currentTime, setCurrentTime] = useState<string>('');
  const [currentDate, setCurrentDate] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      // Format as DD-MM-YY or standard clinical format
      const d = String(now.getDate()).padStart(2, '0');
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const y = String(now.getFullYear()).slice(-2);
      setCurrentDate(`${d}-${m}-${y}`);
      
      setCurrentTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }));
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const filteredPatients = searchQuery.trim()
    ? patients.filter(
        p =>
          p.prn.toLowerCase().includes(searchQuery.toLowerCase()) ||
          `${p.firstName} ${p.middleName} ${p.surname}`.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.phone.includes(searchQuery)
      )
    : [];

  const handleSelectPatient = (patientId: string) => {
    setSelectedPatientId(patientId);
    const patientVisits = visits.filter(v => v.patientId === patientId);
    if (patientVisits.length > 0) {
      setCurrentVisitId(patientVisits[0].id);
    }
    setIsSearchOpen(false);
    setSearchQuery('');
    setActiveTab('casepaper');
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-xs">
      {/* Top Utility Ribbon */}
      <div className="bg-slate-900 text-slate-200 px-4 py-1.5 text-xs flex flex-wrap justify-between items-center gap-2">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 font-medium text-teal-400">
            <Shield className="w-3.5 h-3.5" />
            <span>PEACE CLINICAL HOMEOPATHY & RESEARCH CENTER</span>
          </div>
          <span className="text-slate-500">|</span>
          <span className="text-slate-300">Software: ATS-EMR v4.5 Enterprise</span>
        </div>

        <div className="flex items-center gap-5">
          <div className="flex items-center gap-1.5 font-mono">
            <Calendar className="w-3.5 h-3.5 text-teal-400" />
            <span>DATE: {currentDate || '10-09-26'}</span>
          </div>
          <div className="flex items-center gap-1.5 font-mono">
            <Clock className="w-3.5 h-3.5 text-teal-400" />
            <span className="bg-slate-800 px-2 py-0.5 rounded text-teal-300 font-semibold">{currentTime || '07:55 PM'}</span>
          </div>
          <div className="flex items-center gap-2 border-l border-slate-700 pl-3">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
            <span className="text-emerald-400 font-medium">OPD Live</span>
          </div>
        </div>
      </div>

      {/* Main Bar with Live Patient Counters (matches the bottom/top counters in screenshots) */}
      <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        {/* Quick Search */}
        <div className="relative flex-1 max-w-md">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search Patients by PRN (e.g. PEACE2609/00019), Name, Phone..."
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
              className="w-full pl-9 pr-4 py-2 bg-slate-100/80 hover:bg-slate-100 focus:bg-white text-sm rounded-lg border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-200 outline-hidden transition-all"
            />
          </div>

          {/* Search Results Dropdown */}
          {isSearchOpen && filteredPatients.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden max-h-80 overflow-y-auto">
              <div className="p-2 bg-slate-50 text-xs font-semibold text-slate-500 border-b border-slate-100">
                Matching Patients ({filteredPatients.length})
              </div>
              {filteredPatients.map(p => (
                <button
                  key={p.id}
                  onClick={() => handleSelectPatient(p.id)}
                  className="w-full px-3 py-2.5 text-left hover:bg-teal-50 flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0 transition-colors"
                >
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      {p.title} {p.firstName} {p.middleName} {p.surname}
                    </div>
                    <div className="text-xs text-slate-500">
                      PRN: <span className="font-mono text-teal-700 font-semibold">{p.prn}</span> • {p.age} {p.ageUnit} • {p.gender}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                      {p.phone}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live OPD Metrics Badges - Exactly reflecting legacy system indicators */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-slate-100 border border-slate-200 rounded-lg p-1 text-xs">
            <span className="px-2.5 py-1 text-slate-600 font-medium">Total Patients:</span>
            <span className="px-2.5 py-1 bg-white rounded font-bold text-slate-800 shadow-xs">
              {stats.totalPatients}
            </span>
          </div>

          <div className="flex items-center bg-emerald-50 border border-emerald-200 rounded-lg p-1 text-xs">
            <span className="px-2.5 py-1 text-emerald-800 font-medium">Visited:</span>
            <span className="px-2.5 py-1 bg-emerald-600 text-white rounded font-bold shadow-xs">
              {stats.visitedPatients}
            </span>
          </div>

          <div className="flex items-center bg-amber-50 border border-amber-200 rounded-lg p-1 text-xs">
            <span className="px-2.5 py-1 text-amber-800 font-medium">Pending:</span>
            <span className="px-2.5 py-1 bg-rose-500 text-white rounded font-bold shadow-xs">
              {stats.pendingPatients}
            </span>
          </div>

          <div className="flex items-center bg-sky-50 border border-sky-200 rounded-lg p-1 text-xs">
            <span className="px-2.5 py-1 text-sky-800 font-medium">New:</span>
            <span className="px-2.5 py-1 bg-white text-sky-800 rounded font-bold shadow-xs">
              {stats.newPatients}
            </span>
          </div>

          <div className="flex items-center bg-purple-50 border border-purple-200 rounded-lg p-1 text-xs">
            <span className="px-2.5 py-1 text-purple-800 font-medium">F/Up:</span>
            <span className="px-2.5 py-1 bg-purple-700 text-white rounded font-bold shadow-xs">
              {stats.followUpPatients}
            </span>
          </div>
        </div>

        {/* User Identity & Role Switcher */}
        {/* User Identity & Role Switcher */}
        <div className="flex items-center gap-2.5 border-l border-slate-200 pl-4">
          {user ? (
            <>
              <button
                type="button"
                onClick={() => setIsLoginModalOpen(true)}
                className="flex items-center gap-2.5 p-1 rounded-xl hover:bg-slate-100 transition-colors text-left cursor-pointer group"
                title="Click to switch role or login"
              >
                {user.avatar ? (
                  <img
                    src={user.avatar}
                    alt={user.name}
                    className={`w-9 h-9 rounded-full object-cover border-2 shadow-xs ${
                      isDoctor ? 'border-teal-500' : 'border-amber-500'
                    }`}
                  />
                ) : (
                  <div className={`w-9 h-9 rounded-full text-white flex items-center justify-center font-bold text-sm shadow-xs ${
                    isDoctor ? 'bg-teal-700' : 'bg-amber-600'
                  }`}>
                    {isDoctor ? 'DR' : 'RC'}
                  </div>
                )}
                <div className="text-left hidden lg:block">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-800">{user.name}</span>
                    <span className={`text-[9px] font-black px-1.5 py-0.2 rounded-full uppercase ${
                      isDoctor
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : 'bg-amber-100 text-amber-800 border border-amber-300'
                    }`}>
                      {isDoctor ? 'Doctor' : 'Reception'}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium truncate max-w-[130px]">
                    {user.email || (isDoctor ? 'B.H.M.S., M.D. (Hom)' : 'OPD & Form22 Access')}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 transition-colors" />
              </button>

              {isReceptionist && (
                <button
                  type="button"
                  onClick={() => setIsLoginModalOpen(true)}
                  className="px-2.5 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                  title="Doctor Sign-In"
                >
                  <Key className="w-3.5 h-3.5 text-teal-300" />
                  <span className="hidden sm:inline">Doctor Login</span>
                </button>
              )}

              <button
                type="button"
                onClick={logout}
                className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                title="Sign Out to Fresh Login Screen"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setIsLoginModalOpen(true)}
              className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
