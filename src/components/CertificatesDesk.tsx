import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { usePracticeProfile } from '../context/PracticeProfileContext';
import { CertificateRecord } from '../types';
import { BarcodeView } from './BarcodeView';
import { 
  Award, 
  Printer, 
  Search, 
  FileText, 
  Check, 
  User, 
  Calendar, 
  Plus, 
  Eye,
  FileCheck2
} from 'lucide-react';
import { ageInYears, formatAge } from '../utils/age';
import { formatFullName } from '../utils/names';

type CertificateType =
  | 'Fitness Certificate'
  | 'Medical Certificate'
  | 'Thanking Letter'
  | 'Reffering Letter'
  | 'Medical Fitness Certificate - Detailed'
  | 'Diabetic Chart';

export const CertificatesDesk: React.FC = () => {
  const { patients, selectedPatient, currentVisit, certificates, addCertificate } = useClinic();
  const { user } = useAuth();
  const { clinic: clinicProfile } = usePracticeProfile();

  const [selectedPatientId, setSelectedPatientId] = useState<string>(selectedPatient?.id || patients[0]?.id || '');
  const [certType, setCertType] = useState<CertificateType>('Medical Certificate');
  const [treatDoctor, setTreatDoctor] = useState(user?.name ? `${user.name}, B.H.M.S., M.D. (Hom)` : 'Attending Physician, B.H.M.S., M.D. (Hom)');
  const [diagnosis, setDiagnosis] = useState('Acute Gastroduodenitis & Bronchial Allergic Hyper-reactivity');
  const [daysOfRest, setDaysOfRest] = useState<number>(3);
  const [fromDate, setFromDate] = useState('2026-09-10');
  const [toDate, setToDate] = useState('2026-09-12');
  const [weight, setWeight] = useState('68 KG');
  const [height, setHeight] = useState('172 CMS');
  const [bp, setBp] = useState('120/80 mm/Hg');
  const [referToCenter, setReferToCenter] = useState('City Diagnostic & Imaging Center');
  const [referringDoctorName, setReferringDoctorName] = useState('Dr. V. M. Joshi, M.D. (Medicine)');
  const [customContent, setCustomContent] = useState('');
  const [printPreviewCert, setPrintPreviewCert] = useState<CertificateRecord | null>(null);

  const activePatient = patients.find(p => p.id === selectedPatientId) || patients[0];

  const getDefaultContent = (type: CertificateType) => {
    const pName = activePatient ? formatFullName({ title: activePatient.title, firstName: activePatient.firstName, surname: activePatient.surname }) : 'Patient';
    const ageText = activePatient ? formatAge(activePatient) : '';
    const ageClause = ageText ? `, aged ${ageText}` : '';
    switch (type) {
      case 'Medical Certificate':
        return `This is to certify that ${pName}${ageClause}, is under my clinical treatment for ${diagnosis}. He/She is advised medical leave and physical rest for ${daysOfRest} days from ${fromDate} to ${toDate} for recovery.`;
      case 'Fitness Certificate':
        return `This is to certify that I have carefully examined ${pName}${ageClause}. He/She was suffering from ${diagnosis} and has now completely recovered. In my clinical assessment, he/she is physically fit to resume normal duties with effect from ${toDate}.`;
      case 'Thanking Letter':
        return `Dear ${referringDoctorName},\n\nThank you very much for kindly referring ${pName} (PRN: ${activePatient.prn}) to our clinic for homeopathic constitutional management of ${diagnosis}.\n\nThe patient has been evaluated thoroughly and initiated on constitutional homeopathic therapy along with lifestyle regulation. We will keep you updated on progress.`;
      case 'Reffering Letter':
        return `To,\n${referToCenter}\n\nRespected Colleague,\n\nKindly evaluate ${pName}${ageClause}, presenting with ${diagnosis}. Requesting your expert consultation / investigative workup (USG Abdomen & Pelvis / Complete Blood Count). Thank you.`;
      case 'Medical Fitness Certificate - Detailed':
        return `DETAILED CLINICAL FITNESS CERTIFICATE\n\nCandidate Name: ${pName}\nAge: ${ageText || 'Not recorded'} | Gender: ${activePatient.gender}\nPhysical Standards:\n- Height: ${height} | Weight: ${weight}\n- Blood Pressure: ${bp}\n- Vision & Auditory: Normal\n- Systemic Examination: Cardiovascular, Respiratory, and Abdominal systems within normal physiological parameters.\n\nCertified fit for academic / employment duty.`;
      case 'Diabetic Chart':
        return `PATIENT DIABETIC & GLYCEMIC MONITORING PROTOCOL\n\nTarget Glycemic Range: Fasting < 110 mg/dL | Post-Prandial < 140 mg/dL.\nRemedies prescribed: Syzygium Jambolanum Q and Gymnema Sylvestre Q.\nAdvised weekly glycemic logs and dietary carbohydrate reduction.`;
      default:
        return '';
    }
  };

  const handleGenerate = () => {
    const contentToUse = customContent.trim() || getDefaultContent(certType);
    const newCert = addCertificate({
      type: certType,
      patientId: activePatient.id,
      prn: activePatient.prn,
      patientName: formatFullName(activePatient),
      age: ageInYears(activePatient) ?? 0,
      gender: activePatient.gender,
      doctorName: treatDoctor,
      date: new Date().toISOString().split('T')[0],
      diagnosis,
      daysOfRest,
      fromDate,
      toDate,
      weight,
      height,
      bp,
      content: contentToUse,
    });
    setPrintPreviewCert(newCert);
  };

  return (
    <div className="app-page space-y-6">
      {/* Main Certificate Desk Replicating 6.jpeg */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-md overflow-hidden">
        {/* Header Ribbon */}
        <div className="bg-slate-900 text-white px-6 py-3 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-teal-400" />
            <h2 className="text-lg font-bold tracking-wide">
              O.P.D. BASIS CERTIFICATES & CLINICAL LETTERS
            </h2>
          </div>
          <span className="text-xs bg-slate-800 text-teal-300 px-3 py-1 rounded font-mono border border-slate-700">
            Clinical Documentation
          </span>
        </div>

        <div className="p-6 space-y-6">
          {/* Patient Selector Row */}
          <div className="bg-slate-50 dark:bg-slate-950/80 p-4 rounded-xl border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-4">
              <label className="block text-xs font-bold text-teal-800 dark:text-teal-400 mb-1">Search / Select Patient</label>
              <select
                value={selectedPatientId}
                onChange={e => setSelectedPatientId(e.target.value)}
                className="w-full p-2 bg-white dark:bg-slate-900 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100"
              >
                {patients.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.prn} - {p.title} {p.firstName} {p.surname}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">PRN NO</label>
              <div className="p-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-950 dark:text-rose-200 font-mono font-bold text-xs rounded-lg">
                {activePatient?.prn}
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Name</label>
              <div className="p-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-semibold text-xs rounded-lg truncate text-slate-900 dark:text-slate-100">
                {activePatient ? formatFullName({ title: activePatient.title, firstName: activePatient.firstName, surname: activePatient.surname }) : ''}
              </div>
            </div>

            <div className="md:col-span-1">
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Age</label>
              <div className="p-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs rounded-lg text-slate-900 dark:text-slate-100">
                {(activePatient && formatAge(activePatient)) || '—'}
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">Sex</label>
              <div className="p-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs rounded-lg text-slate-900 dark:text-slate-100">
                {activePatient?.gender}
              </div>
            </div>

            <div className="md:col-span-12">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">Treat Doctor</label>
              <input
                type="text"
                value={treatDoctor}
                onChange={e => setTreatDoctor(e.target.value)}
                className="w-full p-2 bg-white dark:bg-slate-900 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* "Select An Option To Do ..?" Dropdown (matches exact dropdown in 6.jpeg) */}
          <div className="bg-slate-100/70 dark:bg-slate-950/60 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="max-w-md mx-auto text-center space-y-1">
              <label className="text-sm font-black text-teal-800 dark:text-teal-400 block">
                Select An Option To Do ..?
              </label>
              <select
                value={certType}
                onChange={e => {
                  const val = e.target.value as CertificateType;
                  setCertType(val);
                  setCustomContent(getDefaultContent(val));
                }}
                className="w-full p-3 bg-white dark:bg-slate-900 text-xs font-bold rounded-xl border-2 border-teal-500/40 shadow-sm focus:ring-2 focus:ring-teal-500 text-slate-900 dark:text-slate-100 text-center"
              >
                <option value="Fitness Certificate">Fitness Certificate</option>
                <option value="Medical Certificate">Medical Certificate</option>
                <option value="Thanking Letter">Thanking Letter</option>
                <option value="Reffering Letter">Reffering Letter</option>
                <option value="Medical Fitness Certificate - Detailed">
                  Medical Fitness Certificate - Detailed
                </option>
                <option value="Diabetic Chart">Diabetic Chart</option>
              </select>
            </div>

            {/* Dynamic Specific Fields depending on Certificate Type */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Weight</label>
                <input
                  type="text"
                  value={weight}
                  onChange={e => setWeight(e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Height</label>
                <input
                  type="text"
                  value={height}
                  onChange={e => setHeight(e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Blood Pressure</label>
                <input
                  type="text"
                  value={bp}
                  onChange={e => setBp(e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 outline-hidden"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Diagnosis / Reason</label>
                <input
                  type="text"
                  value={diagnosis}
                  onChange={e => setDiagnosis(e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-semibold outline-hidden"
                />
              </div>

              {certType === 'Medical Certificate' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Days of Rest Advised</label>
                    <input
                      type="number"
                      value={daysOfRest}
                      onChange={e => setDaysOfRest(Number(e.target.value))}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Rest From Date</label>
                    <input
                      type="date"
                      value={fromDate}
                      onChange={e => setFromDate(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Rest To Date</label>
                    <input
                      type="date"
                      value={toDate}
                      onChange={e => setToDate(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                </>
              )}

              {certType === 'Reffering Letter' && (
                <div className="sm:col-span-3">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Referring To (Hospital / Doctor)</label>
                  <input
                    type="text"
                    value={referToCenter}
                    onChange={e => setReferToCenter(e.target.value)}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>
              )}

              {certType === 'Thanking Letter' && (
                <div className="sm:col-span-3">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Referring Doctor Name</label>
                  <input
                    type="text"
                    value={referringDoctorName}
                    onChange={e => setReferringDoctorName(e.target.value)}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>
              )}

              {/* Certificate Editable Body */}
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Certificate / Letter Text</label>
                <textarea
                  rows={5}
                  value={customContent || getDefaultContent(certType)}
                  onChange={e => setCustomContent(e.target.value)}
                  className="w-full p-3 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-950 leading-relaxed"
                />
              </div>
            </div>

            {/* Print Button (Matches 6.jpeg Print button in center) */}
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={handleGenerate}
                className="px-8 py-3 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-95 text-white font-extrabold text-sm rounded-xl shadow-md cursor-pointer flex items-center gap-2 transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>Generate & Print Certificate</span>
              </button>
            </div>
          </div>

          {/* Past Certificates Generated */}
          <div className="space-y-3">
            <h3 className="font-bold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-wider">
              Recent Generated Certificates & Documents ({certificates.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <th className="p-2 font-bold">Date</th>
                    <th className="p-2 font-bold">Type</th>
                    <th className="p-2 font-bold">Patient Name</th>
                    <th className="p-2 font-bold">PRN</th>
                    <th className="p-2 font-bold">Diagnosis / Notes</th>
                    <th className="p-2 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {certificates.map(c => (
                    <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="p-2 font-mono text-slate-500 dark:text-slate-400">{c.date}</td>
                      <td className="p-2 font-bold text-teal-800 dark:text-teal-400">{c.type}</td>
                      <td className="p-2 font-semibold text-slate-900 dark:text-slate-100">{c.patientName}</td>
                      <td className="p-2 font-mono text-teal-700 dark:text-teal-400">{c.prn}</td>
                      <td className="p-2 text-slate-600 dark:text-slate-400 truncate max-w-xs">{c.diagnosis}</td>
                      <td className="p-2 text-right">
                        <button
                          onClick={() => setPrintPreviewCert(c)}
                          className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded font-medium cursor-pointer inline-flex items-center gap-1 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View & Print</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Print Preview Modal for Certificate */}
      {printPreviewCert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl overflow-hidden animate-in fade-in zoom-in-95">
            <div className="no-print bg-slate-900 text-white px-6 py-3 flex items-center justify-between border-b border-slate-800">
              <span className="font-bold text-xs">Print Official Certificate</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Document</span>
                </button>
                <button
                  onClick={() => setPrintPreviewCert(null)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="p-8 bg-slate-100 dark:bg-slate-950 flex justify-center">
              <div className="print-container bg-white w-full max-w-[650px] p-8 rounded-xl shadow-md border border-slate-300 space-y-6 text-slate-900">
                {/* Letterhead Header */}
                <div className="border-b-2 border-purple-900 pb-4 text-center">
                  <h1 className="text-xl font-black uppercase text-purple-950 tracking-wide">
                    {user?.clinicName || 'CLINICAL HOMEOPATHY & HEALTHCARE'}
                  </h1>
                  <p className="text-xs text-slate-600">
                    {[clinicProfile.address, clinicProfile.phone ? `Tel: ${clinicProfile.phone}` : '']
                      .filter(Boolean)
                      .join(' | ') || 'Clinic contact details are in Profile and clinic.'}
                  </p>
                  <p className="text-xs font-bold text-purple-900 mt-1">
                    {printPreviewCert.doctorName}
                  </p>
                </div>

                {/* Certificate Title */}
                <div className="text-center py-2">
                  <span className="text-base font-black uppercase border-b-2 border-slate-800 pb-1 tracking-widest text-slate-900">
                    {printPreviewCert.type}
                  </span>
                </div>

                {/* Meta details */}
                <div className="flex justify-between text-xs font-medium border-b border-slate-200 pb-2">
                  <span>PRN: <strong>{printPreviewCert.prn}</strong></span>
                  <span>Date: <strong>{printPreviewCert.date}</strong></span>
                </div>

                {/* Certificate Body */}
                <div className="text-sm leading-relaxed whitespace-pre-line text-justify text-slate-800 py-4 min-h-[160px]">
                  {printPreviewCert.content}
                </div>

                {/* Physical metrics if included */}
                {(printPreviewCert.weight || printPreviewCert.height || printPreviewCert.bp) && (
                  <div className="p-3 bg-slate-50 rounded border border-slate-200 grid grid-cols-3 gap-2 text-xs">
                    <span>Height: <strong>{printPreviewCert.height}</strong></span>
                    <span>Weight: <strong>{printPreviewCert.weight}</strong></span>
                    <span>BP: <strong>{printPreviewCert.bp}</strong></span>
                  </div>
                )}

                {/* Signatures */}
                <div className="pt-12 flex justify-between items-end text-xs">
                  <div>
                    <BarcodeView value={patients.find(p => p.id === printPreviewCert.patientId)?.hpId || printPreviewCert.prn} width={1.1} height={26} />
                    <span className="text-[10px] text-slate-400 block mt-1">Official Verification Barcode</span>
                  </div>

                  <div className="text-center">
                    <div className="w-40 border-b border-slate-400 mb-1"></div>
                    <div className="font-bold text-slate-900">{printPreviewCert.doctorName}</div>
                    <div className="text-[10px] text-slate-500">Consulting Homeopathic Physician</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
