import { useEffect } from 'react';
import type { LucideIcon } from 'lucide-react';
import { CalendarDays, Users, Layers, Stethoscope, MessageSquare, FileSpreadsheet, UserCog, ShieldCheck, LifeBuoy, LogOut, IdCard } from 'lucide-react';
import { useClinic } from '../../context/ClinicContext';
import { useAuth } from '../../context/AuthContext';
import { usePracticeProfile } from '../../context/PracticeProfileContext';
import { useHelpDesk } from '../../context/HelpDeskContext';
import { useVoiceSession } from '../../context/VoiceSessionContext';
import { formatFullName } from '../../utils/names';
import { SECTION_LABEL, primarySections, sectionOf, tabForSection, viewsFor, type AppTab, type ShellSection } from '../../utils/shellNav';

export interface ShellPlace {
  id: ShellSection;
  label: string;
  icon: LucideIcon;
  isActive: boolean;
  /** Short count shown beside the label, e.g. patients waiting. */
  count?: number;
  select: () => void;
}

export interface ShellAction {
  id: string;
  label: string;
  icon: LucideIcon;
  hint?: string;
  count?: number;
  href?: string;
  tone?: 'danger';
  run?: () => void;
}

const ICONS: Record<ShellSection, LucideIcon> = {
  today: CalendarDays,
  patients: Users,
  messages: MessageSquare,
  repertory: Layers,
  consult: Stethoscope,
};

// Remembers the screen last used in each place, shared by every nav surface. Holds tab names only.
const lastTabs: Partial<Record<ShellSection, AppTab>> = {};

export function useShellNav() {
  const { activeTab, setActiveTab, stats, visits, patients, currentVisitId, setIsWhatsAppOpen, setIsSheetModalOpen, doctorSheetUrl } = useClinic();
  const { user, isDoctor, isReceptionist, isOwner, isPlatformAdmin, logout, setIsStaffModalOpen, setIsAdminPanelOpen } = useAuth();
  const practiceProfile = usePracticeProfile();
  const voice = useVoiceSession();
  const helpDesk = useHelpDesk();
  const role = { isReceptionist };

  const activeSection = sectionOf(activeTab);
  useEffect(() => {
    lastTabs[activeSection] = activeTab;
  }, [activeSection, activeTab]);

  const openVisit = currentVisitId ? visits.find(v => v.id === currentVisitId) : undefined;
  const openPatient = openVisit ? patients.find(p => p.id === openVisit.patientId) : undefined;
  const openPatientName = openPatient ? formatFullName(openPatient, { withTitle: false }) : '';

  const places: ShellPlace[] = primarySections(role, Boolean(openPatient)).map(id => ({
    id,
    label: id === 'consult' && openPatientName ? openPatientName : SECTION_LABEL[id],
    icon: ICONS[id],
    isActive: activeSection === id,
    count: id === 'today' && stats.pendingPatients > 0 ? stats.pendingPatients : undefined,
    select: () => {
      const tab = tabForSection(id, role, lastTabs);
      if (tab) setActiveTab(tab);
    },
  }));

  const views = viewsFor(activeSection, role);

  // Everything that is not a daily destination lives here: menus on laptop, the More sheet on phones.
  const actions: ShellAction[] = [];
  if (!isReceptionist) {
    actions.push({ id: 'whatsapp', label: 'WhatsApp desk', icon: MessageSquare, run: () => setIsWhatsAppOpen(true) });
  }
  if (isDoctor) {
    if (doctorSheetUrl) {
      actions.push({ id: 'sheet-open', label: 'Open my Google Sheet', icon: FileSpreadsheet, href: doctorSheetUrl });
      actions.push({ id: 'sheet-settings', label: 'Google Sheet settings', icon: FileSpreadsheet, run: () => setIsSheetModalOpen(true) });
    } else {
      actions.push({ id: 'sheet-connect', label: 'Connect Google Sheet', icon: FileSpreadsheet, hint: 'Not connected', run: () => setIsSheetModalOpen(true) });
    }
  }
  if (isDoctor) {
    actions.push({ id: 'profile', label: 'Profile and clinic', icon: IdCard, run: practiceProfile.openSettings });
  }
  if (isOwner) {
    actions.push({ id: 'staff', label: 'Staff accounts', icon: UserCog, run: () => setIsStaffModalOpen(true) });
  }
  if (isPlatformAdmin) {
    actions.push({ id: 'admin', label: 'Platform admin', icon: ShieldCheck, run: () => setIsAdminPanelOpen(true) });
  }
  if (helpDesk.available) {
    actions.push({ id: 'help', label: 'Help desk', icon: LifeBuoy, count: helpDesk.unread || undefined, run: helpDesk.open });
  }
  actions.push({ id: 'signout', label: 'Sign out', icon: LogOut, tone: 'danger', run: () => { if (voice.confirmLoseRecording('Signing out')) logout(); } });

  const startVisit = () => setActiveTab('patients');

  return {
    user,
    roleLabel: isDoctor ? 'Doctor' : 'Front desk',
    places,
    views,
    activeTab,
    setActiveTab,
    actions,
    startVisit,
  };
}
