import React from 'react';
import { useClinic } from '../context/ClinicContext';
import { X, Check, Brain, Sparkles, MessageSquare } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const LanguagesOfMindModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { currentVisit, updateCurrentVisitMind } = useClinic();

  if (!isOpen || !currentVisit) return null;

  const mind = currentVisit.mindLanguages;

  const updateField = (field: keyof typeof mind, value: string) => {
    updateCurrentVisitMind({ [field]: value });
  };

  const fields: { key: keyof typeof mind; label: string; placeholder: string; rubrics: string[] }[] = [
    {
      key: 'howAndWhy',
      label: 'Languages of How and why',
      placeholder: 'Questions causation, purpose, seeks logical reasons behind illness...',
      rubrics: ['Inquisitive', 'Theorizing', 'Anxiety about health causes', 'Doubting recovery'],
    },
    {
      key: 'listening',
      label: 'Languages of Listening',
      placeholder: 'How the patient receives information, sensitive to voice tones, noise...',
      rubrics: ['Attentive', 'Sensitive to noise', 'Cannot bear contradiction', 'Misunderstands questions'],
    },
    {
      key: 'speaking',
      label: 'Languages of Speaking',
      placeholder: 'Tone of voice, hurried, loquacious, monosyllabic, weeping while speaking...',
      rubrics: ['Loquacity', 'Hurried speech', 'Weeping while telling symptoms', 'Aversion to talking', 'Hesitant'],
    },
    {
      key: 'understanding',
      label: 'Languages of Understanding',
      placeholder: 'Clarity of mind, comprehension speed, confusion, mental dullness...',
      rubrics: ['Quick comprehension', 'Dullness on waking', 'Confusion of mind', 'Lack of concentration'],
    },
    {
      key: 'watching',
      label: 'Languages of Watching',
      placeholder: 'Gaze, eye contact, suspicious glances, averted eyes, observant nature...',
      rubrics: ['Staring vacant', 'Avoids eye contact', 'Suspicious watchful', 'Hyper-alert'],
    },
    {
      key: 'analysis',
      label: 'Languages of Analysis',
      placeholder: 'Introspective, obsessive record keeping, over-thinking, fastidious...',
      rubrics: ['Fastidious (Arsenic)', 'Intellectual theorizing', 'Indecisive', 'Fault-finding'],
    },
    {
      key: 'smell',
      label: 'Languages of Smell',
      placeholder: 'Olfactory sensitivities, illusions of odor, phantom smells...',
      rubrics: ['Hyper-sensitive to odors', 'Aversion to tobacco/cooking smells', 'Loss of smell (Anosmia)'],
    },
    {
      key: 'taste',
      label: 'Languages of Taste',
      placeholder: 'Taste perversions, metallic, bitter, sweetish, salty taste in mouth...',
      rubrics: ['Bitter morning taste', 'Metallic taste', 'Loss of taste', 'Sour taste after food'],
    },
    {
      key: 'feeling',
      label: 'Languages of Feeling',
      placeholder: 'Underlying emotional core, fears, feelings of abandonment, unworthiness, delusion...',
      rubrics: ['Fear of failure', 'Forsaken feeling (Pulsatilla)', 'Grief silent (Ignatia)', 'Anger from contradiction'],
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header matching 5.jpeg palette */}
        <div className="bg-gradient-to-r from-amber-100 via-orange-100 to-amber-200 px-6 py-4 border-b border-amber-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Brain className="w-5 h-5 text-amber-800" />
            <div>
              <h3 className="text-base font-extrabold text-amber-950">
                LANGUAGES OF MIND & SENSORY EXPRESSIONS
              </h3>
              <p className="text-xs text-amber-800">
                Homeopathic Perceptual & Behavioral Phenomenological Analysis
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-900 hover:bg-amber-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body matching 5.jpeg */}
        <div className="p-6 overflow-y-auto space-y-4 bg-amber-50/20">
          <div className="space-y-3">
            {fields.map(item => (
              <div
                key={item.key}
                className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
              >
                <div className="md:col-span-4">
                  <label className="text-xs font-bold text-blue-900 block">
                    {item.label} <span className="text-slate-400">:</span>
                  </label>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {item.rubrics.map(r => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          const curr = mind[item.key] || '';
                          updateField(item.key, curr ? `${curr}; ${r}` : r);
                        }}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                      >
                        + {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-8">
                  <input
                    type="text"
                    placeholder={item.placeholder}
                    value={mind[item.key] || ''}
                    onChange={e => updateField(item.key, e.target.value)}
                    className="w-full p-2.5 bg-slate-50 text-xs rounded-lg border border-slate-300 font-medium focus:bg-white focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            Recorded in patient's holistic constitutional profile
          </span>
          <button
            onClick={onClose}
            className="px-6 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Apply Observations</span>
          </button>
        </div>
      </div>
    </div>
  );
};
