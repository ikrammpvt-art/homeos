/**
 * Languages offered in the voice window: the language spoken in the room. The server tells Lemonfox this
 * language ("Mixed" is told Hindi; see lemonfoxLanguageFor in lemonfoxSpeech.js) so that it never takes
 * Hindi for Urdu, and Lemonfox then writes the transcript in English (VOICE_TRANSCRIBER on the server).
 */
export interface VoiceLanguage {
  value: string;
  label: string;
}

export const VOICE_LANGUAGES: VoiceLanguage[] = [
  { value: 'en-IN', label: 'Spoken: Hindi, Marathi, English mixed' },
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
];
