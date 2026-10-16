import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { 
  WhatsAppMessage, 
  WhatsAppThread, 
  Patient 
} from '../types';
import { 
  fetchWhatsAppConfig, 
  fetchWhatsAppMessages, 
  fetchWhatsAppThreads, 
  sendWhatsAppMessage, 
  sendPatientWelcome, 
  sendPatientFollowup, 
  runBatchFollowups, 
  simulateIncomingPatientMessage,
  formatSafeName
} from '../services/whatsappService';
import { 
  MessageSquare, 
  Send, 
  Bot, 
  Sparkles, 
  RefreshCw, 
  X, 
  Check, 
  CheckCheck, 
  Search, 
  User, 
  Calendar, 
  Pill, 
  FileText, 
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  AlertCircle,
  Play,
  Copy,
  Plus
} from 'lucide-react';

interface WhatsAppDeskModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetPatient?: Patient | null;
}

export const WhatsAppDeskModal: React.FC<WhatsAppDeskModalProps> = ({
  isOpen,
  onClose,
  targetPatient
}) => {
  const { 
    patients, 
    visits, 
    currentVisit, 
    updateCurrentVisitCaseHistory, 
    updateCurrentVisit 
  } = useClinic();
  const { user } = useAuth();
  const activeClinicCode = user?.clinicCode || 'PEACE';

  const [threads, setThreads] = useState<WhatsAppThread[]>([]);
  const [selectedThreadKey, setSelectedThreadKey] = useState<string>('');
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isLoadingThreads, setIsLoadingThreads] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [customText, setCustomText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationPrompt, setSimulationPrompt] = useState(
    'Namaste doctor, dawa lene ke baad subah gala sukh jata hai aur thanda pani peene ki iccha hoti hai.'
  );
  const [isRunningFollowups, setIsRunningFollowups] = useState(false);
  const [notification, setNotification] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'chat' | 'simulate' | 'config'>('chat');
  const [configStatus, setConfigStatus] = useState<{
    phoneNumberId?: string;
    wabaId?: string;
    isConfigured?: boolean;
    verifyToken?: string;
  }>({});

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll messages
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Load config & threads on open
  useEffect(() => {
    if (!isOpen) return;

    fetchWhatsAppConfig().then(cfg => {
      setConfigStatus(cfg);
    });

    loadThreads();
  }, [isOpen, activeClinicCode]);

  // Handle targetPatient override if modal opened for specific patient
  useEffect(() => {
    if (!isOpen) return;
    if (targetPatient) {
      const match = threads.find(
        t => (t.patientPrn && t.patientPrn === targetPatient.prn) ||
             (targetPatient.phone && t.phone.endsWith(targetPatient.phone.replace(/[^0-9]/g, '').slice(-10)))
      );
      if (match) {
        setSelectedThreadKey(match.threadId);
      } else {
        // Create virtual selected thread key for this patient
        const virtualKey = `prn-${targetPatient.prn}`;
        setSelectedThreadKey(virtualKey);
      }
    } else if (threads.length > 0 && !selectedThreadKey) {
      setSelectedThreadKey(threads[0].threadId);
    }
  }, [isOpen, targetPatient, threads]);

  // Load messages when selected thread changes
  useEffect(() => {
    if (!selectedThreadKey) return;
    loadMessagesForActiveThread();
  }, [selectedThreadKey, activeClinicCode]);

  // Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const loadThreads = async () => {
    setIsLoadingThreads(true);
    const loaded = await fetchWhatsAppThreads(activeClinicCode, user?.token);
    setThreads(loaded);
    setIsLoadingThreads(false);
  };

  const loadMessagesForActiveThread = async () => {
    if (!selectedThreadKey) return;
    setIsLoadingMessages(true);

    const activeThread = threads.find(t => t.threadId === selectedThreadKey);
    const prn = activeThread?.patientPrn || (selectedThreadKey.startsWith('prn-') ? selectedThreadKey.replace('prn-', '') : undefined);
    const phone = activeThread?.phone || (selectedThreadKey.startsWith('phone-') ? selectedThreadKey.replace('phone-', '') : undefined);

    const loaded = await fetchWhatsAppMessages(activeClinicCode, {
      prn,
      phone,
      token: user?.token
    });
    setMessages(loaded);
    setIsLoadingMessages(false);
  };

  // Resolve currently active patient object
  const activeThread = threads.find(t => t.threadId === selectedThreadKey);
  const activePrn = activeThread?.patientPrn || (selectedThreadKey.startsWith('prn-') ? selectedThreadKey.replace('prn-', '') : '');
  const activePatient = patients.find(p => p.prn && String(p.prn).trim() === String(activePrn).trim()) || targetPatient;

  const activePatientName = activePatient
    ? formatSafeName(activePatient.title, activePatient.firstName, activePatient.middleName, activePatient.surname)
    : (activeThread?.patientName || 'Patient');

  const activePhone = activePatient?.phone || activeThread?.phone || '';

  const handleSendMessage = async () => {
    if (!customText.trim() || !activePhone) return;
    setIsSending(true);

    const res = await sendWhatsAppMessage({
      clinicCode: activeClinicCode,
      toPhone: activePhone,
      messageText: customText.trim(),
      prn: activePatient?.prn,
      patientId: activePatient?.id,
      patientName: activePatientName,
      token: user?.token
    });

    setIsSending(false);
    if (res.success && res.message) {
      setMessages(prev => [...prev, res.message!]);
      setCustomText('');
      loadThreads();
    } else {
      setNotification({
        type: 'error',
        text: res.error || 'Failed to send WhatsApp message'
      });
    }
  };

  const handleSendWelcome = async () => {
    if (!activePatient) {
      setNotification({ type: 'error', text: 'Select a registered patient first' });
      return;
    }
    setIsSending(true);
    const res = await sendPatientWelcome({
      clinicCode: activeClinicCode,
      patient: activePatient,
      doctorName: user?.doctorName || user?.name,
      clinicName: user?.clinicName,
      token: user?.token
    });
    setIsSending(false);
    if (res.success) {
      setNotification({ type: 'success', text: `Welcome text sent to ${activePatientName}` });
      loadMessagesForActiveThread();
      loadThreads();
    } else {
      setNotification({ type: 'error', text: res.error || 'Failed to dispatch welcome text' });
    }
  };

  const handleSend14DayFollowup = async () => {
    if (!activePatient) {
      setNotification({ type: 'error', text: 'Select a registered patient first' });
      return;
    }
    setIsSending(true);
    const res = await sendPatientFollowup({
      clinicCode: activeClinicCode,
      patient: activePatient,
      doctorName: user?.doctorName || user?.name,
      clinicName: user?.clinicName,
      token: user?.token
    });
    setIsSending(false);
    if (res.success) {
      setNotification({ type: 'success', text: `14-day health follow-up sent to ${activePatientName}` });
      loadMessagesForActiveThread();
      loadThreads();
    } else {
      setNotification({ type: 'error', text: res.error || 'Failed to dispatch follow-up' });
    }
  };

  const handleSendPrescriptionSummary = () => {
    if (!currentVisit || !currentVisit.prescriptions || currentVisit.prescriptions.length === 0) {
      setNotification({ type: 'info', text: 'No active prescriptions recorded in current consultation' });
      return;
    }

    const rxItems = currentVisit.prescriptions.map((rx, idx) => 
      `${idx + 1}. *${rx.medicineName}* (${rx.potency || '30C'})\n   Dosage: ${rx.prescription || '4 pills twice daily'}\n   Instructions: ${rx.tips || 'Dry on tongue'}`
    ).join('\n\n');

    const draft = 
`🌿 *${user?.clinicName || 'HomeoOS Clinical Center'}*
*Prescription for ${activePatientName} (PRN: ${activePatient?.prn})*
━━━━━━━━━━━━━━━━━━━━
${rxItems}

⚠️ *Precautions:* Avoid raw onion, garlic, coffee, and strong camphor.
For any queries, reply to this WhatsApp.`;

    setCustomText(draft);
  };

  const handleRunBatchFollowups = async () => {
    setIsRunningFollowups(true);
    setNotification(null);
    const res = await runBatchFollowups(activeClinicCode, user?.token);
    setIsRunningFollowups(false);
    if (res.success && res.report) {
      setNotification({
        type: 'success',
        text: `Checked clinical records. Successfully dispatched ${res.report.totalFollowupsSent} 14-day follow-up messages!`
      });
      loadThreads();
    } else {
      setNotification({
        type: 'error',
        text: res.error || 'Error running automated follow-up check'
      });
    }
  };

  const handleSimulateInbound = async () => {
    if (!simulationPrompt.trim() || !activePhone) {
      setNotification({ type: 'error', text: 'Enter simulated message and ensure phone number is set' });
      return;
    }
    setIsSimulating(true);
    setNotification(null);

    const res = await simulateIncomingPatientMessage({
      fromPhone: activePhone,
      messageText: simulationPrompt.trim(),
      senderName: activePatientName
    });

    setIsSimulating(false);
    if (res.success) {
      setNotification({
        type: 'success',
        text: `AI Assistant generated reply & extracted classical modalities!`
      });
      loadMessagesForActiveThread();
      loadThreads();
      setActiveTab('chat');
    } else {
      setNotification({
        type: 'error',
        text: res.error || 'Failed to simulate incoming message'
      });
    }
  };

  const handleInsertModalitiesToCasePaper = (modalityText: string, messageBody: string) => {
    if (!currentVisit) {
      setNotification({ type: 'info', text: 'Open a consultation in Case Paper to insert modalities' });
      return;
    }

    const timestamp = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const noteEntry = `[WhatsApp Modality Update • ${timestamp}]\nPatient: "${messageBody}"\nModalities: ${modalityText}`;

    const existingAfter = currentVisit.caseHistory?.afterCaseTaking || '';
    const updatedAfter = existingAfter ? `${existingAfter}\n\n${noteEntry}` : noteEntry;

    updateCurrentVisitCaseHistory({
      afterCaseTaking: updatedAfter
    });

    setNotification({
      type: 'success',
      text: 'Successfully inserted WhatsApp modalities into Case Paper notes!'
    });
  };

  // Filter threads by search query
  const filteredThreads = threads.filter(t => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      t.patientName.toLowerCase().includes(q) ||
      t.patientPrn.toLowerCase().includes(q) ||
      t.phone.includes(q) ||
      t.lastMessage.toLowerCase().includes(q)
    );
  });

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="w-full max-w-5xl h-[92dvh] max-h-[820px] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden text-slate-900 dark:text-slate-100"
        role="dialog"
        aria-modal="true"
      >
        {/* Top Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-emerald-800 via-teal-800 to-teal-900 text-white flex items-start justify-between gap-2 shrink-0 shadow-md">
          <div className="flex min-w-0 items-center gap-3">
            <div className="hidden sm:flex shrink-0 w-10 h-10 rounded-xl bg-white/10 backdrop-blur-xs flex items-center justify-center border border-white/20 shadow-inner">
              <MessageSquare className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold tracking-tight">WhatsApp CRM & AI Clinical Follow-Up Desk</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                  Clinic: {activeClinicCode}
                </span>
                {configStatus.isConfigured ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-400/20 text-emerald-200 border border-emerald-400/40">
                    <ShieldCheck className="w-3 h-3 text-emerald-300" />
                    Meta Live Cloud API
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-400/40" title="Simulated mode active: messages logged locally and AI bot responds instantly">
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    Dev Simulation Ready
                  </span>
                )}
              </div>
              <p className="text-xs text-emerald-100/80 mt-0.5">
                Multi-tenant automated welcome greetings, 14-day follow-ups, and empathetic classical homeopathy assistant.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleRunBatchFollowups}
              disabled={isRunningFollowups}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/40 hover:bg-emerald-600/60 border border-emerald-400/30 text-emerald-100 transition-all cursor-pointer disabled:opacity-50"
              title="Scan all clinic records and send 14-day check-in to patients due for review"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRunningFollowups ? 'animate-spin' : ''}`} />
              <span>{isRunningFollowups ? 'Scanning...' : 'Run 14-Day Check'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              title="Close WhatsApp Desk"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Global Notification Banner */}
        {notification && (
          <div className={`px-4 py-2 text-xs flex items-center justify-between border-b ${
            notification.type === 'success' 
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
              : notification.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-900'
              : 'bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-900'
          }`}>
            <div className="flex items-center gap-2">
              {notification.type === 'success' ? <Check className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
              <span>{notification.text}</span>
            </div>
            <button 
              type="button" 
              onClick={() => setNotification(null)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Workspace Body: Split View */}
        <div className="min-h-0 flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Left Pane: Conversation Threads */}
          <div className="w-full md:w-72 lg:w-80 max-h-[35%] md:max-h-none min-h-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/70 dark:bg-slate-900/70 shrink-0">
            {/* Search & Filter */}
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Search patient, PRN, phone..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-800 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-hidden focus:border-emerald-500"
                />
              </div>

              {/* View Switcher Chips */}
              <div className="flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveTab('chat')}
                  className={`flex-1 py-1 rounded-md font-medium text-center transition-colors cursor-pointer ${
                    activeTab === 'chat' 
                      ? 'bg-emerald-700 text-white font-semibold' 
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Chats ({threads.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('simulate')}
                  className={`flex-1 py-1 rounded-md font-medium text-center transition-colors cursor-pointer ${
                    activeTab === 'simulate' 
                      ? 'bg-emerald-700 text-white font-semibold' 
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                  }`}
                  title="Test AI Bot Response & Classical Modalities live"
                >
                  AI Simulator
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('config')}
                  className={`flex-1 py-1 rounded-md font-medium text-center transition-colors cursor-pointer ${
                    activeTab === 'config' 
                      ? 'bg-emerald-700 text-white font-semibold' 
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Meta API
                </button>
              </div>
            </div>

            {/* Threads List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {isLoadingThreads ? (
                <div className="p-8 text-center text-xs text-slate-400">Loading conversation threads...</div>
              ) : filteredThreads.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                  <p>No active WhatsApp conversations found.</p>
                  <p className="text-[11px] text-slate-500">
                    Register a patient with a phone number or select a patient to send a welcome text.
                  </p>
                </div>
              ) : (
                filteredThreads.map(thread => {
                  const isSelected = selectedThreadKey === thread.threadId;
                  const timeFormatted = new Date(thread.lastTimestamp).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short'
                  });

                  return (
                    <button
                      key={thread.threadId}
                      type="button"
                      onClick={() => {
                        setSelectedThreadKey(thread.threadId);
                        setActiveTab('chat');
                      }}
                      className={`w-full p-3 text-left transition-colors flex items-start gap-2.5 cursor-pointer ${
                        isSelected 
                          ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-l-4 border-emerald-600' 
                          : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-bold flex items-center justify-center shrink-0 text-xs">
                        {thread.patientName.slice(0, 2).toUpperCase()}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
                            {thread.patientName}
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                            {timeFormatted}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {thread.patientPrn && (
                            <span className="font-mono font-medium text-teal-800 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/80 px-1 rounded text-[10px]">
                              PRN {thread.patientPrn}
                            </span>
                          )}
                          <span className="truncate">{thread.phone}</span>
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                          {thread.direction === 'outbound' ? '↗ ' : '↙ '}
                          {thread.lastMessage}
                        </p>
                      </div>

                      {thread.unreadCount > 0 && (
                        <span className="w-4 h-4 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {thread.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Quick Action: Start Chat With Any Patient */}
            <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                Start Chat with Registered Patient
              </label>
              <select
                className="w-full text-xs p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 outline-hidden"
                onChange={e => {
                  if (e.target.value) {
                    const pat = patients.find(p => p.prn === e.target.value);
                    if (pat) {
                      setSelectedThreadKey(`prn-${pat.prn}`);
                      setActiveTab('chat');
                    }
                  }
                }}
                value=""
              >
                <option value="">Select patient by PRN or Name...</option>
                {patients.map(p => (
                  <option key={p.id} value={p.prn}>
                    PRN {p.prn} • {p.title} {p.firstName} {p.surname} ({p.phone || 'No phone'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Right Pane: Active View (Chat / Simulator / Config) */}
          <div className="min-w-0 min-h-0 flex-1 flex flex-col bg-white dark:bg-slate-950 overflow-hidden">
            {activeTab === 'simulate' ? (
              /* Interactive AI Bot Simulator Panel */
              <div className="flex-1 p-6 overflow-y-auto space-y-4 max-w-2xl">
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                    <Bot className="w-5 h-5 text-emerald-600" />
                    <span>Personalized AI Clinical Assistant Simulator</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    Simulate how your personalized AI bot responds to WhatsApp patient messages in Hindi, Hinglish, or English.
                    It automatically extracts classical homeopathic modalities and updates your Case Record notes.
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Simulate Message from:
                    </label>
                    <div className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs">
                      <User className="w-4 h-4 text-teal-600" />
                      <span className="font-bold">{activePatientName}</span>
                      <span className="text-slate-400">•</span>
                      <span className="font-mono text-slate-500">PRN: {activePrn || 'Registered'}</span>
                      <span className="text-slate-400">•</span>
                      <span className="font-mono text-slate-500">{activePhone || '+91 98765 43210'}</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Patient's WhatsApp Message (Hindi / Hinglish / English):
                    </label>
                    <textarea
                      rows={3}
                      value={simulationPrompt}
                      onChange={e => setSimulationPrompt(e.target.value)}
                      placeholder="e.g. Doctor sahab subah me dard badh raha hai aur pyas bahut jyada hai..."
                      className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-emerald-600 shadow-2xs"
                    />
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="text-slate-400">Quick Test Prompts:</span>
                    <button
                      type="button"
                      onClick={() => setSimulationPrompt('Doctor sahab subah uthne par gale me jalan hoti hai, gunguna pani peene se aaram milta hai.')}
                      className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 text-[11px] cursor-pointer"
                    >
                      Morning Aggravation + Warm Amelioration
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimulationPrompt('Aaram to hai lekin raat me 2 baje neend khul jati hai aur thande pani ki pyas lagti hai.')}
                      className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 text-[11px] cursor-pointer"
                    >
                      Night Waking + Thirst for Cold Water
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleSimulateInbound}
                    disabled={isSimulating}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Play className={`w-4 h-4 ${isSimulating ? 'animate-spin' : ''}`} />
                    <span>{isSimulating ? 'AI Assistant is Processing...' : 'Simulate Inbound WhatsApp & Trigger AI Reply'}</span>
                  </button>
                </div>
              </div>
            ) : activeTab === 'config' ? (
              /* Meta Cloud API Configuration Panel */
              <div className="flex-1 p-6 overflow-y-auto space-y-4 max-w-2xl text-xs">
                <div className="p-4 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/60">
                  <h3 className="font-bold text-sm text-teal-900 dark:text-teal-200 flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-teal-600" />
                    Meta WhatsApp Cloud API Configuration
                  </h3>
                  <p className="text-slate-600 dark:text-slate-300 mt-1">
                    HomeoOS natively connects to Meta's official WhatsApp Business Cloud API.
                  </p>
                </div>

                <div className="space-y-3 bg-slate-50 dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-slate-400 font-medium block">Phone Number ID:</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{configStatus.phoneNumberId || '1466793669841501'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium block">WABA (WhatsApp Business Account) ID:</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{configStatus.wabaId || '2046173482680309'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium block">Webhook Callback URL (Set in Meta App Dashboard):</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 select-all">
                      {window.location.origin}/api/whatsapp/webhook
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium block">Webhook Verify Token:</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{configStatus.verifyToken || 'homeos_wa_secure_2026'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium block">Access Token Status:</span>
                    <span className="font-semibold text-emerald-600">
                      {configStatus.isConfigured ? '✅ Active Meta Token Configured' : '⚡ Development Simulator Active (Ready to test)'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              /* Active Chat Conversation View */
              <>
                {/* Conversation Header */}
                <div className="px-3 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-slate-50/50 dark:bg-slate-900/50">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-xs shrink-0">
                      {activePatientName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                          {activePatientName}
                        </span>
                        {activePrn && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-semibold">
                            PRN {activePrn}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 font-mono truncate block">
                        {activePhone || 'No registered phone number'}
                      </span>
                    </div>
                  </div>

                  {/* Header Clinical Quick Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={handleSendWelcome}
                      disabled={isSending || !activePhone}
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                      title="Send New Patient Welcome message with PRN & Clinic Details"
                    >
                      Welcome Text
                    </button>

                    <button
                      type="button"
                      onClick={handleSend14DayFollowup}
                      disabled={isSending || !activePhone}
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80 transition-colors cursor-pointer disabled:opacity-50"
                      title="Send 14-Day Health Follow-Up Review check-in"
                    >
                      14-Day Check-in
                    </button>

                    <button
                      type="button"
                      onClick={loadMessagesForActiveThread}
                      className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                      title="Refresh Chat History"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMessages ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Message Stream */}
                <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-100/40 dark:bg-slate-950">
                  {isLoadingMessages ? (
                    <div className="text-center py-10 text-xs text-slate-400">Loading messages...</div>
                  ) : messages.length === 0 ? (
                    <div className="text-center py-12 text-xs text-slate-400 space-y-2">
                      <MessageSquare className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
                      <p>No messages in this patient thread yet.</p>
                      <p className="text-[11px] text-slate-500">
                        Dispatch a welcome text or type a clinical follow-up below.
                      </p>
                    </div>
                  ) : (
                    messages.map(msg => {
                      const isInbound = msg.direction === 'inbound';
                      const isAi = msg.senderType === 'ai_assistant';
                      const isSystem = msg.senderType === 'system';
                      const timeStr = new Date(msg.timestamp).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit'
                      });

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isInbound ? 'items-start' : 'items-end'}`}
                        >
                          <div
                            className={`max-w-[85%] sm:max-w-[75%] rounded-2xl p-3 text-xs leading-relaxed shadow-2xs ${
                              isInbound
                                ? 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                                : isAi
                                ? 'bg-teal-900 text-teal-50 border border-teal-700 dark:border-teal-800'
                                : 'bg-emerald-700 text-white'
                            }`}
                          >
                            {/* Message Sender Badge */}
                            <div className="flex items-center justify-between gap-2 mb-1 pb-1 border-b border-black/10 dark:border-white/10 text-[10px] font-semibold opacity-90">
                              <span className="flex items-center gap-1">
                                {isAi ? (
                                  <>
                                    <Bot className="w-3 h-3 text-teal-300" />
                                    <span>AI Clinical Assistant (Dr. {user?.doctorName || 'Doctor'})</span>
                                  </>
                                ) : isSystem ? (
                                  <span>Automated Clinical Trigger</span>
                                ) : isInbound ? (
                                  <span>{msg.patientName || 'Patient'}</span>
                                ) : (
                                  <span>Dr. {user?.doctorName || 'Doctor'}</span>
                                )}
                              </span>
                              <span className="font-mono text-[9px] opacity-75">{timeStr}</span>
                            </div>

                            {/* Message Content */}
                            <div className="whitespace-pre-wrap break-words font-sans text-xs">
                              {msg.messageText}
                            </div>

                            {/* Extracted Classical Homeopathy Modalities Banner */}
                            {msg.modalitySummary && (
                              <div className="mt-2 pt-2 border-t border-dashed border-teal-500/40 text-[11px] bg-teal-950/30 -mx-1 px-2 py-1 rounded">
                                <div className="flex items-center justify-between gap-1 mb-0.5 font-bold text-teal-300">
                                  <span>🌿 Homeopathic Modalities Captured:</span>
                                  <button
                                    type="button"
                                    onClick={() => handleInsertModalitiesToCasePaper(msg.modalitySummary!, msg.messageText)}
                                    className="text-[10px] px-1.5 py-0.5 bg-teal-800 hover:bg-teal-700 text-white rounded cursor-pointer transition-colors"
                                    title="Add to Case Record notes"
                                  >
                                    Insert to Case Paper
                                  </button>
                                </div>
                                <p className="text-teal-100 font-medium">{msg.modalitySummary}</p>
                              </div>
                            )}

                            {/* Delivery Status Tick */}
                            {!isInbound && (
                              <div className="flex justify-end mt-1 text-[9px] opacity-70">
                                {msg.status === 'read' ? (
                                  <CheckCheck className="w-3 h-3 text-cyan-300" />
                                ) : (
                                  <Check className="w-3 h-3 text-white/80" />
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Bottom Input & Quick Prescriptions Tray */}
                <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 space-y-2">
                  {/* Quick Clinical Templates */}
                  <div className="flex items-center gap-1.5 overflow-x-auto text-[11px] pb-1 scrollbar-none">
                    <span className="text-slate-400 text-[10px] shrink-0 font-medium">Quick Insert:</span>
                    <button
                      type="button"
                      onClick={handleSendPrescriptionSummary}
                      className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer flex items-center gap-1"
                    >
                      <Pill className="w-3 h-3 text-teal-600" />
                      <span>Prescription Summary</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCustomText(
                        `🌿 *Dietary & Regimen Instructions:*\n1. Please avoid raw onion, garlic, hing, coffee, and strong camphor/balm.\n2. Keep a 30-minute interval before and after taking globules.\n3. Take medicines with a clean mouth.`
                      )}
                      className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer"
                    >
                      Dietary Precautions
                    </button>

                    <button
                      type="button"
                      onClick={() => setCustomText(
                        `Namaste ${activePatientName} ji, Dr. ${user?.doctorName || 'Ekram Qureshi'} ne aapka case paper review kiya hai. Kripya batayein dawa continue karne ke baad aaram kitne percent mehsoos ho raha hai?`
                      )}
                      className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer"
                    >
                      Progress Review
                    </button>
                  </div>

                  {/* Message Input Box */}
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={customText}
                      onChange={e => setCustomText(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      placeholder={`Message ${activePatientName} on WhatsApp... (Press Enter to send)`}
                      className="min-w-0 flex-1 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-emerald-600 resize-none shadow-2xs"
                    />

                    <button
                      type="button"
                      onClick={handleSendMessage}
                      disabled={isSending || !customText.trim() || !activePhone}
                      className="p-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs flex items-center justify-center shrink-0 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                      title="Send WhatsApp Message"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
