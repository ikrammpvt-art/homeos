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
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
      <div className="px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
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
              className="w-full pl-9 pr-4 py-1.5 bg-slate-50 hover:bg-white focus:bg-white text-xs rounded-lg border border-slate-200 focus:border-teal-700 focus:ring-1 focus:ring-teal-700/20 outline-hidden transition-all text-slate-800 placeholder-slate-400 font-medium"
            />
          </div>

          {/* Search Results Dropdown */}
          {isSearchOpen && filteredPatients.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden max-h-80 overflow-y-auto">
              <div className="px-3 py-2 bg-slate-50 text-[11px] font-semibold text-slate-500 border-b border-slate-100">
                Matching Patients ({filteredPatients.length})
              </div>
              {filteredPatients.map(p => (
                <button
                  key={p.id}
                  onClick={() => handleSelectPatient(p.id)}
                  className="w-full px-3 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-xs text-slate-900">
                      {p.title} {p.firstName} {p.middleName} {p.surname}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      PRN: <span className="font-mono text-teal-800 font-semibold">{p.prn}</span> • {p.age} {p.ageUnit} • {p.gender}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                      {p.phone}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* User Identity & Actions */}
        <div className="flex items-center gap-3 border-l border-slate-200 pl-4">
          {user ? (
            <>
              <div className="flex items-center gap-2.5 text-left">
                {user.avatar ? (
                  <img
                    src={user.avatar}
                    alt={user.name}
                    className="w-8 h-8 rounded-full object-cover border border-slate-200"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center font-bold text-xs">
                    {user.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="text-left hidden sm:block">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900">{user.name}</span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200">
                      {isDoctor ? 'Doctor' : 'Reception'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 font-normal truncate max-w-[160px]">
                    {user.email || (isDoctor ? 'Attending Physician' : 'Front Desk')}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-slate-600 hover:text-rose-700 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Sign Out</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-medium transition-colors cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
