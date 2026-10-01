import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  Download, 
  Search, 
  CheckCircle2, 
  Clock, 
  UserCheck, 
  ChevronRight,
  Users,
  TrendingUp,
  Activity,
  FileSpreadsheet,
  ExternalLink,
  Plus
} from 'lucide-react';

export const DailyOpdSheet: React.FC = () => {
  const { 
    visits, 
    patients, 
    setCurrentVisitId, 
    setSelectedPatientId, 
    setActiveTab,
    doctorSheetUrl,
    setIsSheetModalOpen,
  } = useClinic();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Completed' | 'Waiting' | 'In Consultation'>('All');
  const [selectedDate, setSelectedDate] = useState<string>('All');

  // Map patient data onto visits
  const rows = visits.map((visit, index) => {
    const patient = patients.find(p => p.id === visit.patientId);
    const primaryRx = visit.prescriptions?.[0];
    const feeText = visit.caseHistory?.feesSpecialInstructionSos || '';
    const feeMatch = feeText.match(/\d+/);
    const feeAmount = visit.feesCharged ? visit.feesCharged : (feeMatch ? parseInt(feeMatch[0], 10) : 600);

    return {
      index: index + 1,
      visitId: visit.id,
      patientId: visit.patientId,
      token: visit.opdNo || `OPD-${index + 1}`,
      prn: visit.prn || patient?.prn || 'N/A',
      name: patient ? `${patient.title} ${patient.firstName} ${patient.surname}`.trim() : 'Walk-in Patient',
      ageGender: patient ? `${patient.age}y / ${patient.gender.charAt(0)}` : 'N/A',
      phone: patient?.phone || 'N/A',
      date: visit.date,
      time: visit.time,
      status: visit.status,
      complaint: visit.caseHistory?.chiefComplaints 
        ? visit.caseHistory.chiefComplaints.split('\n')[0].replace(/•/g, '').trim().slice(0, 60)
        : (visit.symptoms?.[0]?.location ? `${visit.symptoms[0].location}: ${visit.symptoms[0].sensation}` : 'Follow-up Consultation'),
      medicine: primaryRx ? `${primaryRx.medicineName} ${primaryRx.potency}` : (visit.status === 'Completed' ? 'Prescribed' : '—'),
      dosage: primaryRx ? primaryRx.prescription : '—',
      fees: feeAmount,
    };
  });

  // Filter rows
  const filteredRows = rows.filter(row => {
    const matchesSearch = 
      row.name.toLowerCase().includes(search.toLowerCase()) ||
      row.phone.includes(search) ||
      row.prn.toLowerCase().includes(search.toLowerCase()) ||
      row.medicine.toLowerCase().includes(search.toLowerCase());

    const matchesStatus = statusFilter === 'All' || row.status === statusFilter;
    const matchesDate = selectedDate === 'All' || row.date === selectedDate;

    return matchesSearch && matchesStatus && matchesDate;
  });

  const uniqueDates = Array.from(new Set(rows.map(r => r.date).filter(Boolean)));
  const totalCompleted = rows.filter(r => r.status === 'Completed').length;
  const totalWaiting = rows.filter(r => r.status === 'Waiting').length;
  const totalInConsult = rows.filter(r => r.status === 'In Consultation').length;
  const totalRevenue = filteredRows
    .filter(r => r.status === 'Completed')
    .reduce((sum, r) => sum + r.fees, 0);

  const totalCount = rows.length || 1;
  const completionRate = Math.round((totalCompleted / totalCount) * 100);
  const waitingRate = Math.round((totalWaiting / totalCount) * 100);
  const avgRevenuePerPt = totalCompleted > 0 ? Math.round(totalRevenue / totalCompleted) : 0;

  const handleExportCSV = () => {
    const headers = ['#', 'Date', 'Time', 'Token', 'PRN', 'Patient Name', 'Age/Gender', 'Mobile', 'Status', 'Chief Complaint', 'Prescribed Remedy', 'Dosage', 'Fees (INR)'];
    const csvRows = [headers.join(',')];

    filteredRows.forEach(r => {
      const escapedComplaint = `"${r.complaint.replace(/"/g, '""')}"`;
      const escapedName = `"${r.name.replace(/"/g, '""')}"`;
      const escapedMed = `"${r.medicine.replace(/"/g, '""')}"`;
      const escapedDose = `"${r.dosage.replace(/"/g, '""')}"`;

      csvRows.push([
        r.index,
        r.date,
        r.time,
        r.token,
        r.prn,
        escapedName,
        r.ageGender,
        r.phone,
        r.status,
        escapedComplaint,
        escapedMed,
        escapedDose,
        r.fees
      ].join(','));
    });

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `OPD_Register_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openVisit = (visitId: string, patientId: string) => {
    setCurrentVisitId(visitId);
    setSelectedPatientId(patientId);
    setActiveTab('casepaper');
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-7xl mx-auto">
      {/* Live Google Sheet Real-time Backup Header Banner */}
      {doctorSheetUrl ? (
        <div className="bg-white dark:bg-slate-900 border border-emerald-200/90 dark:border-emerald-800/80 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs hover:border-emerald-300 dark:hover:border-emerald-700 transition-all">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Doctor's Dedicated Google Sheet Vault
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  Live 32-Col Sync Active
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Every patient intake, symptom, rubric totality, prescription, and fee is backed up to your dedicated Google Sheet in real-time.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto shrink-0">
            <a
              href={doctorSheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer group"
              title="Open your personal Google Sheet"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Open My Google Sheet</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80 group-hover:translate-x-0.5 transition-transform" />
            </a>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs hover:border-teal-300 dark:hover:border-teal-700 transition-all">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-teal-800 text-white flex items-center justify-center shrink-0 shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Private Google Sheet Cloud Vault
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                  Isolated Google Account
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Connect your own separate Google Sheet to enable automated real-time backups of all your clinic intakes and prescriptions directly in your Google Drive.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setIsSheetModalOpen(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-800 hover:bg-teal-900 active:scale-[0.98] text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Connect My Google Sheet</span>
            </button>
          </div>
        </div>
      )}

      {/* Apple Health / Finance Style Metric KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Card 1: Total Registered */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200/90 dark:border-slate-800/90 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Registered</span>
            <div className="w-6 h-6 rounded-lg bg-teal-50 dark:bg-teal-950/50 flex items-center justify-center text-teal-700 dark:text-teal-400">
              <Users className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="my-2">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-50">
              {rows.length}
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800/60">
            <span>Active OPD Register</span>
            <span className="font-mono font-medium text-slate-600 dark:text-slate-300">{rows.length} pts</span>
          </div>
        </div>

        {/* Card 2: Consulted */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200/90 dark:border-slate-800/90 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">Consulted</span>
            <div className="w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="my-2 flex items-baseline justify-between">
            <div className="text-2xl font-bold font-mono tracking-tight text-emerald-700 dark:text-emerald-400">
              {totalCompleted}
            </div>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/50">
              {completionRate}%
            </span>
          </div>
          <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800/60">
            <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div 
                className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full transition-all duration-500" 
                style={{ width: `${Math.min(100, completionRate)}%` }} 
              />
            </div>
            <div className="flex justify-between text-[10px] text-slate-400 font-mono">
              <span>Progress</span>
              <span>{totalCompleted} / {rows.length}</span>
            </div>
          </div>
        </div>

        {/* Card 3: In Queue */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200/90 dark:border-slate-800/90 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">In Queue</span>
            <div className="w-6 h-6 rounded-lg bg-amber-50 dark:bg-amber-950/50 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Clock className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="my-2 flex items-baseline justify-between">
            <div className="text-2xl font-bold font-mono tracking-tight text-amber-600 dark:text-amber-400">
              {totalWaiting}
            </div>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              {totalInConsult > 0 ? `${totalInConsult} with Dr` : 'Waiting'}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800/60">
            <span>Queue Ratio</span>
            <span className="font-mono font-medium text-amber-700 dark:text-amber-400">{waitingRate}% of register</span>
          </div>
        </div>

        {/* Card 4: Day's Revenue */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200/90 dark:border-slate-800/90 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-[11px] font-bold uppercase tracking-wider">Day's Revenue</span>
            <div className="w-6 h-6 rounded-lg bg-teal-50 dark:bg-teal-950/50 flex items-center justify-center text-teal-700 dark:text-teal-400">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="my-2">
            <div className="flex items-baseline gap-1">
              <span className="text-sm font-bold font-mono text-slate-400 dark:text-slate-500">₹</span>
              <span className="text-2xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-50">
                {totalRevenue.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800/60">
            <span>Avg / Consult</span>
            <span className="font-mono font-semibold text-teal-800 dark:text-teal-300">
              ₹{avgRevenuePerPt.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 transition-colors">
        {/* Status Filters */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {(['All', 'Completed', 'Waiting', 'In Consultation'] as const).map(status => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                statusFilter === status
                  ? 'bg-slate-900 dark:bg-teal-700 text-white'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {status === 'All' ? `All (${rows.length})` : 
               status === 'Completed' ? `Consulted (${totalCompleted})` :
               status === 'Waiting' ? `Waiting (${totalWaiting})` : `In Consultation (${totalInConsult})`}
            </button>
          ))}
        </div>

        {/* Date, Search & Export */}
        <div className="flex items-center gap-2 w-full sm:w-auto sm:max-w-md justify-between sm:justify-end">
          {uniqueDates.length > 0 && (
            <select
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-xs font-medium text-slate-800 dark:text-slate-200 outline-hidden cursor-pointer shrink-0"
            >
              <option value="All">All Dates</option>
              {uniqueDates.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}

          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by name, PRN, or remedy..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-xs outline-hidden focus:border-teal-700 dark:focus:border-teal-500 focus:bg-white dark:focus:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
            />
          </div>

          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 border border-transparent dark:border-slate-700 text-white rounded-md text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors shrink-0"
            title="Export patient records as CSV"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </button>
        </div>
      </div>

      {/* Register Table */}
      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors">
        <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
          <table className="w-full text-left border-collapse text-xs min-w-[950px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800 uppercase text-[10px] tracking-wider">
                <th className="py-2.5 px-3 w-10 text-center">#</th>
                <th className="py-2.5 px-3 w-28">Status</th>
                <th className="py-2.5 px-3 w-24">Token</th>
                <th className="py-2.5 px-3 w-32">PRN</th>
                <th className="py-2.5 px-4 min-w-[160px]">Patient Name</th>
                <th className="py-2.5 px-3 w-20">Age/Gen</th>
                <th className="py-2.5 px-3 w-28">Contact</th>
                <th className="py-2.5 px-4 min-w-[200px]">Chief Complaint</th>
                <th className="py-2.5 px-4 min-w-[160px]">Remedy</th>
                <th className="py-2.5 px-3 w-20 text-right">Fee</th>
                <th className="py-2.5 px-3 w-20 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400 dark:text-slate-500">
                    {rows.length === 0 ? (
                      <div className="space-y-1.5 py-4">
                        <p className="font-medium text-slate-600 dark:text-slate-300 text-xs">No consultations recorded yet in your clinic register.</p>
                        <p className="text-[11px] text-slate-400 dark:text-slate-500">Use "New Patient Registration" in the sidebar to add your first patient.</p>
                      </div>
                    ) : (
                      'No patients match your search criteria.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => (
                  <tr 
                    key={r.visitId}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors group cursor-pointer"
                    onClick={() => openVisit(r.visitId, r.patientId)}
                  >
                    <td className="py-2.5 px-3 text-center text-slate-400 dark:text-slate-500 font-mono text-[11px]">{r.index}</td>
                    
                    <td className="py-2.5 px-3">
                      {r.status === 'Completed' && (
                        <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                          <CheckCircle2 className="w-2.5 h-2.5" /> Consulted
                        </span>
                      )}
                      {r.status === 'Waiting' && (
                        <span className="inline-flex items-center gap-1 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                          <Clock className="w-2.5 h-2.5" /> Waiting
                        </span>
                      )}
                      {r.status === 'In Consultation' && (
                        <span className="inline-flex items-center gap-1 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-400 border border-teal-200 dark:border-teal-800/60 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                          <UserCheck className="w-2.5 h-2.5" /> In Consult
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">
                      {r.token}
                    </td>

                    <td className="py-2.5 px-3 font-mono font-semibold text-teal-800 dark:text-teal-400">
                      {r.prn}
                    </td>

                    <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 group-hover:text-teal-800 dark:group-hover:text-teal-400">
                      {r.name}
                    </td>

                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono text-[11px]">{r.ageGender}</td>

                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono text-[11px]">{r.phone}</td>

                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 truncate max-w-xs" title={r.complaint}>
                      {r.complaint}
                    </td>

                    <td className="py-2.5 px-4">
                      {r.medicine !== '—' ? (
                        <span className="text-teal-900 dark:text-teal-300 font-semibold font-mono text-[11px]">
                          {r.medicine}
                        </span>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-800 dark:text-slate-200">
                      ₹{r.fees}
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-teal-800 dark:text-teal-400 group-hover:translate-x-0.5 transition-transform">
                        <span>Open</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer */}
        <div className="bg-slate-50 dark:bg-slate-800/80 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-medium">
          <div>
            Showing <strong className="text-slate-900 dark:text-slate-100">{filteredRows.length}</strong> of {rows.length} consultations
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <span>Completed: <strong className="text-emerald-700 dark:text-emerald-400">{totalCompleted}</strong></span>
            <span>Waiting: <strong className="text-amber-700 dark:text-amber-400">{totalWaiting}</strong></span>
            <span>Total Fees: <strong className="text-slate-900 dark:text-slate-100 font-mono">₹{totalRevenue.toLocaleString('en-IN')}</strong></span>
          </div>
        </div>
      </div>
    </div>
  );
};
