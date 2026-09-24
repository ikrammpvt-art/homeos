import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { Search, LogOut } from 'lucide-react';

export const Header: React.FC = () => {
  const { searchQuery, setSearchQuery, patients, setSelectedPatientId, setCurrentVisitId, visits, setActiveTab } = useClinic();
  const { user, isDoctor, isReceptionist, logout } = useAuth();
  const [isSearchOpen, setIsSearchOpen] = useState(false);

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
    if (isReceptionist) {
      setActiveTab('opd');
    } else {
      setActiveTab('casepaper');
    }
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-xs">
      <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        {/* Quick Search */}
        <div className="relative flex-1 max-w-md">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search patients..."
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

        {/* User Identity & Role Switcher */}
        <div className="flex items-center gap-2.5 border-l border-slate-200 pl-4">
          {user ? (
            <>
              <div className="flex items-center gap-2.5 p-1 text-left">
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
                  <div className="text-[10px] text-slate-500 font-medium truncate max-w-[140px]">
                    {user.email || (isDoctor ? 'B.H.M.S., M.D. (Hom)' : 'OPD Intake')}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={logout}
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
