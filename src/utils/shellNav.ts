// Navigation rules for the app shell (sidebar, phone tab bar, view switcher).
// The screens stay as they are; the shell groups them into places so the doctor
// only has to choose between Today, Patients, Messages and Repertory.

export type AppTab = 'opd' | 'patients' | 'messages' | 'casepaper' | 'repertory' | 'sheet' | 'masterdata';
export type ShellSection = 'today' | 'patients' | 'messages' | 'repertory' | 'consult';

export interface ShellRole {
  isReceptionist: boolean;
}

export interface SectionView {
  tab: AppTab;
  label: string;
}

const SECTION_OF_TAB: Record<AppTab, ShellSection> = {
  sheet: 'today',
  opd: 'today',
  patients: 'patients',
  masterdata: 'patients',
  messages: 'messages',
  repertory: 'repertory',
  casepaper: 'consult',
};

export const SECTION_LABEL: Record<ShellSection, string> = {
  today: 'Today',
  patients: 'Patients',
  messages: 'Messages',
  repertory: 'Repertory',
  consult: 'Consultation',
};

export function sectionOf(tab: AppTab): ShellSection {
  return SECTION_OF_TAB[tab];
}

// The screens inside one place, in the order the switcher shows them. The first is the default.
// Front desk staff only get the screens the app already lets them open.
export function viewsFor(section: ShellSection, role: ShellRole): SectionView[] {
  switch (section) {
    case 'today':
      return role.isReceptionist
        ? [{ tab: 'opd', label: 'Queue & vitals' }]
        : [{ tab: 'sheet', label: 'Register' }, { tab: 'opd', label: 'Queue & vitals' }];
    case 'patients':
      return role.isReceptionist
        ? [{ tab: 'patients', label: 'Intake' }]
        : [{ tab: 'patients', label: 'Intake' }, { tab: 'masterdata', label: 'All records' }];
    case 'messages':
      return [{ tab: 'messages', label: 'Messages' }];
    case 'repertory':
      return role.isReceptionist ? [] : [{ tab: 'repertory', label: 'Repertory' }];
    case 'consult':
      return role.isReceptionist ? [] : [{ tab: 'casepaper', label: 'Consultation' }];
  }
}

// Places shown in the sidebar and the phone tab bar. Consultation appears only while a patient is open,
// so it is never an empty page.
export function primarySections(role: ShellRole, hasOpenPatient: boolean): ShellSection[] {
  const all: ShellSection[] = ['today', 'patients', 'messages', 'repertory'];
  if (hasOpenPatient) all.push('consult');
  return all.filter(section => viewsFor(section, role).length > 0);
}

// Where a click on a place goes: back to the screen last used there, else its first screen.
export function tabForSection(
  section: ShellSection,
  role: ShellRole,
  lastTabs: Partial<Record<ShellSection, AppTab>> = {},
): AppTab | null {
  const views = viewsFor(section, role);
  if (views.length === 0) return null;
  const last = lastTabs[section];
  return last && views.some(v => v.tab === last) ? last : views[0].tab;
}
