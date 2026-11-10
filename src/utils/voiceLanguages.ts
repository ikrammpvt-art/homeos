/**
 * Languages offered in the voice window. "Mixed" lets Whisper detect the language of each piece (Hindi,
 * Marathi and English mixed); every other choice forces that language for the whole recording, which is
 * more accurate when the patient speaks only that language. The server maps the code with whisperLanguageFor.
 */
export interface VoiceLanguage {
  value: string;
  label: string;
}

export const VOICE_LANGUAGES: VoiceLanguage[] = [
  { value: 'en-IN', label: 'Mixed: Hindi, Marathi, English (detects each part)' },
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
];
