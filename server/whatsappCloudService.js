import { CLINICAL_DATA_DIR } from './dataPaths.js';
import fs from 'fs';
import path from 'path';
import { getClinics, loadClinicDataSync, saveClinicData } from './clinicDataService.js';
import { allowExternalProcessing, scrubForAI } from './privacyService.js';

const WHATSAPP_API_URL = 'https://graph.facebook.com/v21.0';
const DATA_DIR = CLINICAL_DATA_DIR;
const WA_DIR = path.join(DATA_DIR, 'whatsapp');

export function getWhatsAppConfig() {
  let envToken = process.env.WHATSAPP_ACCESS_TOKEN || '';
  let envPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
  let envWabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '';
  let envVerifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '';

  // Resilient fallback: parse 'whastapp' or 'whatsapp' if entered under that name in Railway
  const fallbackRaw = process.env.whastapp || process.env.WHATSAPP || process.env.whatsapp || '';
  if (fallbackRaw) {
    if (fallbackRaw.includes('WHATSAPP_ACCESS_TOKEN=')) {
      const tokenMatch = fallbackRaw.match(/WHATSAPP_ACCESS_TOKEN=([^\r\n]+)/);
      if (tokenMatch && !envToken) envToken = tokenMatch[1].trim();

      const phoneMatch = fallbackRaw.match(/WHATSAPP_PHONE_NUMBER_ID=([^\r\n]+)/);
      if (phoneMatch && !envPhoneId) envPhoneId = phoneMatch[1].trim();

      const wabaMatch = fallbackRaw.match(/WHATSAPP_BUSINESS_ACCOUNT_ID=([^\r\n]+)/);
      if (wabaMatch && !envWabaId) envWabaId = wabaMatch[1].trim();

      const verifyMatch = fallbackRaw.match(/WHATSAPP_WEBHOOK_VERIFY_TOKEN=([^\r\n]+)/);
      if (verifyMatch && !envVerifyToken) envVerifyToken = verifyMatch[1].trim();
    } else if (fallbackRaw.startsWith('EAAP') || fallbackRaw.length > 50) {
      if (!envToken) envToken = fallbackRaw.trim();
    }
  }

  return {
    phoneNumberId: envPhoneId || '1466793669841501',
    wabaId: envWabaId || '2046173482680309',
    accessToken: envToken,
    welcomeTemplate: process.env.WHATSAPP_WELCOME_TEMPLATE || '',
    welcomeTemplateLanguage: process.env.WHATSAPP_WELCOME_TEMPLATE_LANGUAGE || 'en',
    verifyToken: envVerifyToken || 'homeos_wa_secure_2026'
  };
}

/**
 * Normalizes phone number into 10-digit standard Indian format or digits-only.
 * @param {string} phone 
 * @returns {string} 10-digit phone or cleaned digits
 */
export function normalizePhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

/**
 * Format phone for Meta WhatsApp API (e.g. 919876543210)
 */
export function formatPhoneForWhatsApp(phone) {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits;
  }
  return digits;
}

/**
 * Ensure storage directory for WhatsApp messages exists.
 */
function ensureWhatsAppDir() {
  if (!fs.existsSync(WA_DIR)) {
    fs.mkdirSync(WA_DIR, { recursive: true });
  }
}

function getClinicWhatsAppFilePath(clinicCode) {
  ensureWhatsAppDir();
  const cleanCode = (clinicCode || 'PEACE').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return path.join(WA_DIR, `${cleanCode}.json`);
}

/**
 * Retrieves all stored WhatsApp messages for a specific clinic.
 * Multi-tenant safe: only reads from the clinic's dedicated JSON file.
 */
export function getClinicWhatsAppMessages(clinicCode, { patientPrn, phone } = {}) {
  const filePath = getClinicWhatsAppFilePath(clinicCode);
  try {
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const messages = JSON.parse(raw);
    if (!Array.isArray(messages)) return [];

    let filtered = messages;
    if (patientPrn) {
      const cleanPrn = String(patientPrn).trim().toLowerCase();
      filtered = filtered.filter(m => m.patientPrn && String(m.patientPrn).trim().toLowerCase() === cleanPrn);
    } else if (phone) {
      const norm = normalizePhone(phone);
      filtered = filtered.filter(m => normalizePhone(m.phone) === norm);
    }
    return filtered.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  } catch (err) {
    console.error(`[WhatsApp Service] Error reading messages for clinic ${clinicCode}:`, err);
    return [];
  }
}

/**
 * Saves a WhatsApp message into the clinic's private message history.
 */
