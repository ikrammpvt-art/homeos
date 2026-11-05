import React from 'react';
import { useClinic } from '../context/ClinicContext';
import { X, Check, HeartPulse } from 'lucide-react';
import type { MenstrualHistory, PhysicalGenerals } from '../types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type TextKey = Exclude<keyof PhysicalGenerals, 'menstrual'>;

const NOTHING_SPECIFIC = 'Nothing Specific';

const CYCLE_OPTIONS = ['28 days', '30 days', '35 days', 'Irregular'];
const BLEEDING_OPTIONS = ['3 days', '5 days', '7 days', 'Other'];
const FLOW_OPTIONS = ['Scanty', 'Normal', 'Heavy'];
const GPAL: { key: 'gravida' | 'para' | 'abortions' | 'living'; letter: string; label: string }[] = [
  { key: 'gravida', letter: 'G', label: 'Gravida (pregnancies)' },
  { key: 'para', letter: 'P', label: 'Para (births)' },
  { key: 'abortions', letter: 'A', label: 'Abortions' },
  { key: 'living', letter: 'L', label: 'Living children' },
];

const RadioGroup: React.FC<{
  label: string;
  name: string;
  options: string[];
  value?: string;
  onChange: (v: string) => void;
}> = ({ label, name, options, value, onChange }) => (
  <fieldset className="space-y-1.5">
    <legend className="text-xs text-slate-500 dark:text-slate-400 mb-1">{label}</legend>
    {options.map(opt => {
      const checked = value === opt;
      return (
        <label key={opt} className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer w-fit">
          <input
            type="radio"
            name={name}
            checked={checked}
            onChange={() => onChange(opt)}
            onClick={() => checked && onChange('')}
            className="w-4 h-4 accent-slate-900 dark:accent-slate-100 cursor-pointer"
          />
          {opt}
        </label>
      );
    })}
  </fieldset>
);

