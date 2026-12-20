import { describe, expect, it } from 'vitest';
import { SECTION_LABEL, primarySections, sectionOf, tabForSection, viewsFor, type AppTab } from './shellNav';

const doctor = { isReceptionist: false };
const desk = { isReceptionist: true };

describe('sectionOf', () => {
  it('puts every screen in exactly one place', () => {
    const tabs: AppTab[] = ['opd', 'patients', 'messages', 'casepaper', 'repertory', 'sheet', 'masterdata'];
    expect(tabs.map(sectionOf)).toEqual(['today', 'patients', 'messages', 'consult', 'repertory', 'today', 'patients']);
  });
});

describe('viewsFor', () => {
  it('gives the doctor both screens of Today and Patients', () => {
    expect(viewsFor('today', doctor).map(v => v.tab)).toEqual(['sheet', 'opd']);
    expect(viewsFor('patients', doctor).map(v => v.tab)).toEqual(['patients', 'masterdata']);
  });

  it('gives both roles one Messages screen', () => {
    expect(viewsFor('messages', doctor)).toEqual([{ tab: 'messages', label: 'Messages' }]);
    expect(viewsFor('messages', desk)).toEqual([{ tab: 'messages', label: 'Messages' }]);
    expect(SECTION_LABEL.messages).toBe('Messages');
  });

  it('never offers front desk staff a doctor-only screen', () => {
    const deskTabs = (['today', 'patients', 'messages', 'repertory', 'consult'] as const)
      .flatMap(s => viewsFor(s, desk))
      .map(v => v.tab);
    expect(deskTabs).toEqual(['opd', 'patients', 'messages']);
  });
});

describe('primarySections', () => {
  it('puts Messages after Patients for both roles', () => {
    expect(primarySections(doctor, false)).toEqual(['today', 'patients', 'messages', 'repertory']);
    expect(primarySections(desk, false)).toEqual(['today', 'patients', 'messages']);
  });

  it('shows Consultation only while a patient is open', () => {
    expect(primarySections(doctor, true)).toEqual(['today', 'patients', 'messages', 'repertory', 'consult']);
    expect(primarySections(desk, true)).toEqual(['today', 'patients', 'messages']);
  });
});

describe('tabForSection', () => {
  it('returns to the screen last used in that place', () => {
    expect(tabForSection('today', doctor, { today: 'opd' })).toBe('opd');
    expect(tabForSection('today', doctor)).toBe('sheet');
    expect(tabForSection('messages', doctor)).toBe('messages');
    expect(tabForSection('messages', desk)).toBe('messages');
  });

  it('ignores a remembered screen the person may not open', () => {
    expect(tabForSection('today', desk, { today: 'sheet' })).toBe('opd');
    expect(tabForSection('messages', desk, { messages: 'messages' })).toBe('messages');
    expect(tabForSection('repertory', desk)).toBeNull();
  });
});
