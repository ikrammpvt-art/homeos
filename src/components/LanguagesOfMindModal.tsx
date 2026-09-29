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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-modal-backdrop">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-modal-dialog">
        {/* Header */}
        <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Brain className="w-5 h-5 text-teal-300" />
            <div>
              <h3 className="text-base font-bold text-white">
                Languages of Mind & Sensory Expressions
              </h3>
              <p className="text-xs text-slate-400">
                Homeopathic Perceptual & Behavioral Phenomenological Analysis
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 overflow-y-auto space-y-4 bg-slate-50 dark:bg-slate-950">
          <div className="space-y-3">
            {fields.map(item => (
              <div
                key={item.key}
                className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
              >
                <div className="md:col-span-4">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
                    {item.label} <span className="text-slate-400 dark:text-slate-500">:</span>
                  </label>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {item.rubrics.map(r => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          const curr = mind[item.key] || '';
                          updateField(item.key, curr ? `${curr}; ${r}` : r);
                        }}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-teal-50 dark:hover:bg-teal-950/60 hover:text-teal-800 dark:hover:text-teal-300 hover:border-teal-200 dark:hover:border-teal-800 font-medium transition-colors cursor-pointer"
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
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Recorded in patient's holistic constitutional profile
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
          >
            <Check className="w-4 h-4" />
            <span>Apply Observations</span>
          </button>
        </div>
      </div>
    </div>
  );
};
