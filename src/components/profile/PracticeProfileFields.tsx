import React from 'react';
import { PracticeProfileValues, missingClinicProfileFields } from '../../utils/practiceProfile';

const inputClass =
  'w-full h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:border-teal-700';
const readOnlyClass =
  'w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-base text-slate-700 dark:text-slate-300';
const labelClass = 'block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1';
const hintClass = 'mt-1 text-xs text-slate-500 dark:text-slate-400';
const sectionTitleClass = 'text-sm font-bold text-slate-900 dark:text-white';

export type ProfileField = keyof PracticeProfileValues;

interface Props {
  values: PracticeProfileValues;
  onChange: (field: ProfileField, value: string) => void;
  /** Owners edit the clinic block; other doctors read it. */
  canEditClinic: boolean;
  /** Prefix so a screen and a modal on the same page never share ids. */
  idPrefix: string;
  disabled?: boolean;
}

/**
 * The doctor and clinic fields, shared by the first-sign-in setup screen and the settings modal.
 * Every field is a real value the doctor owns; nothing is prefilled with an example clinic.
 */
export const PracticeProfileFields: React.FC<Props> = ({ values, onChange, canEditClinic, idPrefix, disabled }) => {
  const id = (field: string) => `${idPrefix}-${field}`;
  const clinicMissing = canEditClinic ? [] : missingClinicProfileFields(values);
  const clinicField = (field: ProfileField, extra: string) => (
    <input
      id={id(field)}
      className={canEditClinic ? `${inputClass} ${extra}` : `${readOnlyClass} ${extra}`}
      value={values[field]}
      onChange={e => onChange(field, e.target.value)}
      readOnly={!canEditClinic}
      aria-readonly={!canEditClinic || undefined}
      maxLength={120}
      disabled={disabled}
      autoComplete="off"
    />
  );

  return (
    <div className="space-y-7">
      <section aria-labelledby={id('doctor-heading')}>
        <div className="mb-3">
          <h2 id={id('doctor-heading')} className={sectionTitleClass}>Your details</h2>
          <p className={hintClass}>Printed beside the clinic name on every prescription.</p>
        </div>
        <div className="space-y-4">
          <div>
            <label htmlFor={id('doctorName')} className={labelClass}>
              Full name <span aria-hidden="true">*</span>
            </label>
            <input
              id={id('doctorName')}
              className={inputClass}
              value={values.doctorName}
              onChange={e => onChange('doctorName', e.target.value)}
              placeholder="e.g. Dr. Asha Rao"
              maxLength={120}
              required
              autoComplete="name"
              disabled={disabled}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={id('qualification')} className={labelClass}>Qualification</label>
              <input
                id={id('qualification')}
                className={inputClass}
                value={values.qualification}
                onChange={e => onChange('qualification', e.target.value)}
                placeholder="e.g. B.H.M.S."
                maxLength={120}
                autoComplete="off"
                disabled={disabled}
              />
              <p className={hintClass}>Optional.</p>
            </div>
            <div>
              <label htmlFor={id('registrationNo')} className={labelClass}>Medical registration number</label>
              <input
                id={id('registrationNo')}
                className={inputClass}
                value={values.registrationNo}
                onChange={e => onChange('registrationNo', e.target.value)}
                placeholder="e.g. HOM-MAH-44281"
                maxLength={60}
                autoComplete="off"
                disabled={disabled}
              />
              <p className={hintClass}>Optional.</p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby={id('clinic-heading')}>
        <div className="mb-3">
          <h2 id={id('clinic-heading')} className={sectionTitleClass}>Clinic details</h2>
          {canEditClinic ? (
            <p className={hintClass}>These appear at the top of the prescription. You can change them any time.</p>
          ) : (
            <p className={hintClass}>Your clinic owner manages these details. They print as shown here.</p>
          )}
          {clinicMissing.length > 0 && (
            <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              The clinic owner has not filled in {clinicMissing.join(', ').toLowerCase()} yet. Ask them to open
              Profile and clinic, so the letterhead prints complete.
            </p>
          )}
        </div>
        <div className="space-y-4">
          <div>
            <label htmlFor={id('clinicName')} className={labelClass}>
              Clinic name <span aria-hidden="true">*</span>
            </label>
            {clinicField('clinicName', '')}
          </div>
          <div>
            <label htmlFor={id('clinicAddress')} className={labelClass}>
              Clinic address <span aria-hidden="true">*</span>
            </label>
            <textarea
              id={id('clinicAddress')}
              rows={3}
              className={`${canEditClinic ? inputClass : readOnlyClass} h-auto py-2.5 resize-y`}
              value={values.clinicAddress}
              onChange={e => onChange('clinicAddress', e.target.value)}
              readOnly={!canEditClinic}
              aria-readonly={!canEditClinic || undefined}
              maxLength={500}
              required
              autoComplete="street-address"
              disabled={disabled}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={id('clinicPhone')} className={labelClass}>
                Phone number <span aria-hidden="true">*</span>
              </label>
              <input
                id={id('clinicPhone')}
                className={canEditClinic ? inputClass : readOnlyClass}
                value={values.clinicPhone}
                onChange={e => onChange('clinicPhone', e.target.value)}
                inputMode="tel"
                maxLength={40}
                autoComplete="tel"
                readOnly={!canEditClinic}
                aria-readonly={!canEditClinic || undefined}
                required
                disabled={disabled}
              />
            </div>
            <div>
              <label htmlFor={id('clinicEmail')} className={labelClass}>
                Email address <span aria-hidden="true">*</span>
              </label>
              <input
                id={id('clinicEmail')}
                className={canEditClinic ? inputClass : readOnlyClass}
                value={values.clinicEmail}
                onChange={e => onChange('clinicEmail', e.target.value)}
                type="email"
                maxLength={254}
                autoComplete="email"
                readOnly={!canEditClinic}
                aria-readonly={!canEditClinic || undefined}
                required
                disabled={disabled}
              />
            </div>
          </div>
          <div>
            <label htmlFor={id('clinicWebsite')} className={labelClass}>Website</label>
            <input
              id={id('clinicWebsite')}
              className={canEditClinic ? inputClass : readOnlyClass}
              value={values.clinicWebsite}
              onChange={e => onChange('clinicWebsite', e.target.value)}
              placeholder="e.g. clinic.example.com"
              maxLength={200}
              autoComplete="url"
              readOnly={!canEditClinic}
              aria-readonly={!canEditClinic || undefined}
              disabled={disabled}
            />
            <p className={hintClass}>Optional.</p>
          </div>
        </div>
      </section>
    </div>
  );
};
