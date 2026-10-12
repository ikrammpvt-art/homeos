import React, { useEffect, useRef, useState } from 'react';
import { PatientConsent } from '../types';

const labels = {
  en: ['Contact and registration details', 'Clinical records and prescriptions', 'WhatsApp messages and follow-up reminders', 'Cloud transcription and AI analysis', 'Mirror records to the doctor’s Google Sheet'],
  hi: ['संपर्क और पंजीकरण विवरण', 'चिकित्सकीय रिकॉर्ड और पर्चे', 'WhatsApp संदेश और फॉलो-अप याद दिलाना', 'क्लाउड ट्रांसक्रिप्शन और AI विश्लेषण', 'डॉक्टर की Google Sheet में रिकॉर्ड की प्रतिलिपि'],
  mr: ['संपर्क व नोंदणी माहिती', 'वैद्यकीय नोंदी व औषधपत्र', 'WhatsApp संदेश व पुढील भेटीची आठवण', 'क्लाउड लिप्यंतरण व AI विश्लेषण', 'डॉक्टरांच्या Google Sheet मध्ये नोंदींची प्रत'],
};
const purposes = ['demographics', 'clinical_records', 'whatsapp_communication', 'ai_transcript_processing', 'google_sheet_sync'] as const;
const notices = {
  en: 'Your treating clinic keeps these records using HomeoOS, hosted on Railway. Supabase may be used for the database when configured. These providers may process records outside India. Optional messaging, AI analysis and Sheet exports can send data to Meta, Google or Groq. Refusing an optional feature does not prevent ordinary clinic care. Contact your clinic to change permission or request access, correction or deletion.',
  hi: 'आपका इलाज करने वाला क्लिनिक Railway पर होस्ट किए गए HomeoOS में ये रिकॉर्ड रखता है। कॉन्फ़िगर होने पर डेटाबेस के लिए Supabase का उपयोग किया जा सकता है। ये प्रदाता भारत के बाहर रिकॉर्ड संसाधित कर सकते हैं। वैकल्पिक संदेश, AI विश्लेषण और Sheet निर्यात में डेटा Meta, Google या Groq को भेजा जा सकता है। किसी वैकल्पिक सुविधा को मना करने से सामान्य इलाज नहीं रुकता। अनुमति बदलने या डेटा देखने, सुधारने या मिटाने का अनुरोध करने के लिए अपने क्लिनिक से संपर्क करें।',
  mr: 'तुमच्यावर उपचार करणारे क्लिनिक Railway वर होस्ट केलेल्या HomeoOS मध्ये या नोंदी ठेवते. कॉन्फिगर केल्यावर डेटाबेससाठी Supabase वापरले जाऊ शकते. हे प्रदाते भारताबाहेर नोंदींवर प्रक्रिया करू शकतात. ऐच्छिक संदेश, AI विश्लेषण आणि Sheet निर्यातासाठी माहिती Meta, Google किंवा Groq कडे पाठवली जाऊ शकते. ऐच्छिक सुविधा नाकारल्याने सामान्य उपचार थांबत नाहीत. परवानगी बदलण्यासाठी किंवा माहिती पाहणे, दुरुस्त करणे किंवा हटवण्याची विनंती करण्यासाठी तुमच्या क्लिनिकशी संपर्क साधा.',
};

export function PatientConsentDialog({ minor, initial, onAccept, onClose }: {
  minor: boolean; initial?: PatientConsent; onAccept: (consent: PatientConsent) => void; onClose: () => void;
}) {
  const [language, setLanguage] = useState<PatientConsent['language']>(initial?.language || 'en');
  const [items, setItems] = useState<PatientConsent['items']>(initial?.items || {
    demographics: false, clinical_records: false, whatsapp_communication: false, ai_transcript_processing: false, google_sheet_sync: false,
  });
  const [guardian, setGuardian] = useState(initial?.guardian || { name: '', relation: '', identityChecked: false });
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('select')?.focus();
    return () => previous?.focus();
  }, []);
  const canSave = items.demographics && items.clinical_records && (!minor || Boolean(guardian.name.trim() && guardian.relation.trim() && guardian.identityChecked));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50" onKeyDown={event => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab') return;
      const controls = [...(panel.current?.querySelectorAll<HTMLElement>('input, select, button:not(:disabled)') || [])];
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="patient-consent-title"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 space-y-4">
        <h2 id="patient-consent-title" className="font-semibold">Patient data notice and permission</h2>
        <label className="block text-sm">Language
          <select value={language} onChange={event => setLanguage(event.target.value as PatientConsent['language'])}
            className="ml-3 border rounded p-1 bg-white dark:bg-slate-950">
            <option value="en">English</option><option value="hi">हिन्दी</option><option value="mr">मराठी</option>
          </select>
        </label>
        <p className="text-sm">{notices[language]}</p>
        <p className="text-xs">Registration and clinical-record permission are needed to create this electronic record. Messaging, cloud AI and Sheet exports are separate optional choices.</p>
        {purposes.map((purpose, index) => <label key={purpose} className="flex gap-3 text-sm items-start">
          <input type="checkbox" checked={items[purpose]} onChange={event => setItems(prev => ({ ...prev, [purpose]: event.target.checked }))} />
          <span>{labels[language][index]}</span>
        </label>)}
        {minor && <fieldset className="border rounded p-3 space-y-3">
          <legend className="text-sm">Guardian record</legend>
          <input aria-label="Guardian name" placeholder="Guardian name" value={guardian.name} onChange={event => setGuardian(prev => ({ ...prev, name: event.target.value }))} className="w-full border rounded p-2 bg-white dark:bg-slate-950" />
          <input aria-label="Guardian relationship" placeholder="Relationship" value={guardian.relation} onChange={event => setGuardian(prev => ({ ...prev, relation: event.target.value }))} className="w-full border rounded p-2 bg-white dark:bg-slate-950" />
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={guardian.identityChecked} onChange={event => setGuardian(prev => ({ ...prev, identityChecked: event.target.checked }))} />Clinic staff checked the guardian’s identity and recorded their choices.</label>
          <p className="text-xs">This records a clinic attestation. It is not an automated government-ID or phone-OTP verification.</p>
        </fieldset>}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={onClose} className="border rounded px-3 py-2">Cancel</button>
          {initial && <button type="button" onClick={() => onAccept({ ...initial, withdrawnAt: new Date().toISOString(), items: { demographics: false, clinical_records: false, whatsapp_communication: false, ai_transcript_processing: false, google_sheet_sync: false } })} className="border rounded px-3 py-2">Record withdrawal</button>}
          <button type="button" disabled={!canSave} onClick={() => onAccept({ version: '2026-10-12', language, items, guardian: minor ? guardian : null })}
            className="bg-teal-800 text-white rounded px-3 py-2 disabled:opacity-50">Record these choices</button>
        </div>
      </div>
    </div>
  );
}