export const PhysicalGeneralsModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { currentVisit, selectedPatient, updateCurrentVisitGenerals } = useClinic();

  if (!isOpen || !currentVisit) return null;

  const generals = currentVisit.physicalGenerals;

  const updateField = (field: TextKey, value: string) => {
    updateCurrentVisitGenerals({ [field]: value });
  };

  const menstrual: MenstrualHistory = generals.menstrual || {};
  const updateMenstrual = (patch: Partial<MenstrualHistory>) => {
    updateCurrentVisitGenerals({ menstrual: { ...menstrual, ...patch } });
  };
  const showMenstrual = selectedPatient?.gender !== 'Male';

  const pickSuggestion = (key: TextKey, sug: string) => {
    if (sug === NOTHING_SPECIFIC) {
      updateField(key, NOTHING_SPECIFIC);
      return;
    }
    const existing = (generals[key] || '').trim();
    const kept = existing === NOTHING_SPECIFIC ? '' : existing;
    updateField(key, kept ? `${kept}; ${sug}` : sug);
  };

  const fields: { key: TextKey; label: string; suggestions: string[] }[] = [
    {
      key: 'appetite',
      label: 'Appetite',
      suggestions: ['Good / Normal', 'Ravenous / Canine hunger', 'Early satiety (full after few mouthfuls)', 'Loss of appetite / Anorexia', 'Hungry at night / 11 AM'],
    },
    {
      key: 'thirst',
      label: 'Thirst',
      suggestions: ['Thirstless even with fever', 'Thirst for large quantities at long intervals', 'Thirst for small sips frequently', 'Thirst for ice-cold water', 'Thirst for warm / hot drinks'],
    },
    {
      key: 'craving',
      label: 'Craving',
      suggestions: ['Sweets & pastries', 'Salt & salty snacks', 'Spicy / Pungent food', 'Sour / Pickles & vinegar', 'Ice-cream & cold drinks', 'Fat / Butter / Ghee', 'Eggs / Boiled eggs'],
    },
    {
      key: 'aversion',
      label: 'Aversion',
      suggestions: ['Fat & greasy food', 'Meat / Chicken', 'Milk & dairy', 'Bread & bakeries', 'Sweets', 'Coffee', 'Warm food'],
    },
    {
      key: 'urine',
      label: 'Urine',
      suggestions: ['Clear / Normal', 'High colored with burning', 'Involuntary on coughing/sneezing', 'Offensive like horse urine', 'Red sand / brick-dust sediment'],
    },
    {
      key: 'stool',
      label: 'Stool',
      suggestions: ['Normal regular', 'Constipation with hard dry balls', 'Ineffectual urging (frequent desire)', 'Early morning diarrhea driving out of bed', 'Offensive / Cadaveric odor'],
    },
    {
      key: 'perspiration',
      label: 'Perspiration',
      suggestions: ['Normal moderate', 'Profuse on head during sleep', 'Offensive foot sweat', 'Cold clammy sweat on forehead', 'Staining yellow on clothes', 'Sweat with relief of pains'],
    },
    {
      key: 'sleep',
      label: 'Sleep',
      suggestions: ['Sound & refreshing', 'Unrefreshing / wakes tired', 'Disturbed after midnight (1-3 AM)', 'Disturbed after 4 AM', 'Sleeps on abdomen', 'Sleepless from rush of ideas'],
    },
    {
      key: 'dream',
      label: 'Dream',
      suggestions: ['Pleasant / Normal', 'Dreams of falling / Danger', 'Dreams of snakes / Animals', 'Dreams of unfinished daily business', 'Nightmares of dead relatives', 'Vivid / Colorful dreams'],
    },
    {
      key: 'sex',
      label: 'Sex / Thermals',
      suggestions: ['Chilly (wants warmth & covers)', 'Hot patient (cannot bear warm room/sun)', 'Sensitive to both extreme heat & cold', 'Decreased libido / Exhaustion', 'Excessive desire'],
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-modal-backdrop">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-modal-dialog">
        {/* Header */}
        <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <HeartPulse className="w-5 h-5 text-teal-300" />
            <div>
              <h3 className="text-base font-bold text-white">Physical Generals Assessment</h3>
              <p className="text-xs text-slate-400">Constitutional & Physiological Characteristics</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content list */}
        <div className="p-6 overflow-y-auto space-y-4 bg-slate-50 dark:bg-slate-950">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {fields.map(item => (
              <div
                key={item.key}
                className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2"
              >
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <span>{item.label}</span>
                    <span className="text-slate-400 dark:text-slate-400">:</span>
                  </label>
                  <span className="text-[10px] text-slate-400 dark:text-slate-400">Click tag to append</span>
                </div>

                <input
                  type="text"
                  value={generals[item.key] || ''}
                  onChange={e => updateField(item.key, e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 outline-hidden"
                />

                {/* Quick chip suggestions */}
                <div className="flex flex-wrap gap-1 pt-1">
                  {[NOTHING_SPECIFIC, ...item.suggestions].map(sug => (
                    <button
                      key={sug}
                      type="button"
                      aria-pressed={sug === NOTHING_SPECIFIC ? (generals[item.key] || '').trim() === NOTHING_SPECIFIC : undefined}
                      onClick={() => pickSuggestion(item.key, sug)}
                      className="px-2 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 hover:text-teal-800 dark:hover:text-teal-300 hover:border-teal-200 dark:hover:border-teal-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer font-medium"
                    >
                      + {sug}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {showMenstrual && (
            <section
              aria-label="Menstrual and obstetric history"
              className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-4"
            >
              <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Menstrual & Obstetric History</h4>
              <div className="space-y-1">
                <label htmlFor="pg-lmp" className="text-xs text-slate-500 dark:text-slate-400">LMP (Last Menstrual Period)</label>
                <input
                  id="pg-lmp"
                  type="date"
                  value={menstrual.lmp || ''}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={e => updateMenstrual({ lmp: e.target.value })}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 outline-hidden"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <RadioGroup label="Cycle length" name="pg-cycle" options={CYCLE_OPTIONS} value={menstrual.cycleLength} onChange={v => updateMenstrual({ cycleLength: v })} />
                <RadioGroup label="Bleeding duration" name="pg-bleeding" options={BLEEDING_OPTIONS} value={menstrual.bleedingDuration} onChange={v => updateMenstrual({ bleedingDuration: v })} />
              </div>
              <RadioGroup label="Menstrual flow" name="pg-flow" options={FLOW_OPTIONS} value={menstrual.flow} onChange={v => updateMenstrual({ flow: v })} />
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                <h5 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Obstetric History (GPAL)</h5>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {GPAL.map(g => (
                    <div key={g.key} className="space-y-1">
                      <label htmlFor={`pg-${g.key}`} title={g.label} className="text-xs text-slate-500 dark:text-slate-400">{g.letter}</label>
                      <input
                        id={`pg-${g.key}`}
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        placeholder="0"
                        value={menstrual[g.key] || ''}
                        onChange={e => updateMenstrual({ [g.key]: e.target.value.replace(/\D/g, '') })}
                        className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 outline-hidden"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Auto-saves directly to Patient's OPD Visit Case Paper
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
          >
            <Check className="w-4 h-4" />
            <span>Apply & Close</span>
          </button>
        </div>
      </div>
    </div>
  );
};
