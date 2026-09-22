import React from 'react';
import { useClinic } from '../context/ClinicContext';
import { X, Sparkles, Check, HeartPulse } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const PhysicalGeneralsModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { currentVisit, updateCurrentVisitGenerals } = useClinic();

  if (!isOpen || !currentVisit) return null;

  const generals = currentVisit.physicalGenerals;

  const updateField = (field: keyof typeof generals, value: string) => {
    updateCurrentVisitGenerals({ [field]: value });
  };

  const fields: { key: keyof typeof generals; label: string; suggestions: string[] }[] = [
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header matching 4.jpeg color spirit */}
        <div className="bg-gradient-to-r from-rose-100 via-pink-100 to-rose-200 px-6 py-4 border-b border-rose-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <HeartPulse className="w-5 h-5 text-rose-700" />
            <div>
              <h3 className="text-base font-extrabold text-rose-950">PHYSICAL GENERALS ASSESSMENT</h3>
              <p className="text-xs text-rose-700">Kentian Constitutional & Physiological Characteristics</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-rose-800 hover:bg-rose-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content list matching 4.jpeg */}
        <div className="p-6 overflow-y-auto space-y-4 bg-rose-50/20">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {fields.map(item => (
              <div
                key={item.key}
                className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-2"
              >
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-blue-800 flex items-center gap-1.5">
                    <span>{item.label}</span>
                    <span className="text-slate-400">:</span>
                  </label>
                  <span className="text-[10px] text-slate-400">Click quick tag to append</span>
                </div>

                <input
                  type="text"
                  placeholder={`Enter ${item.label.toLowerCase()} details...`}
                  value={generals[item.key] || ''}
                  onChange={e => updateField(item.key, e.target.value)}
                  className="w-full p-2 bg-slate-50 text-xs rounded-lg border border-slate-300 font-medium focus:bg-white focus:ring-2 focus:ring-rose-400"
                />

                {/* Quick chip suggestions */}
                <div className="flex flex-wrap gap-1 pt-1">
                  {item.suggestions.map(sug => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => {
                        const existing = generals[item.key] || '';
                        const updated = existing ? `${existing}; ${sug}` : sug;
                        updateField(item.key, updated);
                      }}
                      className="px-2 py-0.5 rounded text-[10px] bg-slate-100 hover:bg-rose-100 hover:text-rose-800 text-slate-600 transition-colors cursor-pointer"
                    >
                      + {sug}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            Auto-saves directly to Patient's OPD Visit Case Paper
          </span>
          <button
            onClick={onClose}
            className="px-6 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Apply & Close</span>
          </button>
        </div>
      </div>
    </div>
  );
};
