import { apiFetch } from './apiClient';
import { WhatsAppMessage, WhatsAppThread, Patient, OpdVisit } from '../types';

export function formatSafeName(
  title?: string, 
  firstName?: string, 
  middleName?: string, 
  surname?: string
): string {
  return [title, firstName, middleName, surname]
    .filter(Boolean)
    .map(s => String(s).trim())
    .filter(Boolean)
    .join(' ');
}

export async function fetchWhatsAppConfig(): Promise<{
  success: boolean;
  phoneNumberId?: string;
  wabaId?: string;
  isConfigured?: boolean;
  verifyToken?: string;
}> {
  try {
    const res = await apiFetch('/api/whatsapp/config');
    return await res.json();
  } catch (err: any) {
    return { success: false };
  }
}

export async function fetchWhatsAppMessages(
  clinicCode: string, 
  params?: { prn?: string; phone?: string; token?: string }
): Promise<WhatsAppMessage[]> {
  try {
    const query = new URLSearchParams();
    if (clinicCode) query.set('clinicCode', clinicCode);
    if (params?.prn) query.set('prn', params.prn);
    if (params?.phone) query.set('phone', params.phone);

    const headers: Record<string, string> = {
      'X-Clinic-Code': clinicCode
    };
    if (params?.token) {
      headers['Authorization'] = `Bearer ${params.token}`;
    }

    const res = await apiFetch(`/api/whatsapp/messages?${query.toString()}`, { headers });
    const data = await res.json();
    return data.success && Array.isArray(data.messages) ? data.messages : [];
  } catch (err) {
    console.error('[WhatsApp Service Client] Failed to fetch messages:', err);
    return [];
  }
}

export async function fetchWhatsAppThreads(
  clinicCode: string, 
  token?: string
): Promise<WhatsAppThread[]> {
  try {
    const headers: Record<string, string> = {
      'X-Clinic-Code': clinicCode
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await apiFetch(`/api/whatsapp/threads?clinicCode=${encodeURIComponent(clinicCode)}`, { headers });
    const data = await res.json();
    return data.success && Array.isArray(data.threads) ? data.threads : [];
  } catch (err) {
    console.error('[WhatsApp Service Client] Failed to fetch threads:', err);
    return [];
  }
}

export async function sendWhatsAppMessage(params: {
  clinicCode: string;
  toPhone: string;
  messageText: string;
  prn?: string;
  patientId?: string;
  patientName?: string;
  token?: string;
}): Promise<{ success: boolean; message?: WhatsAppMessage; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Clinic-Code': params.clinicCode
    };
    if (params.token) {
      headers['Authorization'] = `Bearer ${params.token}`;
    }

    const res = await apiFetch('/api/whatsapp/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function sendPatientWelcome(params: {
  clinicCode: string;
  patient: Patient;
  doctorName?: string;
  clinicName?: string;
  contactPhone?: string;
  token?: string;
}): Promise<{ success: boolean; result?: any; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Clinic-Code': params.clinicCode
    };
    if (params.token) {
      headers['Authorization'] = `Bearer ${params.token}`;
    }

    const res = await apiFetch('/api/whatsapp/send-welcome', {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function sendPatientFollowup(params: {
  clinicCode: string;
  patient: Patient;
  doctorName?: string;
  clinicName?: string;
  token?: string;
}): Promise<{ success: boolean; result?: any; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Clinic-Code': params.clinicCode
    };
    if (params.token) {
      headers['Authorization'] = `Bearer ${params.token}`;
    }

    const res = await apiFetch('/api/whatsapp/send-followup', {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function runBatchFollowups(clinicCode: string, token?: string): Promise<{
  success: boolean;
  report?: {
    totalFollowupsSent: number;
    dispatchLogs: any[];
    checkedAt: string;
  };
  error?: string;
}> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Clinic-Code': clinicCode
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await apiFetch(`/api/whatsapp/run-followups?clinicCode=${encodeURIComponent(clinicCode)}`, {
      method: 'POST',
      headers
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function simulateIncomingPatientMessage(params: {
  fromPhone: string;
  messageText: string;
  senderName?: string;
}): Promise<{
  success: boolean;
  clinicCode?: string;
  patientPrn?: string;
  patientName?: string;
  modalities?: string;
  aiReply?: string;
  sentViaWhatsApp?: boolean;
  error?: string;
}> {
  try {
    const res = await apiFetch('/api/whatsapp/simulate-incoming', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * AUTOMATION #1: Schedules a post-consultation summary message to patient via WhatsApp with 5-minute queue delay.
 * Allows doctor to edit/re-save within 5 minutes without duplicate message sends.
 */
export async function scheduleConsultationSummary(params: {
  clinicCode: string;
  visit: OpdVisit;
  patient: Patient;
  delayMs?: number;
  doctorName?: string;
  clinicName?: string;
  website?: string;
  contactPhone?: string;
  token?: string;
}): Promise<{
  success: boolean;
  queueKey?: string;
  scheduledFor?: string;
  delaySeconds?: number;
  error?: string;
}> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Clinic-Code': params.clinicCode
    };
    if (params.token) {
      headers['Authorization'] = `Bearer ${params.token}`;
    }

    const res = await apiFetch('/api/whatsapp/schedule-summary', {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Cancels a queued consultation summary
 */
export async function cancelConsultationSummary(params: {
  clinicCode: string;
  identifier: string;
  token?: string;
}): Promise<{ success: boolean; cancelled?: boolean; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Clinic-Code': params.clinicCode
    };
    if (params.token) {
      headers['Authorization'] = `Bearer ${params.token}`;
    }

    const res = await apiFetch('/api/whatsapp/cancel-summary', {
      method: 'POST',
      headers,
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Fetches queued summaries for current clinic
 */
export async function fetchScheduledSummaries(
  clinicCode: string,
  token?: string
): Promise<{ success: boolean; summaries: any[]; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'X-Clinic-Code': clinicCode
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await apiFetch(`/api/whatsapp/scheduled-summaries?clinicCode=${encodeURIComponent(clinicCode)}`, { headers });
    return await res.json();
  } catch (err: any) {
    return { success: false, summaries: [], error: err.message };
  }
}

/**
 * AUTOMATION #2: Triggers the Missed Follow-up Scanner (+2 Days Overdue)
 */
export async function triggerMissedFollowupScanner(
  clinicCode?: string,
  token?: string
): Promise<{ success: boolean; report?: any; error?: string }> {
  try {
    const query = clinicCode ? `?clinicCode=${encodeURIComponent(clinicCode)}` : '';
    const headers: Record<string, string> = {};
    if (clinicCode) headers['X-Clinic-Code'] = clinicCode;
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await apiFetch(`/api/whatsapp/run-missed-followups${query}`, {
      method: 'POST',
      headers
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

