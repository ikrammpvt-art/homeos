/**
 * Languages offered in the voice window: the language spoken in the room. The doctor picks one per
 * consultation and the server writes the words as spoken (nothing is translated). "Hindi + English" is told
 * Hindi (see lemonfoxLanguageFor in lemonfoxSpeech.js) so Hindi is never written in Urdu script.
 * "Auto-detect" sends no language at all: the service guesses each piece itself.
 */
export interface VoiceLanguage {
  value: string;
  label: string;
}

export const VOICE_LANGUAGES: VoiceLanguage[] = [
  { value: 'en-IN', label: 'Hindi + English mixed' },
  { value: 'en', label: 'English only' },
  { value: 'hi-IN', label: 'हिंदी Hindi' },
  { value: 'mr-IN', label: 'मराठी Marathi' },
  { value: 'gu-IN', label: 'ગુજરાતી Gujarati' },
  { value: 'bn-IN', label: 'বাংলা Bengali' },
  { value: 'pa-IN', label: 'ਪੰਜਾਬੀ Punjabi' },
  { value: 'ur-IN', label: 'اردو Urdu' },
  { value: 'ta-IN', label: 'தமிழ் Tamil' },
  { value: 'te-IN', label: 'తెలుగు Telugu' },
  { value: 'kn-IN', label: 'ಕನ್ನಡ Kannada' },
  { value: 'ml-IN', label: 'മലയാളം Malayalam' },
  { value: 'auto', label: 'Auto-detect (any language)' },
];
