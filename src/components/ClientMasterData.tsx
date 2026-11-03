import React, { useState, useMemo } from 'react';
import { prnMatches } from '../utils/prn';
import { hpIdMatches } from '../utils/patientId';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { Patient, OpdVisit, PrescriptionItem } from '../types';
import { 
  Database, 
  Search, 
  Download, 
  FileText, 
  Stethoscope, 
  Calendar, 
  Phone, 
  MapPin, 
  User, 
  Pill, 
  History, 
  Activity, 
  ChevronRight, 
  X, 
  Printer, 
  Filter,
  CheckCircle2,
  Clock,
  ArrowUpDown,
  FileSpreadsheet,
  ExternalLink
} from 'lucide-react';
import { ExportDataModal } from './ExportDataModal';
import { PatientAvatar } from './PatientAvatar';
import { formatAge } from '../utils/age';
import { formatFullName } from '../utils/names';

export const ClientMasterData: React.FC = () => {
  const { patients, visits, setSelectedPatientId, setCurrentVisitId, setActiveTab, doctorSheetUrl } = useClinic();
  const { user } = useAuth();
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'with_visits' | 'with_rx' | 'male' | 'female'>('all');
  const [selectedClient, setSelectedClient] = useState<Patient | null>(null);
  const [isDossierOpen, setIsDossierOpen] = useState(false);
  const [sortField, setSortField] = useState<'prn' | 'name' | 'visits' | 'date'>('date');
  const [sortAsc, setSortAsc] = useState(false);

  // Group visits and prescriptions by patientId
  const patientAggregates = useMemo(() => {
    const map = new Map<string, {
      visits: OpdVisit[];
      totalVisits: number;
      latestVisit?: OpdVisit;
      allPrescriptions: PrescriptionItem[];
      totalFees: number;
      allComplaints: string[];
    }>();

    patients.forEach(p => {
      const pVisits = visits
        .filter(v => v.patientId === p.id)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      const allRx: PrescriptionItem[] = [];
      let fees = 0;
      const complaints: string[] = [];

      pVisits.forEach(v => {
        if (v.prescriptions && v.prescriptions.length > 0) {
          allRx.push(...v.prescriptions);
        }
        if (v.feesCharged) {
          fees += Number(v.feesCharged);
        }
        if (v.caseHistory?.chiefComplaints) {
          complaints.push(v.caseHistory.chiefComplaints);
        }
      });

      map.set(p.id, {
        visits: pVisits,
        totalVisits: pVisits.length,
        latestVisit: pVisits[0],
        allPrescriptions: allRx,
        totalFees: fees,
        allComplaints: complaints,
      });
    });

    return map;
  }, [patients, visits]);

  // KPIs
  const totalClients = patients.length;
  const totalVisitsCount = visits.length;
  const totalPrescriptionsCount = useMemo(() => {
    return visits.reduce((acc, v) => acc + (v.prescriptions?.length || 0), 0);
  }, [visits]);
  const totalClinicRevenue = useMemo(() => {
    return visits.reduce((acc, v) => acc + (Number(v.feesCharged) || 0), 0);
  }, [visits]);

  // Filter & Search
  const filteredClients = useMemo(() => {
    return patients.filter(patient => {
      const agg = patientAggregates.get(patient.id);
      const fullName = formatFullName(patient).toLowerCase();
      const prn = (patient.prn || '').toLowerCase();
      const phone = (patient.phone || '').toLowerCase();
      const city = (patient.city || '').toLowerCase();
      const complaints = (agg?.allComplaints.join(' ') || '').toLowerCase();
      const medicines = (agg?.allPrescriptions.map(p => p.medicineName).join(' ') || '').toLowerCase();

      const query = searchTerm.toLowerCase().trim();
      const matchesSearch = !query || 
        fullName.includes(query) || 
        prnMatches(prn, query) || 
        hpIdMatches(patient.hpId, query) ||
        phone.includes(query) || 
        city.includes(query) ||
        complaints.includes(query) ||
        medicines.includes(query);

      if (!matchesSearch) return false;

      if (filterType === 'with_visits') return (agg?.totalVisits || 0) > 0;
      if (filterType === 'with_rx') return (agg?.allPrescriptions.length || 0) > 0;
      if (filterType === 'male') return patient.gender === 'Male';
      if (filterType === 'female') return patient.gender === 'Female';

      return true;
    }).sort((a, b) => {
      const aggA = patientAggregates.get(a.id);
      const aggB = patientAggregates.get(b.id);

      if (sortField === 'name') {
        const nameA = `${a.firstName} ${a.surname}`;
        const nameB = `${b.firstName} ${b.surname}`;
        return sortAsc ? nameA.localeCompare(nameB) : nameB.localeCompare(nameA);
      }
      if (sortField === 'prn') {
        return sortAsc ? (a.prn || '').localeCompare(b.prn || '') : (b.prn || '').localeCompare(a.prn || '');
      }
      if (sortField === 'visits') {
        const vA = aggA?.totalVisits || 0;
        const vB = aggB?.totalVisits || 0;
        return sortAsc ? vA - vB : vB - vA;
      }
      // default: latest visit date or registration
      const dateA = aggA?.latestVisit?.date || '1970-01-01';
      const dateB = aggB?.latestVisit?.date || '1970-01-01';
      return sortAsc ? dateA.localeCompare(dateB) : dateB.localeCompare(dateA);
    });
  }, [patients, patientAggregates, searchTerm, filterType, sortField, sortAsc]);

  // Open Consultation directly for client
  const handleOpenConsultation = (patient: Patient) => {
    setSelectedPatientId(patient.id);
    const agg = patientAggregates.get(patient.id);
    if (agg?.latestVisit) {
      setCurrentVisitId(agg.latestVisit.id);
    }
    setActiveTab('casepaper');
  };

  // Open Dossier Drawer
  const handleViewDossier = (patient: Patient) => {
    setSelectedClient(patient);
    setIsDossierOpen(true);
  };

  // Export Complete Master Data CSV
  const handleExportCSV = () => {
    const headers = [
      'PRN',
      'Full Name',
      'Gender',
      'Age',
      'Phone',
      'City',
      'Address',
      'Total Visits',
      'Latest Visit Date',
      'Chief Complaints',
      'Prescribed Medicines',
      'Total Fees (INR)'
    ];

    const rows = filteredClients.map(p => {
      const agg = patientAggregates.get(p.id);
      const fullName = `"${formatFullName(p).replace(/"/g, '""')}"`;
      const complaints = `"${(agg?.allComplaints.join(' | ') || '').replace(/"/g, '""')}"`;
      const remedies = `"${(agg?.allPrescriptions.map(r => `${r.medicineName} ${r.potency}`).join(', ') || '').replace(/"/g, '""')}"`;
      const clientAddress = p.address || [p.houseNo, p.streetBuilding, p.villageArea].filter(Boolean).join(', ') || p.city || '';
      const address = `"${clientAddress.replace(/"/g, '""')}"`;

      return [
        p.prn,
        fullName,
        p.gender,
        formatAge(p),
        p.phone || '',
        p.city || '',
        address,
        agg?.totalVisits || 0,
        agg?.latestVisit?.date || '',
        complaints,
        remedies,
        agg?.totalFees || 0
      ].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Clients_Master_Database_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const selectedAgg = selectedClient ? patientAggregates.get(selectedClient.id) : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50 dark:bg-slate-950 p-4 md:p-6 overflow-y-auto space-y-4 transition-colors">
      {/* Top Master Header & KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-teal-800 dark:bg-teal-700 text-white flex items-center justify-center font-bold shadow-xs">
            <Database className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                Master Client Database
              </h1>
              <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                Full Clinical Access
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Centralized repository of all registered patients, lifetime consultations, remedies, vitals, and billing records.
            </p>
          </div>
        </div>

        {/* Master Actions */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 cursor-pointer transition-colors shadow-2xs"
            title="Export Client Master Data or Daily OPD Register with custom date filters"
          >
            <Download className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Export Excel / CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Total Registered Clients
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 font-mono">
            {totalClients}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Total Consultations
          </div>
          <div className="text-2xl font-bold text-teal-800 dark:text-teal-400 mt-1 font-mono">
            {totalVisitsCount}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Prescriptions Dispensed
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 font-mono">
            {totalPrescriptionsCount}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Lifetime Clinical Revenue
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 font-mono">
            ₹{totalClinicRevenue.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          {/* Universal Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by PRN, client name, phone, city, chief complaint, or prescribed remedy..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden font-medium"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                filterType === 'all'
                  ? 'bg-teal-800 dark:bg-teal-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              All Clients ({patients.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType('with_visits')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                filterType === 'with_visits'
                  ? 'bg-teal-800 dark:bg-teal-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Consulted ({patients.filter(p => (patientAggregates.get(p.id)?.totalVisits || 0) > 0).length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType('with_rx')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                filterType === 'with_rx'
                  ? 'bg-teal-800 dark:bg-teal-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              With Remedies ({patients.filter(p => (patientAggregates.get(p.id)?.allPrescriptions.length || 0) > 0).length})
            </button>
          </div>
        </div>
      </div>

      {/* Master Data Grid Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4 cursor-pointer" onClick={() => { setSortField('prn'); setSortAsc(!sortAsc); }}>
                  <div className="flex items-center gap-1.5">
                    <span>PRN</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-4 cursor-pointer" onClick={() => { setSortField('name'); setSortAsc(!sortAsc); }}>
                  <div className="flex items-center gap-1.5">
                    <span>Client Name & Demographics</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-4">Contact & Location</th>
                <th className="py-3 px-4 cursor-pointer" onClick={() => { setSortField('visits'); setSortAsc(!sortAsc); }}>
                  <div className="flex items-center gap-1.5">
                    <span>Visits</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-4">Chief Complaints / Problem</th>
                <th className="py-3 px-4">Prescribed Remedies</th>
                <th className="py-3 px-4">Latest Vitals</th>
                <th className="py-3 px-4">Total Fees</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400 dark:text-slate-400">
                    <Database className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-500 mb-2" />
                    <p className="font-semibold text-sm text-slate-700 dark:text-slate-300">No client records found</p>
                    <p className="text-xs text-slate-400 mt-1">Try adjusting your search query or filter</p>
                  </td>
                </tr>
              ) : (
                filteredClients.map((client) => {
                  const agg = patientAggregates.get(client.id);
                  const latestVisit = agg?.latestVisit;
                  const remedies = agg?.allPrescriptions || [];

                  return (
                    <tr 
                      key={client.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors group cursor-pointer"
                      onClick={() => handleViewDossier(client)}
                    >
                      {/* PRN */}
                      <td className="py-3 px-4 font-mono font-bold text-teal-800 dark:text-teal-400 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800">
                          {client.prn}
                        </span>
                      </td>

                      {/* Name & Demographics */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <PatientAvatar
                            photoUrl={client.photoUrl}
                            name={formatFullName({ title: client.title, firstName: client.firstName, surname: client.surname })}
                            size="sm"
                          />
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-teal-800 dark:group-hover:text-teal-400 transition-colors">
                              {client.title || ''} {client.firstName} {client.middleName || ''} {client.surname}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 font-medium">
                              <span>{formatAge(client) || '—'}</span>
                              <span>•</span>
                              <span>{client.gender}</span>
                              {client.refByDoctor && client.refByDoctor !== 'SELF' && (
                                <>
                                  <span>•</span>
                                  <span className="text-[10px] text-teal-700 dark:text-teal-400">Ref: {client.refByDoctor}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Contact & Location */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-slate-800 dark:text-slate-200 font-mono text-[11px] flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{client.phone || '--'}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          <span>{client.city || '--'}</span>
                        </div>
                      </td>

                      {/* Visits Count & Latest Date */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-800 dark:text-slate-200">
                          {agg?.totalVisits || 0} {agg?.totalVisits === 1 ? 'Visit' : 'Visits'}
                        </div>
                        {latestVisit && (
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                            Last: {latestVisit.date}
                          </div>
                        )}
                      </td>

                      {/* Chief Complaints / Problems */}
                      <td className="py-3 px-4 max-w-xs">
                        <p className="line-clamp-2 text-slate-700 dark:text-slate-300 font-medium leading-relaxed">
                          {agg?.allComplaints[0] || latestVisit?.caseHistory?.chiefComplaints || <span className="text-slate-400 italic">No complaint recorded</span>}
                        </p>
                      </td>

                      {/* Prescribed Remedies */}
                      <td className="py-3 px-4 max-w-xs">
                        {remedies.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {remedies.slice(0, 2).map((r, idx) => (
                              <span 
                                key={idx}
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 truncate"
                              >
                                {r.medicineName} {r.potency}
                              </span>
                            ))}
                            {remedies.length > 2 && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                +{remedies.length - 2} more
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px] italic">None</span>
                        )}
                      </td>

                      {/* Latest Vitals */}
                      <td className="py-3 px-4 whitespace-nowrap text-[11px] font-mono text-slate-600 dark:text-slate-400">
                        {latestVisit?.vitals?.bpSys && latestVisit?.vitals?.bpDia ? (
                          <div>BP: {latestVisit.vitals.bpSys}/{latestVisit.vitals.bpDia}</div>
                        ) : null}
                        {latestVisit?.vitals?.weightKg ? (
                          <div>Wt: {latestVisit.vitals.weightKg}kg</div>
                        ) : null}
                        {!latestVisit?.vitals?.bpSys && !latestVisit?.vitals?.weightKg && (
                          <span className="text-slate-400">--</span>
                        )}
                      </td>

                      {/* Total Fees */}
                      <td className="py-3 px-4 whitespace-nowrap font-mono font-bold text-slate-900 dark:text-slate-100">
                        ₹{agg?.totalFees ? agg.totalFees.toLocaleString('en-IN') : 0}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleViewDossier(client)}
                            className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                            title="View 360° Client Master Dossier"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenConsultation(client)}
                            className="px-2.5 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors flex items-center gap-1 shadow-2xs"
                            title="Open Case Paper Consultation Desk"
                          >
                            <Stethoscope className="w-3.5 h-3.5" />
                            <span>Consult</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer */}
        <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>Showing {filteredClients.length} of {patients.length} client records</span>
          <div className="flex items-center gap-3">
            {doctorSheetUrl && (
              <a
                href={doctorSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-semibold"
                title="Open Your Live Dedicated Google Sheet Tab"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Google Sheet Live Backup</span>
                <ExternalLink className="w-3 h-3 opacity-70" />
              </a>
            )}
            <span className="font-mono">Vault: {user?.clinicCode || user?.email?.split('@')[0] || 'Active'}</span>
          </div>
        </div>
      </div>

      {/* 360° Client Master Dossier Modal / Drawer */}
      {isDossierOpen && selectedClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40 backdrop-blur-xs animate-modal-backdrop">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col text-slate-900 dark:text-slate-100 drawer-slide">
            {/* Dossier Header */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-950/80">
              <div className="flex items-center gap-3">
                <PatientAvatar
                  photoUrl={selectedClient.photoUrl}
                  name={formatFullName({ title: selectedClient.title, firstName: selectedClient.firstName, surname: selectedClient.surname })}
                  size="lg"
                />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                      {selectedClient.title || ''} {selectedClient.firstName} {selectedClient.middleName || ''} {selectedClient.surname}
                    </h3>
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                      {selectedClient.prn}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                    <span>{formatAge(selectedClient) || '—'}</span>
                    <span>•</span>
                    <span>{selectedClient.gender}</span>
                    <span>•</span>
                    <span>{selectedClient.city || 'Pune'}</span>
                    <span>•</span>
                    <span>{selectedClient.phone || '--'}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenConsultation(selectedClient)}
                  className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <Stethoscope className="w-3.5 h-3.5" />
                  <span>Open Desk</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsDossierOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Dossier Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Profile Demographics Summary Card */}
              <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <span className="font-bold text-[11px] uppercase tracking-wider text-slate-400 dark:text-slate-400 block">
                  Client Profile & Registration
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Guardian / Father:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedClient.guardianName || '--'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Date of Birth:</span>
                    <span className="font-semibold font-mono text-slate-800 dark:text-slate-200">{selectedClient.dob || '--'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">Referred By:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedClient.refByDoctor || 'SELF'}</span>
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-500 block text-[10px]">Residential Address:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {selectedClient.address || [selectedClient.houseNo, selectedClient.streetBuilding, selectedClient.villageArea].filter(Boolean).join(', ') || '--'}{selectedClient.city ? `, ${selectedClient.city}` : ''}
                    </span>
                  </div>
                </div>
              </div>

              {/* Consultations History */}
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <h4 className="font-bold text-xs uppercase tracking-wider text-slate-900 dark:text-slate-100">
                      Lifetime Consultations ({selectedAgg?.totalVisits || 0})
                    </h4>
                  </div>
                  <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    Total Fees: ₹{selectedAgg?.totalFees.toLocaleString('en-IN') || 0}
                  </span>
                </div>

                {selectedAgg?.visits && selectedAgg.visits.length > 0 ? (
                  <div className="space-y-3">
                    {selectedAgg.visits.map((v) => (
                      <div 
                        key={v.id} 
                        className="bg-white dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs shadow-2xs"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              Visit #{v.visitNo} {v.isNewPatient ? '(Initial Case)' : '(Follow-up)'}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                              {v.date} • {v.time}
                            </span>
                          </div>
                          <span className="font-mono font-bold text-xs text-teal-800 dark:text-teal-300">
                            {`₹${v.feesCharged || 0}`}
                          </span>
                        </div>

                        {/* Vitals */}
                        {v.vitals && (v.vitals.bpSys || v.vitals.weightKg || v.vitals.pulseBpm) && (
                          <div className="flex items-center gap-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 p-2 rounded-lg">
                            {v.vitals.bpSys && <span>BP: {v.vitals.bpSys}/{v.vitals.bpDia}</span>}
                            {v.vitals.weightKg && <span>Wt: {v.vitals.weightKg}kg</span>}
                            {v.vitals.pulseBpm && <span>Pulse: {v.vitals.pulseBpm}bpm</span>}
                          </div>
                        )}

                        {/* Problem / Chief Complaints */}
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 block mb-0.5">
                            Chief Complaints & Modalities:
                          </span>
                          <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-medium">
                            {v.caseHistory?.chiefComplaints || 'Routine review.'}
                          </p>
                        </div>

                        {/* Prescribed Remedies */}
                        {v.prescriptions && v.prescriptions.length > 0 && (
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400 block mb-1">
                              Prescription / Remedy:
                            </span>
                            <div className="space-y-1">
                              {v.prescriptions.map((rx, idx) => (
                                <div key={idx} className="flex items-center justify-between p-2 rounded bg-teal-50/60 dark:bg-teal-950/40 border border-teal-200/60 dark:border-teal-900/60">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-slate-900 dark:text-slate-100">{rx.medicineName}</span>
                                    <span className="font-mono text-[10px] font-bold bg-white dark:bg-slate-900 px-1 rounded border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300">
                                      {rx.potency}
                                    </span>
                                    <span className="text-[11px] text-slate-600 dark:text-slate-400">({rx.prescription})</span>
                                  </div>
                                  {rx.days && (
                                    <span className="text-[10px] font-mono text-slate-400">{rx.days} days</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic py-4 text-center">No consultation visits logged yet for this client.</p>
                )}
              </div>
            </div>

            {/* Dossier Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex justify-between items-center text-xs">
              <span className="text-slate-500 font-mono">Patient PRN: {selectedClient.prn}</span>
              <button
                type="button"
                onClick={() => setIsDossierOpen(false)}
                className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold rounded-lg cursor-pointer"
              >
                Close Dossier
              </button>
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
