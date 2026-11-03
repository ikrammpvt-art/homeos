import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { BarcodeView } from './BarcodeView';
import { X, Printer, Download, Globe, Shield } from 'lucide-react';
import { formatAge } from '../utils/age';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  mode: 'P' | 'DR'; // Patient copy or Doctor record
}

export const PrescriptionPrintModal: React.FC<Props> = ({ isOpen, onClose, mode }) => {
  const { currentVisit, selectedPatient } = useClinic();
  const { user } = useAuth();

  if (!isOpen || !currentVisit || !selectedPatient) return null;

  const handlePrint = () => {
    window.print();
  };

  const getLanguageLabel = (lang: string) => {
    if (lang === 'Marathi') return 'मराठी प्रिस्क्रिप्शन';
    if (lang === 'Hindi') return 'हिंदी प्रिस्क्रिप्शन';
    return 'English Prescription';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto animate-modal-backdrop">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-modal-dialog">
        {/* Modal Navigation Bar (hidden on print) */}
        <div className="no-print bg-slate-900 text-white px-6 py-3 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <Printer className="w-5 h-5 text-teal-400" />
            <h3 className="text-sm font-bold tracking-wide">
              CLINICAL PRESCRIPTION PRINT PREVIEW ({mode === 'P' ? 'PATIENT COPY' : 'DOCTOR DETAILED RECORD'})
            </h3>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handlePrint}
              className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold shadow-md cursor-pointer flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Print A4</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* The Printable Letterhead Document */}
        <div className="p-8 overflow-y-auto bg-slate-100 dark:bg-slate-950 flex justify-center">
          <div className="print-container bg-white w-full max-w-[760px] p-8 rounded-xl shadow-md border border-slate-200 dark:border-slate-700 space-y-6 text-slate-900 font-sans">
            {/* Clinic Header Banner */}
            <div className="border-b-2 border-teal-800 pb-4 flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-2xl">🌿</span>
                  <h1 className="text-xl font-black tracking-tight text-teal-950 uppercase">
                    {user?.clinicName || 'HOMEOPATHIC CLINIC & HEALING CENTER'}
                  </h1>
                </div>
                <div className="text-xs text-slate-600 font-medium mt-1">
                  Classical Hahnemannian & Functional Constitutional Medicine
                </div>
                <div className="text-[11px] text-slate-500">
                  Clinic: 102 Harmony Arcade, Near Shivaji Statue, Pune - 411004 | Phone: +91 98234 00000
                </div>
              </div>

              <div className="text-right">
                <div className="text-sm font-extrabold text-teal-900">{user?.name || 'Attending Physician'}</div>
                <div className="text-[11px] font-semibold text-slate-600">B.H.M.S., M.D. (Hom)</div>
                <div className="text-[10px] text-slate-400">Reg No: HOM-MAH-44281</div>
                <div className="mt-1">
                  <BarcodeView value={selectedPatient.hpId || currentVisit.prn} width={1.2} height={28} />
                </div>
              </div>
            </div>

            {/* Patient Demographic & Vitals Ribbon */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block text-[10px]">PATIENT NAME:</span>
                <span className="font-bold text-slate-900">
                  {selectedPatient.title} {selectedPatient.firstName} {selectedPatient.middleName} {selectedPatient.surname}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">PRN NO / OPD NO:</span>
                <span className="font-mono font-bold text-teal-800">{currentVisit.prn} / {currentVisit.opdNo}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">AGE / GENDER:</span>
                <span className="font-bold text-slate-900">{formatAge(selectedPatient) || '—'} • {selectedPatient.gender}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">VISIT DATE & TIME:</span>
                <span className="font-bold text-slate-900">{currentVisit.date} • {currentVisit.time}</span>
              </div>

              {/* Vitals Summary Line */}
              <div className="col-span-2 sm:col-span-4 border-t border-slate-200 pt-2 flex items-center justify-between text-[11px] text-slate-700">
                <span><strong>BP:</strong> {currentVisit.vitals.bpSys ? `${currentVisit.vitals.bpSys}/${currentVisit.vitals.bpDia} mmHg` : '--'}</span>
                <span><strong>Pulse:</strong> {currentVisit.vitals.pulseBpm ? `${currentVisit.vitals.pulseBpm} BPM` : '--'}</span>
                <span><strong>Height:</strong> {currentVisit.vitals.heightCm ? `${currentVisit.vitals.heightCm} cm` : '--'}</span>
                <span><strong>Weight:</strong> {currentVisit.vitals.weightKg ? `${currentVisit.vitals.weightKg} kg` : '--'}</span>
                <span><strong>BMI:</strong> {currentVisit.vitals.bmi || '--'}</span>
                <span><strong>SpO2:</strong> {currentVisit.vitals.spo2Pct ? `${currentVisit.vitals.spo2Pct}%` : '--'}</span>
              </div>
            </div>

            {/* Doctor Confidential Rubrics & Symptoms (Only in Doctor Copy) */}
            {mode === 'DR' && (
              <div className="bg-amber-50/60 p-3 rounded-lg border border-amber-200 text-xs space-y-2">
                <div className="font-bold text-amber-900 text-[11px] uppercase tracking-wider">
                  Confidential Repertory Rubrics & Physical Generals (Doctor Record)
                </div>
                {currentVisit.symptoms.length > 0 && (
                  <div className="space-y-1">
                    {currentVisit.symptoms.map(s => (
                      <div key={s.id} className="text-slate-700">
                        • <strong>[{s.location}]:</strong> {s.sensation} (Mod: {s.modalities}; Concom: {s.concomitant})
                      </div>
                    ))}
                  </div>
                )}
                {currentVisit.caseHistory.rubricAndGesture && (
                  <div className="text-slate-700">
                    <strong>Rubrics / Delusions:</strong> {currentVisit.caseHistory.rubricAndGesture}
                  </div>
                )}
                {currentVisit.caseHistory.summaryOfTheCase && (
                  <div className="text-slate-700">
                    <strong>Miasmatic / Case Summary:</strong> {currentVisit.caseHistory.summaryOfTheCase}
                  </div>
                )}
              </div>
            )}

            {/* Rx Prescriptions Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                <span className="text-lg font-black text-teal-900 tracking-tight">Rx (REMEDIES DISPENSED)</span>
                <span className="text-xs font-semibold text-slate-500">
                  {getLanguageLabel(currentVisit.prescriptionLanguage)}
                </span>
              </div>

              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b-2 border-slate-300 text-slate-700">
                    <th className="py-2 font-bold w-1/3">Medicine & Potency</th>
                    <th className="py-2 font-bold">Prescription & Directions</th>
                    <th className="py-2 font-bold">Special Tips</th>
                    <th className="py-2 font-bold text-right">Days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {currentVisit.prescriptions.map((rx, idx) => (
                    <tr key={rx.id} className="py-2">
                      <td className="py-2.5 font-bold text-slate-900">
                        <span className="text-teal-900">{idx + 1}. {rx.medicineName}</span>{' '}
                        <span className="font-mono text-teal-700 text-xs">({rx.potency})</span>
                        {rx.yesGenericName && (
                          <div className="text-[10px] text-slate-400 font-normal">
                            Common: {rx.yesGenericName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 text-slate-800 font-semibold">{rx.prescription}</td>
                      <td className="py-2.5 text-slate-600 text-[11px]">{rx.tips}</td>
                      <td className="py-2.5 text-right font-bold text-slate-800">{rx.days} D</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Diet & Special Instructions */}
            {(currentVisit.caseHistory.investigationDietAdvised || currentVisit.caseHistory.feesSpecialInstructionSos || currentVisit.caseHistory.instructionsToFollow) && (
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-1.5">
                <div className="font-bold text-slate-800">Dietary & Patient Instructions:</div>
                {currentVisit.caseHistory.instructionsToFollow && (
                  <p className="text-slate-700 font-medium">• {currentVisit.caseHistory.instructionsToFollow}</p>
                )}
                {currentVisit.caseHistory.investigationDietAdvised && (
                  <p className="text-slate-700">• {currentVisit.caseHistory.investigationDietAdvised}</p>
                )}
                {currentVisit.caseHistory.feesSpecialInstructionSos && (
                  <p className="text-slate-700">• {currentVisit.caseHistory.feesSpecialInstructionSos}</p>
                )}
              </div>
            )}

            {/* General Homeopathic Instructions Banner */}
            <div className="p-3 bg-teal-50/50 rounded-lg border border-teal-100 text-[10px] text-teal-950 space-y-1">
              <div className="font-bold uppercase tracking-wider text-teal-900">General Homeopathic Rules:</div>
              <p>• Avoid strong smelling substances like raw onion, garlic, hing, camphor, and strong menthol 20 minutes before & after medicine.</p>
              <p>• Place globules directly on clean tongue without touching hands.</p>
            </div>

            {/* Footer Signature & Next Follow-up */}
            <div className="pt-6 border-t border-slate-300 flex items-end justify-between">
              <div>
                <div className="text-xs font-bold text-slate-800">
                  Next Follow-Up Date: <span className="text-teal-800 font-mono font-extrabold">{currentVisit.followUpDate || 'After 14 Days'}</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-1">
                  Generated by Clinical Practice EMR Suite
                </div>
              </div>

              <div className="text-center">
                <div className="w-36 border-b border-slate-400 mb-1"></div>
                <div className="text-xs font-extrabold text-slate-900">{user?.name || 'Attending Physician'}</div>
                <div className="text-[10px] text-slate-500">Authorized Signature & Seal</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
