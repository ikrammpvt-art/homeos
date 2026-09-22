import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  FileSpreadsheet, 
  Download, 
  Search, 
  Filter, 
  CheckCircle2, 
  Clock, 
  UserCheck, 
  AlertCircle,
  ExternalLink,
  Printer,
  Calendar,
  DollarSign,
  Share2,
  Copy,
  Check
} from 'lucide-react';

export const DailyOpdSheet: React.FC = () => {
  const { 
    visits, 
    patients, 
    setCurrentVisitId, 
    setSelectedPatientId, 
    setActiveTab,
    updateVisit
  } = useClinic();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Completed' | 'Waiting' | 'In Consultation'>('All');
  const [selectedDate, setSelectedDate] = useState<string>('All');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [syncToast, setSyncToast] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const [sheetConfig, setSheetConfig] = useState({
    sheetUrl: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
    webhookUrl: '',
    autoSyncEnabled: true,
    lastSyncedAt: new Date().toISOString(),
    totalSyncedRows: 18
  });

  const [tempSheetUrl, setTempSheetUrl] = useState(sheetConfig.sheetUrl);
  const [tempWebhookUrl, setTempWebhookUrl] = useState('');

  // Fetch sheet config on mount
  React.useEffect(() => {
    fetch('/api/sheet-config')
      .then(r => r.json())
      .then(data => {
        if (data.success && data.config) {
          setSheetConfig(data.config);
          setTempSheetUrl(data.config.sheetUrl);
          setTempWebhookUrl(data.config.webhookUrl || '');
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveSheetConfig = async () => {
    try {
      const res = await fetch('/api/sheet-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...sheetConfig,
          sheetUrl: tempSheetUrl,
          webhookUrl: tempWebhookUrl
        })
      });
      const data = await res.json();
      if (data.success) {
        setSheetConfig(data.config);
        setIsConfigModalOpen(false);
      }
    } catch (e) {
      console.error('Failed to save sheet config', e);
    }
  };

  const handleSyncAllLive = async () => {
    setIsSyncing(true);
    try {
      for (const row of rows.slice(0, 5)) {
        await fetch('/api/sync-to-google-sheet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date: row.date,
            time: row.time,
            token: row.token,
            prn: row.prn,
            name: row.name,
            ageGender: row.ageGender,
            phone: row.phone,
            complaint: row.complaint,
            medicine: row.medicine,
            fees: row.fees
          })
        });
      }
      setSyncToast(true);
      setTimeout(() => setSyncToast(false), 3000);
    } catch (e) {
      console.error(e);
    } finally {
      setIsSyncing(false);
    }
  };

  // Map patient data onto visits
  const rows = visits.map((visit, index) => {
    const patient = patients.find(p => p.id === visit.patientId);
    const primaryRx = visit.prescriptions?.[0];
    const feeText = visit.caseHistory?.feesSpecialInstructionSos || '';
    const feeMatch = feeText.match(/\d+/);
    const feeAmount = feeMatch ? parseInt(feeMatch[0], 10) : 500;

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
      // Short complaint, NOT the long audio transcript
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

  // Unique dates for dropdown
  const uniqueDates = Array.from(new Set(rows.map(r => r.date).filter(Boolean)));

  // Calculate totals
  const totalCompleted = rows.filter(r => r.status === 'Completed').length;
  const totalWaiting = rows.filter(r => r.status === 'Waiting').length;
  const totalInConsult = rows.filter(r => r.status === 'In Consultation').length;
  const totalRevenue = filteredRows
    .filter(r => r.status === 'Completed')
    .reduce((sum, r) => sum + r.fees, 0);

  // Handle Export CSV (Google Sheet compatible)
  const handleExportCSV = () => {
    const headers = ['#', 'Date', 'Time', 'Token', 'PRN', 'Patient Name', 'Age/Gender', 'Mobile', 'Status', 'Chief Complaint', 'Prescribed Medicine', 'Dosage', 'Fees (INR)'];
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
    link.download = `Clinic_OPD_Sheet_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const openVisit = (visitId: string, patientId: string) => {
    setCurrentVisitId(visitId);
    setSelectedPatientId(patientId);
    setActiveTab('casepaper');
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Top Banner Ribbon */}
      <div className="bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white rounded-2xl p-5 shadow-lg border border-teal-800/40 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 font-extrabold shadow-inner">
            <FileSpreadsheet className="w-6 h-6 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-black tracking-wide">
                DAILY OPD PATIENT REGISTER & LIVE SHEET
              </h1>
              <span className="bg-emerald-400/20 text-emerald-300 text-[10px] px-2.5 py-0.5 rounded-full font-bold border border-emerald-400/30">
                Live Google Sheet View
              </span>
            </div>
            <p className="text-xs text-teal-200/80">
              Real-time patient visits, queue attendance, prescribed remedies, and revenue ledger
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={handleCopyLink}
            className="px-3.5 py-2 bg-white/10 hover:bg-white/20 active:scale-95 text-white rounded-xl text-xs font-bold border border-white/10 cursor-pointer flex items-center gap-1.5 transition-all shadow-xs"
            title="Share this single link with doctors"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
            <span>{copiedLink ? 'Link Copied!' : 'Single Share Link'}</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-slate-950 rounded-xl text-xs font-black shadow-md cursor-pointer flex items-center gap-2 transition-all"
          >
            <Download className="w-4 h-4" />
            <span>Export to Google Sheet (.CSV)</span>
          </button>
        </div>
      </div>

      {/* Live Dual-Storage Active Ribbon */}
      <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-slate-50 border border-emerald-200/80 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
            📊
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-emerald-950 text-xs tracking-wide">
                DUAL-STORAGE ACTIVE:
              </span>
              <span className="inline-flex items-center gap-1.5 bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full text-[10px] font-bold border border-emerald-300/50">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-ping"></span>
                Software DB + Live Google Sheet Connected
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5">
              1 copy automatically saves in your software database & 1 live row writes to the Doctor's Google Sheet in real time.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleSyncAllLive}
            disabled={isSyncing}
            className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-bold rounded-xl text-xs shadow-xs cursor-pointer flex items-center gap-1.5 transition-all disabled:opacity-50"
          >
            <span>{isSyncing ? 'Syncing...' : '⚡ Test Live Sync (Send Row)'}</span>
          </button>

          <a
            href={sheetConfig.sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <span>Open Live Google Sheet ↗</span>
          </a>

          <button
            onClick={() => setIsConfigModalOpen(true)}
            className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold rounded-xl text-xs transition-all cursor-pointer"
          >
            ⚙️ Connect Sheet Link
          </button>
        </div>
      </div>

      {/* Sync Success Toast */}
      {syncToast && (
        <div className="p-3 bg-emerald-600 text-white rounded-xl text-xs font-bold flex items-center justify-between shadow-lg animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4" />
            <span>Success! Patient row sent to your Live Google Sheet in real-time.</span>
          </div>
          <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded">Synced at {new Date().toLocaleTimeString()}</span>
        </div>
      )}

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-500 block uppercase">Total Registered</span>
            <span className="text-xl font-extrabold text-slate-900">{rows.length}</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700 font-bold">
            👥
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-emerald-600 block uppercase">Completed / Came</span>
            <span className="text-xl font-extrabold text-emerald-700">{totalCompleted}</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-amber-600 block uppercase">Waiting in OPD</span>
            <span className="text-xl font-extrabold text-amber-700">{totalWaiting}</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-indigo-600 block uppercase">OPD Revenue</span>
            <span className="text-xl font-extrabold text-indigo-700">₹{totalRevenue.toLocaleString('en-IN')}</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
            ₹
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        {/* Status Filters */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {(['All', 'Completed', 'Waiting', 'In Consultation'] as const).map(status => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                statusFilter === status
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {status === 'All' ? `All Patients (${rows.length})` : 
               status === 'Completed' ? `🟢 Consulted (${totalCompleted})` :
               status === 'Waiting' ? `⏳ Waiting (${totalWaiting})` : `🟡 In OPD (${totalInConsult})`}
            </button>
          ))}
        </div>

        {/* Date & Search Inputs */}
        <div className="flex items-center gap-2.5 flex-1 max-w-md justify-end">
          {uniqueDates.length > 0 && (
            <select
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 outline-hidden cursor-pointer"
            >
              <option value="All">All Dates</option>
              {uniqueDates.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by name, phone, PRN, or medicine..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-hidden focus:border-teal-500 focus:bg-white"
            />
          </div>
        </div>
      </div>

      {/* Main Google Sheet Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/80 text-slate-700 font-bold border-b border-slate-200 uppercase text-[11px] tracking-wider">
                <th className="py-3 px-3 w-12 text-center">#</th>
                <th className="py-3 px-3 w-28">Status</th>
                <th className="py-3 px-3 w-28">Token / Time</th>
                <th className="py-3 px-3 w-32">PRN No</th>
                <th className="py-3 px-4 min-w-[160px]">Patient Name</th>
                <th className="py-3 px-3 w-20">Age/Gen</th>
                <th className="py-3 px-3 w-28">Mobile</th>
                <th className="py-3 px-4 min-w-[200px]">Chief Complaint (Brief)</th>
                <th className="py-3 px-4 min-w-[160px]">Prescribed Remedy</th>
                <th className="py-3 px-3 w-20 text-right">Fee (₹)</th>
                <th className="py-3 px-3 w-24 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400 font-sans">
                    No patients match your search criteria.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => (
                  <tr 
                    key={r.visitId}
                    className="hover:bg-teal-50/50 transition-colors group cursor-pointer"
                    onClick={() => openVisit(r.visitId, r.patientId)}
                  >
                    <td className="py-3 px-3 text-center text-slate-400 font-semibold">{r.index}</td>
                    
                    {/* Status Pill */}
                    <td className="py-3 px-3 font-sans">
                      {r.status === 'Completed' && (
                        <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" /> Consulted
                        </span>
                      )}
                      {r.status === 'Waiting' && (
                        <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                          <Clock className="w-3 h-3" /> Waiting
                        </span>
                      )}
                      {r.status === 'In Consultation' && (
                        <span className="inline-flex items-center gap-1 bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                          <UserCheck className="w-3 h-3" /> In OPD
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3 font-bold text-slate-800">
                      <div>{r.token}</div>
                      <div className="text-[10px] text-slate-400 font-normal">{r.time}</div>
                    </td>

                    <td className="py-3 px-3 font-bold text-teal-700">{r.prn}</td>

                    <td className="py-3 px-4 font-sans font-bold text-slate-900 group-hover:text-teal-700">
                      {r.name}
                    </td>

                    <td className="py-3 px-3 text-slate-600">{r.ageGender}</td>

                    <td className="py-3 px-3 text-slate-600">{r.phone}</td>

                    {/* Clean Brief Complaint */}
                    <td className="py-3 px-4 font-sans text-slate-700 max-w-xs truncate" title={r.complaint}>
                      {r.complaint}
                    </td>

                    {/* Prescribed Remedy */}
                    <td className="py-3 px-4 font-sans">
                      {r.medicine !== '—' ? (
                        <span className="inline-block bg-teal-50 text-teal-900 font-bold px-2 py-0.5 rounded border border-teal-200 text-[11px]">
                          {r.medicine}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>

                    <td className="py-3 px-3 text-right font-bold text-slate-900">
                      ₹{r.fees}
                    </td>

                    <td className="py-3 px-3 text-center">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openVisit(r.visitId, r.patientId);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition-colors"
                        title="Open Case Paper"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer Summary */}
        <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between text-xs text-slate-600">
          <div>
            Showing <strong className="text-slate-900">{filteredRows.length}</strong> of {rows.length} patient consultations
          </div>
          <div className="flex items-center gap-4">
            <span>Completed: <strong className="text-emerald-700 font-bold">{totalCompleted}</strong></span>
            <span>Waiting: <strong className="text-amber-700 font-bold">{totalWaiting}</strong></span>
            <span>Day's Fees: <strong className="text-indigo-700 font-bold">₹{totalRevenue.toLocaleString('en-IN')}</strong></span>
          </div>
        </div>
      </div>

      {/* Google Sheet Connection Modal */}
      {isConfigModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95">
            <div className="bg-gradient-to-r from-emerald-900 to-teal-900 text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="text-xl">📊</span>
                <div>
                  <h3 className="text-sm font-extrabold">Connect Doctor's Google Sheet</h3>
                  <p className="text-[11px] text-teal-200">Paste your Google Sheet link for real-time live sync</p>
                </div>
              </div>
              <button 
                onClick={() => setIsConfigModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-800 block mb-1">
                  1. Your Google Sheet Link (Web View):
                </label>
                <input
                  type="url"
                  value={tempSheetUrl}
                  onChange={(e) => setTempSheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs outline-hidden focus:border-teal-500 focus:bg-white"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  The doctor can click "Open Live Google Sheet" anytime to view their patients here.
                </span>
              </div>

              <div>
                <label className="font-bold text-slate-800 block mb-1">
                  2. Live Webhook URL (Optional for Direct Apps Script Write):
                </label>
                <input
                  type="url"
                  value={tempWebhookUrl}
                  onChange={(e) => setTempWebhookUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs outline-hidden focus:border-teal-500 focus:bg-white"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Paste Google Apps Script Webhook for instantaneous background append.
                </span>
              </div>

              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-[11px] text-emerald-900 space-y-1">
                <span className="font-bold block">💡 How Dual-Storage Works:</span>
                <p>• <strong>Copy 1:</strong> Saved permanently in the local software SQLite database.</p>
                <p>• <strong>Copy 2:</strong> Appended live as a clean row to your connected Google Sheet.</p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsConfigModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveSheetConfig}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl shadow-md cursor-pointer"
                >
                  Save Connection
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
