/**
 * Languages offered in the voice window: the language spoken in the room. The transcript is always in English.
 * "Mixed" means Hindi, Marathi and English mixed; any other choice tells the AI the main spoken language
 * (server: spokenLanguageName in geminiAudioTranscribe.js).
 */
export interface VoiceLanguage {
  value: string;
  label: string;
}

export const VOICE_LANGUAGES: VoiceLanguage[] = [
  { value: 'en-IN', label: 'Spoken: Hindi, Marathi, English mixed' },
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