export function saveClinicWhatsAppMessage(clinicCode, message) {
  const filePath = getClinicWhatsAppFilePath(clinicCode);
  try {
    ensureWhatsAppDir();
    let messages = [];
    if (fs.existsSync(filePath)) {
      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        messages = JSON.parse(raw);
        if (!Array.isArray(messages)) messages = [];
      } catch (e) {
        messages = [];
      }
    }

    const newMessage = {
      id: message.id || `wa-msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      clinicCode: clinicCode || 'PEACE',
      patientPrn: message.patientPrn || '',
      patientId: message.patientId || '',
      patientName: message.patientName || 'Patient',
      phone: message.phone || '',
      direction: message.direction || 'outbound', // 'inbound' | 'outbound'
      senderType: message.senderType || 'system', // 'patient' | 'doctor' | 'ai_assistant' | 'system'
      messageText: message.messageText || '',
      timestamp: message.timestamp || new Date().toISOString(),
      status: message.status || 'sent',
      modalitySummary: message.modalitySummary || '',
      metaMessageId: message.metaMessageId || ''
    };

    messages.push(newMessage);
    fs.writeFileSync(filePath, JSON.stringify(messages, null, 2), 'utf-8');
    return newMessage;
  } catch (err) {
    console.error(`[WhatsApp Service] Error saving message for clinic ${clinicCode}:`, err);
    return null;
  }
}

/**
 * Returns grouped conversation threads for a clinic's WhatsApp Desk.
 */
export function getClinicWhatsAppThreads(clinicCode) {
  const messages = getClinicWhatsAppMessages(clinicCode);
  const threadsMap = new Map();

  for (const msg of messages) {
    const key = (msg.patientPrn && msg.patientPrn !== 'GUEST' ? `prn-${msg.patientPrn}` : `phone-${normalizePhone(msg.phone)}`) || 'unknown';
    if (!threadsMap.has(key)) {
      threadsMap.set(key, {
        threadId: key,
        patientPrn: msg.patientPrn || '',
        patientId: msg.patientId || '',
        patientName: msg.patientName || 'Patient',
        phone: msg.phone || '',
        lastMessage: msg.messageText,
        lastTimestamp: msg.timestamp,
        direction: msg.direction,
        senderType: msg.senderType,
        messageCount: 0,
        unreadCount: 0
      });
    }

    const thread = threadsMap.get(key);
    thread.messageCount += 1;
    if (new Date(msg.timestamp).getTime() >= new Date(thread.lastTimestamp).getTime()) {
      thread.lastMessage = msg.messageText;
      thread.lastTimestamp = msg.timestamp;
      thread.direction = msg.direction;
      thread.senderType = msg.senderType;
    }
    if (msg.direction === 'inbound' && msg.status !== 'read') {
      thread.unreadCount += 1;
    }
  }

  return Array.from(threadsMap.values()).sort(
    (a, b) => new Date(b.lastTimestamp).getTime() - new Date(a.lastTimestamp).getTime()
  );
}

/**
 * Sends a raw text message to a WhatsApp number via Meta Cloud API.
 */
export async function sendWhatsAppTextMessage(toPhone, messageText) {
  const config = getWhatsAppConfig();
  if (!config.accessToken) {
    console.warn('[WhatsApp Service] Message delivery unavailable: access token is not configured.');
    return { 
      success: false,
      simulated: true, 
      reason: 'No WHATSAPP_ACCESS_TOKEN configured (logged locally for demo/development)' 
    };
  }

  // Clean phone number (strip spaces, dashes, plus)
  const formattedPhone = formatPhoneForWhatsApp(toPhone);

  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: formattedPhone,
    type: 'text',
    text: { preview_url: false, body: messageText }
  };

  try {
    const res = await fetch(`${WHATSAPP_API_URL}/${config.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    return { success: res.ok, data };
  } catch (err) {
    console.error('[WhatsApp Service] Failed to send message:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 1. New Patient Registration Welcome Message
 */
export async function sendNewPatientWelcome({ patient, clinicCode = 'PEACE', doctorName, clinicName, contactPhone }) {
  const clinicData = loadClinicDataSync(clinicCode);
  const stored = clinicData.patients.find(p => p.id === patient?.id);
  if (!allowExternalProcessing(stored, 'whatsapp_communication', 'meta')) return { success: false, skipped: true, reason: 'Patient WhatsApp consent and approved vendor are required.' };
  patient = stored;
  if (!patient || !patient.phone) {
    return { success: false, reason: 'Patient phone number is missing' };
  }

  // Inviolable Safe Name Formatting
  const patientName = [patient.title, patient.firstName, patient.middleName, patient.surname]
    .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ') || 'Valued Patient';

  const clinics = getClinics();
  const currentClinic = clinics.find(c => c.clinicCode && c.clinicCode.toUpperCase() === clinicCode.toUpperCase());
  const resolvedClinicName = clinicName || currentClinic?.clinicName || 'HomeoOS Clinical Center';
  const resolvedDoctorName = doctorName || currentClinic?.doctorName || 'Your doctor';

  const visit = (clinicData.visits || []).filter(v => v.patientId === patient.id).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  const welcome = buildRegistrationWelcome({ patient, visit, clinic: { ...currentClinic, clinicName: resolvedClinicName, doctorName: resolvedDoctorName, phone: contactPhone || currentClinic?.phone } });
  const text = welcome.text;
  const sendResult = await sendRegistrationWelcomeTemplate(patient.phone, welcome.parameters);

  // Record in clinic WhatsApp desk
  saveClinicWhatsAppMessage(clinicCode, {
    patientPrn: patient.prn || '',
    patientId: patient.id || '',
    patientName,
    phone: patient.phone,
    direction: 'outbound',
    senderType: 'system',
    messageText: text,
    status: sendResult.success ? 'sent' : 'failed',
    metaMessageId: sendResult.data?.messages?.[0]?.id || ''
  });

  return sendResult;
}

export const REGISTRATION_WELCOME_BODY = `Thank you for contacting {{1}}.

YOUR REGISTRATION NUMBER: {{2}}

DATE OF CONSULTATION: {{3}}
NEXT FOLLOW UP ON: {{4}}

For online consultation visit
{{5}}
Or contact: {{6}}

Share your report on: {{7}}

Reception
{{8}}
{{9}}

Thank you.`;

export function buildRegistrationWelcome({ patient, visit, clinic }) {
  const parameters = [
    clinic.clinicName || 'Your clinic', patient.prn || 'Registered',
    visit?.date ? formatReadableDate(visit.date) : 'Not scheduled',
    visit?.followUpDate ? formatReadableDate(visit.followUpDate) : 'As advised by your doctor',
    clinic.website || 'Contact reception for the consultation link',
    clinic.phone || 'Reply to this WhatsApp number',
    clinic.email || 'Contact reception for the report email address',
    clinic.clinicName || 'Your clinic', clinic.doctorName || 'Your doctor',
  ].map(String);
  return { parameters, text: REGISTRATION_WELCOME_BODY.replace(/\{\{(\d+)\}\}/g, (_, number) => parameters[Number(number) - 1]) };
}

export async function sendRegistrationWelcomeTemplate(phone, parameters) {
  const config = getWhatsAppConfig();
  if (!config.accessToken) return { success: false, reason: 'WhatsApp access token is not configured.' };
  if (!config.welcomeTemplate) return { success: false, reason: 'Set an approved WHATSAPP_WELCOME_TEMPLATE matching the nine registration-message body parameters.' };
  const to = formatPhoneForWhatsApp(phone);
  if (!/^\d{10,15}$/.test(to)) return { success: false, reason: 'Patient phone number is invalid.' };
  try {
    const response = await fetch(`${WHATSAPP_API_URL}/${config.phoneNumberId}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${config.accessToken}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: {
        name: config.welcomeTemplate, language: { code: config.welcomeTemplateLanguage },
        components: [{ type: 'body', parameters: parameters.map(text => ({ type: 'text', text: String(text) })) }],
      } }),
    });
    const data = await response.json();
    return { success: response.ok && Boolean(data.messages?.[0]?.id), data, ...(data.error ? { error: data.error.message || 'Meta rejected the welcome template.' } : {}) };
  } catch { return { success: false, error: 'WhatsApp registration message could not be sent. Please retry.' }; }
}

/**
 * 2. 14-Day Automated Health Follow-Up Check-in
 */
export async function sendFollowupCheckin({ patient, clinicCode = 'PEACE', doctorName, clinicName }) {
  const stored = loadClinicDataSync(clinicCode).patients.find(p => p.id === patient?.id);
  if (!allowExternalProcessing(stored, 'whatsapp_communication', 'meta')) return { success: false, skipped: true, reason: 'Patient communication permission is unavailable.' };
  patient = stored;
  if (!patient || !patient.phone) {
    return { success: false, reason: 'Patient phone number is missing' };
  }

  // Inviolable Safe Name Formatting
  const patientName = [patient.title, patient.firstName, patient.middleName, patient.surname]
    .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ') || 'Valued Patient';

  const clinics = getClinics();
  const currentClinic = clinics.find(c => c.clinicCode && c.clinicCode.toUpperCase() === clinicCode.toUpperCase());
  const resolvedClinicName = clinicName || currentClinic?.clinicName || 'HomeoOS Clinical Center';
  const resolvedDoctorName = doctorName || currentClinic?.doctorName || 'Dr. Ekram Qureshi';

  const text = 
`🌿 *${resolvedClinicName}*
*${resolvedDoctorName}*
━━━━━━━━━━━━━━━━━━━━
Namaste *${patientName}* ji,

${resolvedDoctorName} ke sath aapki homeopathic dawa shuru hue *14 din* ho gaye hain aur aaj aapka health review scheduled hai.

Dawa lene ke baad aapko kaisa aaram hai? Kripya apna health update yahan reply karein (jaise: kya takleef kam hui, ya koi naya lakshan mehsoos hua).

Hamara assistant doctor sahab ke liye aapka update note kar lega.`;

  const sendResult = await sendWhatsAppTextMessage(patient.phone, text);

  // Record in clinic WhatsApp desk
  saveClinicWhatsAppMessage(clinicCode, {
    patientPrn: patient.prn || '',
    patientId: patient.id || '',
    patientName,
    phone: patient.phone,
    direction: 'outbound',
    senderType: 'system',
    messageText: text,
    status: sendResult.success ? 'sent' : 'failed',
    metaMessageId: sendResult.data?.messages?.[0]?.id || ''
  });

  return sendResult;
}

/**
 * 3. Doctor's AI Assistant Response Generator
 */
export async function generateAiDoctorReply({ incomingText, patient, doctorName, clinicName, latestRemedy }) {
  if (!allowExternalProcessing(patient, 'ai_transcript_processing', 'google')) return 'Your message will be reviewed by the treating clinic.';
  // Inviolable Safe Name Formatting
  const patientName = [patient.title, patient.firstName, patient.middleName, patient.surname]
    .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ') || 'Patient';

  const rawDoc = (doctorName || 'Dr. Ekram Qureshi').trim();
  const cleanDoc = /^dr\.?\s+/i.test(rawDoc) ? rawDoc : `Dr. ${rawDoc}`;

  const systemPrompt = `
You are an empathetic, highly trained Clinical Homeopathic Assistant working for ${cleanDoc} at ${clinicName || 'HomeoOS Clinical Center'}.
The patient identity is withheld from this analysis.
The doctor previously prescribed: ${latestRemedy || 'Constitutional Homeopathic Simillimum'}.

Patient's incoming message: "${scrubForAI(incomingText, patient)}"

Your Objectives:
1. Greet the patient warmly in the same language they used (Hindi, Hinglish, or English).
2. Acknowledge their health progress or discomfort empathetically.
3. If they describe symptoms, ask 1 or 2 classical homeopathic modality questions (e.g. time of aggravation, reaction to cold/warm food, thirst, or specific sensation).
4. Strictly do NOT prescribe any new medicine, change dosage, or give final medical diagnoses.
5. Conclude by reassuring them: "Maine aapka yeh update ${cleanDoc} ke clinical case paper me note kar diya hai."
6. Keep the message concise (under 80 words) and clean for WhatsApp formatting with asterisks for bold.
`;

  // Use Gemini API to synthesize the response
  const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
  if (!GEMINI_API_KEY) {
    return `Namaste ${patientName} ji, aapka health update note kar liya gaya hai aur ${cleanDoc} ke clinical paper me update kar diya gaya hai. Kya takleef thande ya garm mausam me badhti hai, aur pyas kaisi hai? Dr. sahab jald hi review karenge.`;
  }

  const candidateModels = [
    process.env.GEMINI_MODEL || 'gemini-1.5-flash',
    'gemini-2.5-flash',
    'gemini-flash-latest'
  ];

  for (const model of candidateModels) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: systemPrompt }] }],
          generationConfig: { maxOutputTokens: 250, temperature: 0.4 }
        })
      });
      const data = await res.json();
      const generated = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (generated) {
        return generated;
      }
    } catch (err) {
      console.warn(`[WhatsApp AI Assistant] Gemini model ${model} call failed:`, err.message);
    }
  }

  return `Namaste ${patientName} ji, ${cleanDoc} ke assistant ki taraf se aapka health update note kar liya gaya hai. Kripya batayein kya dard kisi khas samay par badhta hai? Maine case paper me update kar diya hai.`;
}

/**
 * Extracts classical homeopathic modalities from patient dialogue (aggravation, thermal, thirst, sensation).
 */
export function extractModalitiesFromText(text) {
  const lower = String(text || '').toLowerCase();
  const modalities = [];

  if (lower.includes('subah') || lower.includes('morning') || lower.includes('early morning')) {
    modalities.push('Aggravation: Morning / Waking');
  }
  if (lower.includes('shaam') || lower.includes('evening') || lower.includes('sunset')) {
    modalities.push('Aggravation: Evening');
  }
  if (lower.includes('raat') || lower.includes('night') || lower.includes('bed')) {
    modalities.push('Aggravation: Night / In Bed');
  }
  if (lower.includes('thanda') || lower.includes('cold') || lower.includes('chilly') || lower.includes('ac')) {
    modalities.push('Thermal: Sensitive to Cold air/water');
  }
  if (lower.includes('garam') || lower.includes('warm') || lower.includes('heat') || lower.includes('dhoop')) {
    modalities.push('Thermal: Sensitive to Heat / Warmth');
  }
  if (lower.includes('pyas') || lower.includes('thirst') || lower.includes('pani')) {
    if (lower.includes('jyada') || lower.includes('bahut') || lower.includes('thirsty')) {
      modalities.push('Thirst: Increased thirst for large quantities');
    } else if (lower.includes('kam') || lower.includes('thirstless') || lower.includes('nahi')) {
      modalities.push('Thirst: Thirstless');
    }
  }
  if (lower.includes('dard') || lower.includes('pain') || lower.includes('burning') || lower.includes('jalan')) {
    modalities.push('Sensation: Reported pain/burning sensation');
  }

  return modalities.length > 0 ? modalities.join(' • ') : 'General follow-up feedback reported';
}

/**
 * Directly logs a structured WhatsApp follow-up summary into the patient's Case Record.
 */
export function logFollowupToCaseRecord(clinicCode, prn, patientName, incomingText, modalities, aiReply) {
  try {
    const data = loadClinicDataSync(clinicCode);
    const baseData = structuredClone(data);
    const cleanPrn = String(prn || '').trim();
    if (!cleanPrn) return false;

    const patient = (data.patients || []).find(
      p => p.prn && String(p.prn).trim().toLowerCase() === cleanPrn.toLowerCase()
    );
    if (!patient) return false;

    const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const formattedEntry = 
`[WhatsApp Follow-Up Review • ${timestamp}]
• Patient WhatsApp Update: "${incomingText}"
• Classical Modalities: ${modalities}
• AI Assistant Response: "${aiReply.replace(/\n+/g, ' ')}"`;

    // Find the latest OPD visit for this patient and append to doctor notes / after case taking
    const visits = (data.visits || []).filter(
      v => v.patientId === patient.id || (v.prn && String(v.prn).trim() === cleanPrn)
    );

    if (visits.length > 0) {
      visits.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
      const latestVisit = visits[0];
      if (!latestVisit.caseHistory) latestVisit.caseHistory = {};
      const existingAfter = latestVisit.caseHistory.afterCaseTaking || '';
      latestVisit.caseHistory.afterCaseTaking = existingAfter 
        ? `${existingAfter}\n\n${formattedEntry}` 
        : formattedEntry;

      const existingDoc = latestVisit.doctorNotes || '';
      latestVisit.doctorNotes = existingDoc 
        ? `${existingDoc}\n\n${formattedEntry}` 
        : formattedEntry;
    } else {
      // If no prior visits, record in patient's notes
      patient.whatsappNotes = patient.whatsappNotes 
        ? `${patient.whatsappNotes}\n\n${formattedEntry}`
        : formattedEntry;
    }

    saveClinicData({ ...data, baseData }, clinicCode);
    console.log(`[WhatsApp Service] ✅ Case record updated with WhatsApp follow-up for PRN ${cleanPrn} in ${clinicCode}`);
    return true;
  } catch (err) {
    console.error(`[WhatsApp Service] Error logging follow-up to case record for ${prn}:`, err);
    return false;
  }
}

/**
 * Searches across all clinics' patients to find a patient matching a phone number.
 */
export function findPatientByPhoneAcrossClinics(phone) {
  const normTarget = normalizePhone(phone);
  if (!normTarget || normTarget.length < 10) return null;

  const clinics = getClinics();
  const candidates = new Map();
  for (const clinic of clinics) {
    if (!clinic.clinicCode) continue;
    const code = clinic.clinicCode.toUpperCase();
    for (const patient of loadClinicDataSync(code).patients || []) {
      if (normalizePhone(patient.phone) === normTarget) candidates.set(`${code}:${patient.id}`, patient);
    }
  }
  if (candidates.size !== 1) return null;

  // Search each clinic tenant file
  for (const clinic of clinics) {
    const code = clinic.clinicCode || 'PEACE';
    const data = loadClinicDataSync(code);
    const matched = (data.patients || []).find(p => normalizePhone(p.phone) === normTarget);
    if (matched) {
      // Find latest remedy prescribed to this patient
      const patientVisits = (data.visits || []).filter(
        v => v.patientId === matched.id || (v.prn && String(v.prn).trim() === String(matched.prn).trim())
      );
      patientVisits.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
      const latestVisit = patientVisits[0];
      let latestRemedy = '';
      if (latestVisit?.prescriptions?.length) {
        latestRemedy = latestVisit.prescriptions.map(p => `${p.medicineName} ${p.potency || ''}`).join(', ');
      }

      return {
        patient: matched,
        clinicCode: code,
        clinicName: clinic.clinicName || 'HomeoOS Clinical Center',
        doctorName: clinic.doctorName || 'Dr. Ekram Qureshi',
        contactPhone: clinic.phone || '+91 96194 33185',
        latestRemedy
      };
    }
  }

  // Not found in existing records
  return null;
}

/**
 * Comprehensive incoming patient message processing pipeline:
 * 1. Identifies patient and clinic.
 * 2. Ingests patient incoming message.
 * 3. Extracts classical homeopathic modalities.
 * 4. Generates personalized AI assistant reply.
 * 5. Dispatches reply via WhatsApp Cloud API.
 * 6. Logs structured summary into the doctor's HomeoOS CRM Case Record.
 */
export async function processIncomingPatientMessage({ fromPhone, incomingText, senderName = 'Patient' }) {
  console.log('[WhatsApp Service] Processing an incoming message.');

  const matchedContext = findPatientByPhoneAcrossClinics(fromPhone);

  if (matchedContext) {
    const { patient, clinicCode, clinicName, doctorName, latestRemedy } = matchedContext;
    if (!allowExternalProcessing(patient, 'whatsapp_communication', 'meta')) return { success: false, skipped: true, reason: 'Patient communication permission is unavailable.' };
    
    // Inviolable Safe Name Formatting
    const cleanPatientName = [patient.title, patient.firstName, patient.middleName, patient.surname]
      .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ') || senderName;

    const modalities = extractModalitiesFromText(incomingText);

    // Save inbound message
    saveClinicWhatsAppMessage(clinicCode, {
      patientPrn: patient.prn || '',
      patientId: patient.id || '',
      patientName: cleanPatientName,
      phone: fromPhone,
      direction: 'inbound',
      senderType: 'patient',
      messageText: incomingText,
      status: 'delivered',
      modalitySummary: modalities
    });

    // Generate AI doctor assistant reply
    const aiReply = await generateAiDoctorReply({
      incomingText,
      patient,
      doctorName,
      clinicName,
      latestRemedy
    });

    // Send AI reply back via WhatsApp
    const sendResult = await sendWhatsAppTextMessage(fromPhone, aiReply);

    // Save outbound AI assistant reply
    saveClinicWhatsAppMessage(clinicCode, {
      patientPrn: patient.prn || '',
      patientId: patient.id || '',
      patientName: cleanPatientName,
      phone: fromPhone,
      direction: 'outbound',
      senderType: 'ai_assistant',
      messageText: aiReply,
      status: sendResult.success ? 'sent' : 'failed',
      metaMessageId: sendResult.data?.messages?.[0]?.id || ''
    });

    // Log structured modalities & update directly into doctor's HomeoOS CRM Case Record
    logFollowupToCaseRecord(clinicCode, patient.prn, cleanPatientName, incomingText, modalities, aiReply);

    return {
      success: true,
      clinicCode,
      patientPrn: patient.prn,
      patientName: cleanPatientName,
      incomingText,
      modalities,
      aiReply,
      sentViaWhatsApp: sendResult.success
    };
  } else {
    return { success: false, skipped: true, reason: 'No unambiguous consented clinic patient matches this number.' };
  }
}

// Bounded LRU/Set idempotency cache to prevent duplicate AI triggers on Meta network retries
const seenWebhookMessageIds = new Set();
const MAX_SEEN_MSG_IDS = 10000;

function isDuplicateWebhookMessage(msgId) {
  if (!msgId) return false;
  if (seenWebhookMessageIds.has(msgId)) return true;
  if (seenWebhookMessageIds.size >= MAX_SEEN_MSG_IDS) {
    const oldest = seenWebhookMessageIds.values().next().value;
    seenWebhookMessageIds.delete(oldest);
  }
  seenWebhookMessageIds.add(msgId);
  return false;
}

/**
 * Handles incoming Meta WhatsApp Webhook payload.
 */
export async function handleIncomingMetaWebhook(body) {
  const entries = body?.entry || [];
  const results = [];

  for (const entry of entries) {
    const changes = entry?.changes || [];
    for (const change of changes) {
      const val = change?.value;
      if (!val || !Array.isArray(val.messages)) continue;

      for (const msg of val.messages) {
        if (msg.type !== 'text' || !msg.text?.body) continue;

        // Message Deduplication
        if (msg.id && isDuplicateWebhookMessage(msg.id)) {
          console.log(`[WhatsApp Webhook] ⏭️ Dropped duplicate webhook message ID: ${msg.id}`);
          continue;
        }

        const fromPhone = msg.from;
        const incomingText = msg.text.body;
        const senderName = val.contacts?.[0]?.profile?.name || 'Patient';

        const proc = await processIncomingPatientMessage({
          fromPhone,
          incomingText,
          senderName
        });
        results.push(proc);
      }
    }
  }

  return results;
}

/**
 * Daily Scheduled 14-Day Automated Health Follow-Up Check-in Engine
 * Finds patients whose latest visit was ~14 days ago or follow-up is scheduled for today.
 */
export async function runDailyFollowupCheck({ clinicCode } = {}) {
  const clinics = getClinics();
  const targetClinics = clinicCode 
    ? clinics.filter(c => c.clinicCode && c.clinicCode.toUpperCase() === clinicCode.toUpperCase())
    : clinics;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const now = Date.now();
  const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
  const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;

  let totalFollowupsSent = 0;
  const dispatchLogs = [];

  for (const clinic of targetClinics) {
    const code = clinic.clinicCode || 'PEACE';
    const data = loadClinicDataSync(code);
    const patients = data.patients || [];
    const visits = data.visits || [];

    // Get messages sent in last 7 days to avoid duplicate followups
    const recentMessages = getClinicWhatsAppMessages(code).filter(
      m => m.direction === 'outbound' && (now - new Date(m.timestamp).getTime()) < 7 * 24 * 60 * 60 * 1000
    );

    for (const patient of patients) {
      if (!patient.phone) continue;

      // Find patient's visits
      const patientVisits = visits.filter(
        v => v.patientId === patient.id || (v.prn && String(v.prn).trim() === String(patient.prn).trim())
      );
      if (patientVisits.length === 0) continue;

      patientVisits.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
      const latestVisit = patientVisits[0];
      if (!latestVisit.date) continue;

      const visitTime = new Date(latestVisit.date).getTime();
      const diffDays = Math.floor((now - visitTime) / (24 * 60 * 60 * 1000));

      // Check if followUpDate matches today OR if visit was 14 days ago
      const isFourteenDays = diffDays >= 14 && diffDays <= 16;
      let isFollowUpDateToday = false;
      if (latestVisit.followUpDate) {
        const fDate = new Date(latestVisit.followUpDate);
        fDate.setHours(0, 0, 0, 0);
        isFollowUpDateToday = Math.abs(fDate.getTime() - today.getTime()) < 24 * 60 * 60 * 1000;
      }

      if (isFourteenDays || isFollowUpDateToday) {
        // Prevent duplicate followup in the last 7 days
        const alreadySent = recentMessages.some(
          m => (m.patientPrn && m.patientPrn === patient.prn) || normalizePhone(m.phone) === normalizePhone(patient.phone)
        );

        if (!alreadySent) {
          console.log(`[WhatsApp Follow-Up Check] Dispatching 14-day check-in to PRN ${patient.prn} (${patient.phone}) in ${code}`);
          const res = await sendFollowupCheckin({
            patient,
            clinicCode: code,
            doctorName: clinic.doctorName,
            clinicName: clinic.clinicName
          });

          if (res.success) {
            totalFollowupsSent++;
            dispatchLogs.push({
              clinicCode: code,
              patientPrn: patient.prn,
              phone: patient.phone,
              daysSinceVisit: diffDays,
              followUpDate: latestVisit.followUpDate || ''
            });
          }
        }
      }
    }
  }

  console.log(`[WhatsApp Service] Follow-up check finished. Dispatched ${totalFollowupsSent} 14-day check-ins.`);
  return {
    success: true,
    totalFollowupsSent,
    dispatchLogs,
    checkedAt: new Date().toISOString()
  };
}

/**
 * Normalizes date string into clean readable human text, e.g. "07 Oct 2026" or "21 Oct 2026 (Wednesday)"
 */
export function formatReadableDate(dateStr, includeDayOfWeek = false) {
  if (!dateStr) return 'As advised by doctor';
  try {
    const clean = String(dateStr).trim();
    const dmyMatch = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    let d;
    if (dmyMatch) {
      d = new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    } else {
      d = new Date(clean);
    }
    if (isNaN(d.getTime())) return clean;
    const day = String(d.getDate()).padStart(2, '0');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[d.getMonth()];
    const year = d.getFullYear();
    const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayName = daysOfWeek[d.getDay()];
    if (includeDayOfWeek) {
      return `${day} ${month} ${year} (${dayName})`;
    }
    return `${day} ${month} ${year}`;
  } catch (e) {
    return String(dateStr);
  }
}

/**
 * Dynamic Clinical Instructions Synthesizer
 * Merges prescription dosage items, custom doctor instructions (from Case Paper), and regimen advice.
 * Falls back to classical homeopathic dietary directions if doctor left them blank.
 */
export function formatConsultationInstructions(visit) {
  if (!visit) return '• Take your medicines as advised on your prescription slip.';
  const lines = [];

  // 1. Prescriptions & dosages
  if (Array.isArray(visit.prescriptions) && visit.prescriptions.length > 0) {
    for (const rx of visit.prescriptions) {
      if (!rx.medicineName) continue;
      const medName = [rx.medicineName, rx.potency].filter(Boolean).map(s => String(s).trim()).join(' ');
      const dose = (rx.dosage || rx.prescription || rx.tips || '').trim();
      if (dose) {
        lines.push(`• ${medName}: ${dose}`);
      } else {
        lines.push(`• ${medName}`);
      }
    }
  }

  // 2. Custom directions from caseHistory.instructionsToFollow
  const customInstructions = (visit.caseHistory?.instructionsToFollow || '').trim();
  if (customInstructions) {
    const customLines = customInstructions.split('\n').map(l => l.trim()).filter(Boolean);
    for (const cl of customLines) {
      const cleanCl = cl.startsWith('•') || cl.startsWith('-') ? cl.replace(/^[•-]\s*/, '').trim() : cl;
      lines.push(`• ${cleanCl}`);
    }
  }

  // 3. Dietary / Investigation advice
  const dietAdvised = (visit.caseHistory?.investigationDietAdvised || '').trim();
  if (dietAdvised && dietAdvised !== '-') {
    lines.push(`• Diet / Regimen: ${dietAdvised}`);
  }

  // 4. Fallback if empty (Inviolable classical dietary precautions)
  if (lines.length === 0) {
    lines.push('• Maintain a 20–30 min gap before/after meals, tea, or coffee.');
    lines.push('• Avoid raw camphor, strong mint, or raw garlic during the course.');
    lines.push('• Take medicines dry on a clean tongue as directed on your prescription slip.');
  }

  return lines.join('\n');
}

/**
 * Sends a Post-Consultation Summary message via WhatsApp
 */
export async function sendConsultationSummary({
  visit,
  patient,
  clinicCode = 'PEACE',
  doctorName,
  clinicName,
  website,
  contactPhone
}) {
  const stored = loadClinicDataSync(clinicCode).patients.find(p => p.id === patient?.id);
  if (!allowExternalProcessing(stored, 'whatsapp_communication', 'meta')) return { success: false, skipped: true, reason: 'Patient communication permission is unavailable.' };
  patient = stored;
  if (!patient || !patient.phone) {
    console.warn('[WhatsApp Service] Cannot send consultation summary: missing patient phone', { prn: patient?.prn });
    return { success: false, reason: 'Patient phone number is missing' };
  }

  // Inviolable Safe Name Formatting
  const patientName = [patient.title, patient.firstName, patient.middleName, patient.surname]
    .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ') || 'Valued Patient';

  const clinics = getClinics();
  const currentClinic = clinics.find(c => c.clinicCode && c.clinicCode.toUpperCase() === (clinicCode || 'PEACE').toUpperCase());
  const resolvedClinicName = clinicName || currentClinic?.clinicName || 'HomeoOS Clinical Center';
  const rawDoc = doctorName || currentClinic?.doctorName || 'Dr. Ekram Qureshi';
  const resolvedDoctorName = /^dr\.?\s+/i.test(rawDoc) ? rawDoc : `Dr. ${rawDoc}`;
  const resolvedContact = contactPhone || currentClinic?.phone || '+91 96194 33185';
  const resolvedWebsite = website || currentClinic?.website || '';

  const prn = patient.prn || visit?.prn || 'Registered';
  const consultDate = formatReadableDate(visit?.date || new Date().toISOString().slice(0, 10), false);
  const followUpDate = visit?.followUpDate ? formatReadableDate(visit.followUpDate, true) : 'As advised by doctor';
  const instructions = formatConsultationInstructions(visit);

  const websiteSection = resolvedWebsite ? `🌐 *Clinic Website:* ${resolvedWebsite}\n` : '';

  const messageText = 
`🌿 *${resolvedClinicName}*
*${resolvedDoctorName}*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Namaste *${patientName}* ji,

Thank you for consulting with us today! Here is your visit summary:

📋 *Patient ID (PRN):* ${prn}
📅 *Consultation Date:* ${consultDate}
🗓️ *Next Follow-Up Date:* ${followUpDate}

💊 *Key Directions & Instructions:*
${instructions}

${websiteSection}📍 *Clinic Helpline:* ${resolvedContact}

For any queries or assistance, you can reply directly to this WhatsApp.
Wishing you gentle & rapid healing! 🌿`;

  const sendResult = await sendWhatsAppTextMessage(patient.phone, messageText);

  // Record in clinic WhatsApp desk
  saveClinicWhatsAppMessage(clinicCode, {
    patientPrn: prn,
    patientId: patient.id || visit?.patientId || '',
    patientName,
    phone: patient.phone,
    direction: 'outbound',
    senderType: 'system',
    messageText,
    status: sendResult.success ? 'sent' : 'failed',
    metaMessageId: sendResult.data?.messages?.[0]?.id || ''
  });

  return { success: sendResult.success, sendResult, messageText };
}

const SUMMARY_QUEUE_FILE = path.join(WA_DIR, 'summary_queue.json');

// In-memory queue map: key is `${clinicCode.toUpperCase()}:${prn || visitId}`
const consultationSummaryQueue = new Map();

/**
 * Persists active summary queue items to disk for container restart resilience
 */
function persistSummaryQueueToDisk() {
  try {
    ensureWhatsAppDir();
    const serializable = [];
    for (const [key, item] of consultationSummaryQueue.entries()) {
      serializable.push({
        queueKey: key,
        scheduledFor: item.scheduledFor,
        clinicCode: item.clinicCode,
        patientPrn: item.patientPrn,
        patientPhone: item.patientPhone,
        patientName: item.patientName,
        doctorName: item.doctorName,
        clinicName: item.clinicName,
        website: item.website,
        contactPhone: item.contactPhone,
        visit: item.visit,
        patient: item.patient
      });
    }
    fs.writeFileSync(SUMMARY_QUEUE_FILE, JSON.stringify(serializable, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[WhatsApp Queue Disk] Notice persisting summary queue:', err.message);
  }
}

/**
 * Reads persisted queue from disk
 */
function loadPersistedSummaryQueueFromDisk() {
  try {
    ensureWhatsAppDir();
    if (!fs.existsSync(SUMMARY_QUEUE_FILE)) return [];
    const raw = fs.readFileSync(SUMMARY_QUEUE_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[WhatsApp Queue Disk] Notice reading summary queue:', err.message);
    return [];
  }
}

/**
 * Recovers pending consultation summaries across container restarts
 */
export function initWhatsAppSummaryQueueRecovery() {
  try {
    const persisted = loadPersistedSummaryQueueFromDisk();
    if (persisted.length === 0) return;

    console.log(`[WhatsApp Queue Recovery] 🔄 Found ${persisted.length} persisted consultation summary job(s). Resuming...`);
    const now = Date.now();

    for (const job of persisted) {
      const queueKey = job.queueKey;
      const remainingMs = Math.max(0, job.scheduledFor - now);

      if (remainingMs === 0) {
        console.log(`[WhatsApp Queue Recovery] ⚡ Overdue job found for ${queueKey}. Dispatching now.`);
        setTimeout(async () => {
          try {
            consultationSummaryQueue.delete(queueKey);
            persistSummaryQueueToDisk();
            await sendConsultationSummary({
              visit: job.visit,
              patient: job.patient,
              clinicCode: job.clinicCode,
              doctorName: job.doctorName,
              clinicName: job.clinicName,
              website: job.website,
              contactPhone: job.contactPhone
            });
          } catch (e) {
            console.error(`[WhatsApp Queue Recovery] Error dispatching overdue job for ${queueKey}:`, e.message);
          }
        }, 1500).unref?.();
      } else {
        console.log(`[WhatsApp Queue Recovery] ⏳ Re-arming timer for ${queueKey} (remaining: ${Math.round(remainingMs / 1000)}s).`);
        const timer = setTimeout(async () => {
          try {
            consultationSummaryQueue.delete(queueKey);
            persistSummaryQueueToDisk();
            await sendConsultationSummary({
              visit: job.visit,
              patient: job.patient,
              clinicCode: job.clinicCode,
              doctorName: job.doctorName,
              clinicName: job.clinicName,
              website: job.website,
              contactPhone: job.contactPhone
            });
          } catch (e) {
            console.error(`[WhatsApp Queue Recovery] Error dispatching scheduled job for ${queueKey}:`, e.message);
          }
        }, remainingMs);
        timer.unref?.();

        consultationSummaryQueue.set(queueKey, {
          timer,
          scheduledFor: job.scheduledFor,
          queueKey,
          clinicCode: job.clinicCode,
          patientPrn: job.patientPrn,
          patientPhone: job.patientPhone,
          patientName: job.patientName,
          doctorName: job.doctorName,
          clinicName: job.clinicName,
          website: job.website,
          contactPhone: job.contactPhone,
          visit: job.visit,
          patient: job.patient
        });
      }
    }
  } catch (recoverErr) {
    console.warn('[WhatsApp Queue Recovery] Init notice:', recoverErr.message);
  }
}

// Auto-run queue recovery on module initialization
try {
  initWhatsAppSummaryQueueRecovery();
} catch (_) {}

/**
 * AUTOMATION #1: Schedules a consultation summary message to be sent after delayMs (default 5 mins = 300,000ms).
 * Grace Period Feature: If doctor re-saves within 5 minutes, previous timer resets with updated notes.
 */
export function scheduleConsultationSummaryQueue({
  visit,
  patient,
  clinicCode = 'PEACE',
  delayMs = 300000, // 5 minutes default
  doctorName,
  clinicName,
  website,
  contactPhone
}) {
  const stored = loadClinicDataSync(clinicCode).patients.find(p => p.id === patient?.id);
  if (!allowExternalProcessing(stored, 'whatsapp_communication', 'meta')) return { success: false, skipped: true, reason: 'Patient communication permission is unavailable.' };
  patient = stored;
  if (!patient || !patient.phone) {
    return { success: false, reason: 'Patient phone number is missing' };
  }

  const code = (clinicCode || 'PEACE').toUpperCase();
  const visitKey = visit?.id || patient.prn || patient.id || 'visit';
  const queueKey = `${code}:${visitKey}`;

  // If already queued within 5 minutes, cancel previous timer and reset
  if (consultationSummaryQueue.has(queueKey)) {
    const existing = consultationSummaryQueue.get(queueKey);
    clearTimeout(existing.timer);
    console.log(`[WhatsApp Queue] ⏱️ Resetting 5-min timer for ${queueKey} (doctor re-saved consultation)`);
  } else {
    console.log(`[WhatsApp Queue] ⏳ Queued consultation summary for ${queueKey} (delay: ${Math.round(delayMs / 1000)}s)`);
  }

  const scheduledFor = Date.now() + delayMs;
  const timer = setTimeout(async () => {
    try {
      consultationSummaryQueue.delete(queueKey);
      persistSummaryQueueToDisk();
      console.log(`[WhatsApp Queue] 🚀 5-min timer expired. Dispatching consultation summary for ${queueKey}`);
      
      const res = await sendConsultationSummary({
        visit,
        patient,
        clinicCode: code,
        doctorName,
        clinicName,
        website,
        contactPhone
      });

      // Update visit with summarySentAt
      try {
        const data = loadClinicDataSync(code);
        const baseData = structuredClone(data);
        const v = (data.visits || []).find(item => 
          item.id === visit?.id || 
          (item.prn && visit?.prn && String(item.prn).trim() === String(visit.prn).trim() && item.date === visit.date)
        );
        if (v) {
          v.summarySentAt = new Date().toISOString();
          saveClinicData({ ...data, baseData }, code);
        }
      } catch (saveErr) {
        console.warn('[WhatsApp Queue] Notice updating summarySentAt on visit:', saveErr.message);
      }
    } catch (err) {
      console.error(`[WhatsApp Queue] Error dispatching scheduled summary for ${queueKey}:`, err);
    }
  }, delayMs);
  timer.unref?.();

  // Inviolable Safe Name Formatting
  const patientName = [patient.title, patient.firstName, patient.middleName, patient.surname]
    .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ') || 'Patient';

  consultationSummaryQueue.set(queueKey, {
    timer,
    scheduledFor,
    queueKey,
    clinicCode: code,
    patientPrn: patient.prn,
    patientPhone: patient.phone,
    patientName,
    doctorName,
    clinicName,
    website,
    contactPhone,
    visitId: visit?.id,
    visit,
    patient
  });

  persistSummaryQueueToDisk();

  return {
    success: true,
    queueKey,
    scheduledFor: new Date(scheduledFor).toISOString(),
    delaySeconds: Math.round(delayMs / 1000)
  };
}

/**
 * Cancels a queued consultation summary
 */
export function cancelConsultationSummaryQueue(clinicCode, identifier) {
  const code = (clinicCode || 'PEACE').toUpperCase();
  const queueKey = identifier.includes(':') ? identifier : `${code}:${identifier}`;
  
  if (consultationSummaryQueue.has(queueKey)) {
    const item = consultationSummaryQueue.get(queueKey);
    clearTimeout(item.timer);
    consultationSummaryQueue.delete(queueKey);
    persistSummaryQueueToDisk();
    console.log(`[WhatsApp Queue] 🛑 Cancelled consultation summary for ${queueKey}`);
    return { success: true, cancelled: true, queueKey };
  }
  return { success: false, notFound: true, queueKey };
}

/**
 * Returns list of currently queued summaries for a clinic
 */
export function getQueuedConsultationSummaries(clinicCode) {
  const code = clinicCode ? clinicCode.toUpperCase() : null;
  const list = [];
  for (const [key, item] of consultationSummaryQueue.entries()) {
    if (!code || item.clinicCode === code) {
      list.push({
        queueKey: key,
        clinicCode: item.clinicCode,
        patientPrn: item.patientPrn,
        patientName: item.patientName,
        patientPhone: item.patientPhone,
        visitId: item.visitId,
        scheduledFor: new Date(item.scheduledFor).toISOString(),
        remainingSeconds: Math.max(0, Math.round((item.scheduledFor - Date.now()) / 1000))
      });
    }
  }
  return list;
}

/**
 * AUTOMATION #2: +2 Days Missed Follow-up Sweet Check-in Scanner
 * Scans for visits where followUpDate was exactly 2 days ago and patient has not returned.
 */
export async function scanAndSendMissedFollowups(clinicCode) {
  const clinics = getClinics();
  const targetClinics = clinicCode
    ? clinics.filter(c => c.clinicCode && c.clinicCode.toUpperCase() === clinicCode.toUpperCase())
    : clinics;

  // Calculate target date = Today - 2 days (in YYYY-MM-DD)
  const now = new Date();
  const targetDateObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2);
  const targetYear = targetDateObj.getFullYear();
  const targetMonth = String(targetDateObj.getMonth() + 1).padStart(2, '0');
  const targetDay = String(targetDateObj.getDate()).padStart(2, '0');
  const targetDateStr = `${targetYear}-${targetMonth}-${targetDay}`;

  console.log(`[WhatsApp Missed Follow-up] 🔍 Scanning visits with followUpDate === ${targetDateStr} (2 days overdue)`);

  let totalSent = 0;
  let totalSkipped = 0;
  const dispatchLogs = [];

  for (const clinic of targetClinics) {
    const code = clinic.clinicCode || 'PEACE';
    const data = loadClinicDataSync(code);
    const baseData = structuredClone(data);
    const visits = data.visits || [];
    const patients = data.patients || [];

    const resolvedClinicName = clinic.clinicName || 'HomeoOS Clinical Center';
    const rawDoc = clinic.doctorName || 'Dr. Ekram Qureshi';
    const resolvedDoctorName = /^dr\.?\s+/i.test(rawDoc) ? rawDoc : `Dr. ${rawDoc}`;
    const resolvedContact = clinic.phone || '+91 96194 33185';
    const resolvedWebsite = clinic.website || '';
    const websiteLine = resolvedWebsite ? `🌐 *Clinic Website:* ${resolvedWebsite}` : '';

    let clinicDataModified = false;

    for (const v of visits) {
      if (!v.followUpDate) continue;
      
      // Normalize visit followUpDate to YYYY-MM-DD
      const vFollowUp = String(v.followUpDate).trim().slice(0, 10);
      if (vFollowUp !== targetDateStr) continue;

      // Check if already sent or skipped
      if (v.missedFollowupSent) continue;

      const cleanPrn = v.prn ? String(v.prn).trim().toUpperCase() : '';
      const patId = v.patientId;

      const patient = patients.find(p => 
        (patId && p.id === patId) || 
        (cleanPrn && p.prn && String(p.prn).trim().toUpperCase() === cleanPrn)
      );

      if (!patient || !patient.phone) continue;
      if (!allowExternalProcessing(patient, 'whatsapp_communication', 'meta')) continue;

      // Check all visits for this patient to see if they revisited on or after followUpDate
      const allPatientVisits = visits.filter(other => 
        (patId && other.patientId === patId) || 
        (cleanPrn && other.prn && String(other.prn).trim().toUpperCase() === cleanPrn)
      );

      const hasRevisited = allPatientVisits.some(other => {
        if (!other.date || other.id === v.id) return false;
        const otherDateStr = String(other.date).trim().slice(0, 10);
        return otherDateStr >= targetDateStr;
      });

      if (hasRevisited) {
        // Patient has already visited the clinic on or after scheduled date
        console.log(`[WhatsApp Missed Follow-up] ⏭️ Skipping PRN ${patient.prn} - patient revisited clinic.`);
        v.missedFollowupSent = 'skipped_revisited';
        clinicDataModified = true;
        totalSkipped++;
        continue;
      }

      // Safe Name Formatting (Inviolable)
      const patientName = [patient.title, patient.firstName, patient.middleName, patient.surname]
        .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ') || 'Valued Patient';

      const readableDate = formatReadableDate(v.followUpDate, false);

      const text = 
`🌿 *${resolvedClinicName}*
*${resolvedDoctorName}*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Namaste *${patientName}* ji,

We noticed that your scheduled follow-up with *${resolvedDoctorName}* was on *${readableDate}*, and you couldn't visit the clinic.

We hope you are feeling well and that your symptoms are improving! 🙏

In classical homeopathy, reviewing your remedy response after the medicine course is very important to ensure long-term cure.

Would you like to reschedule your consultation or share a quick update on your health? You can reply directly to this WhatsApp or call our desk at ${resolvedContact}.

${websiteLine ? websiteLine + '\n' : ''}Take care & stay healthy! 🌿`;

      console.log('[WhatsApp Missed Follow-up] Dispatching an approved check-in.');
      const sendResult = await sendWhatsAppTextMessage(patient.phone, text);

      saveClinicWhatsAppMessage(code, {
        patientPrn: patient.prn || '',
        patientId: patient.id || '',
        patientName,
        phone: patient.phone,
        direction: 'outbound',
        senderType: 'system',
        messageText: text,
        status: sendResult.success ? 'sent' : 'failed',
        metaMessageId: sendResult.data?.messages?.[0]?.id || ''
      });

      v.missedFollowupSent = true;
      v.missedFollowupSentAt = new Date().toISOString();
      clinicDataModified = true;
      totalSent++;

      dispatchLogs.push({
        clinicCode: code,
        patientPrn: patient.prn,
        phone: patient.phone,
        followUpDate: v.followUpDate,
        success: sendResult.success
      });
    }

    if (clinicDataModified) {
      saveClinicData({ ...data, baseData }, code);
    }
  }

  console.log(`[WhatsApp Missed Follow-up] ✅ Scan finished. Sent: ${totalSent}, Skipped: ${totalSkipped}`);
  return {
    success: true,
    targetDate: targetDateStr,
    totalSent,
    totalSkipped,
    dispatchLogs,
    scannedAt: new Date().toISOString()
  };
}

let missedFollowupInterval = null;

/**
 * Initializes background hourly scanner checking for missed follow-ups once daily around 10:00 AM
 */
export function initDailyMissedFollowupScheduler() {
  if (missedFollowupInterval) return;
  let lastScanDate = '';
  // Check every hour
  missedFollowupInterval = setInterval(() => {
    try {
      const now = new Date();
      const todayStr = now.toISOString().slice(0, 10);
      const hour = now.getHours();
      // Run once per day around 10:00 AM clinic time (10 <= hour < 20)
      if (hour >= 10 && lastScanDate !== todayStr) {
        lastScanDate = todayStr;
        console.log(`[WhatsApp Cron] ⏰ Triggering daily missed follow-up scanner for ${todayStr}...`);
        scanAndSendMissedFollowups().catch(err => {
          console.error('[WhatsApp Cron] Error during scheduled scan:', err);
        });
      }
    } catch (e) {
      console.warn('[WhatsApp Cron] Scheduler check error:', e);
    }
  }, 60 * 60 * 1000);
  missedFollowupInterval.unref?.();
}

// Start scheduler on service startup
initDailyMissedFollowupScheduler();

