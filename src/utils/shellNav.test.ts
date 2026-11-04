import { describe, expect, it } from 'vitest';
import { primarySections, sectionOf, tabForSection, viewsFor, type AppTab } from './shellNav';

const doctor = { isReceptionist: false };
const desk = { isReceptionist: true };

describe('sectionOf', () => {
  it('puts every screen in exactly one place', () => {
    const tabs: AppTab[] = ['opd', 'patients', 'casepaper', 'repertory', 'sheet', 'masterdata'];
    expect(tabs.map(sectionOf)).toEqual(['today', 'patients', 'consult', 'repertory', 'today', 'patients']);
  });
});

describe('viewsFor', () => {
  it('gives the doctor both screens of Today and Patients', () => {
    expect(viewsFor('today', doctor).map(v => v.tab)).toEqual(['sheet', 'opd']);
    expect(viewsFor('patients', doctor).map(v => v.tab)).toEqual(['patients', 'masterdata']);
  });

  it('never offers front desk staff a doctor-only screen', () => {
    const deskTabs = (['today', 'patients', 'repertory', 'consult'] as const).flatMap(s => viewsFor(s, desk)).map(v => v.tab);
    expect(deskTabs).toEqual(['opd', 'patients']);
  });
});

describe('primarySections', () => {
  it('shows Consultation only while a patient is open', () => {
    expect(primarySections(doctor, false)).toEqual(['today', 'patients', 'repertory']);
    expect(primarySections(doctor, true)).toEqual(['today', 'patients', 'repertory', 'consult']);
  });

  it('hides places front desk staff cannot use', () => {
    expect(primarySections(desk, true)).toEqual(['today', 'patients']);
  });
});

describe('tabForSection', () => {
  it('returns to the screen last used in that place', () => {
    expect(tabForSection('today', doctor, { today: 'opd' })).toBe('opd');
    expect(tabForSection('today', doctor)).toBe('sheet');
  });

  it('ignores a remembered screen the person may not open', () => {
    expect(tabForSection('today', desk, { today: 'sheet' })).toBe('opd');
    expect(tabForSection('repertory', desk)).toBeNull();
  });
});
