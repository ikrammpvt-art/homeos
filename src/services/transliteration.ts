/**
 * Clinical Hindi / Marathi Devanagari to English Alphabet (Roman Script / Hinglish) Transliterator
 * Converts Indian vernacular spoken transcripts and notes into Romanized phonetics (English alphabet A-Z, a-z)
 * WITHOUT translating the meaning into English words. When read, it sounds like Hindi/Marathi.
 */

export function containsDevanagari(text: string): boolean {
  if (!text) return false;
  return /[\u0900-\u097F]/.test(text);
}

const COMMON_CLINICAL_WORDS: Record<string, string> = {
  // Salutations & Roles
  'डॉक्टर': 'Doctor',
  'डॉ': 'Dr.',
  'नमस्ते': 'Namaste',
  'मरीज': 'Mareej',
  'पेशेंट': 'Patient',

  // Core Complaints & Clinical terms (Pure Hinglish phonetics, NOT English translation)
  'तकलीफ': 'Takleef',
  'समस्या': 'Samasya',
  'बीमारी': 'Beemari',
  'दर्द': 'Dard',
  'पेट': 'Pet',
  'दवा': 'Dawa',
  'दवाई': 'Dawaii',
  'दवाइयां': 'Dawaiyaan',
  'गोली': 'Goli',
  'एसिडिटी': 'Acidity',
  'गैस': 'Gas',
  'जलन': 'Jalan',
  'सिरदर्द': 'Sardard',
  'सरदर्द': 'Sardard',
  'सिर': 'Sir',
  'सर': 'Sar',
  'माथा': 'Maatha',
  'कमर': 'Kamar',
  'पीठ': 'Peeth',
  'बुखार': 'Bukhar',
  'खांसी': 'Khansi',
  'सर्दी': 'Sardi',
  'जुकाम': 'Jukam',
  'छींक': 'Chheenk',
  'उल्टी': 'Ulti',
  'मतली': 'Matli',
  'भूख': 'Bhookh',
  'प्यास': 'Pyaas',
  'नींद': 'Neend',
  'पसीना': 'Paseena',
  'कमजोरी': 'Kamzori',
  'थकान': 'Thakan',
  'घबराहट': 'Ghabrahat',
  'तनाव': 'Tanaav',
  'चिंता': 'Chinta',
  'गुस्सा': 'Gussa',
  'रोना': 'Rona',
  'जोड़ों': 'Jodon',
  'जोड़': 'Jod',
  'घुटने': 'Ghutne',
  'घुटना': 'Ghutna',
  'अकड़न': 'Akdan',
  'खट्टी': 'Khatti',
  'डकार': 'Dakar',
  'कब्ज': 'Kabz',
  'शौच': 'Shauch',
  'दस्त': 'Dast',
  'पेशाब': 'Peshab',
  'चक्कर': 'Chakkar',
  'खुजली': 'Khujli',
  'सूजन': 'Soojan',
  'भारीपन': 'Bhaaripan',
  'सुस्ती': 'Susti',
  'बेचैनी': 'Bechaini',

  // Conversational terms (Hinglish phonetics)
  'बहुत': 'Bahut',
  'ज्यादा': 'Zyada',
  'कम': 'Kam',
  'खराब': 'Kharab',
  'अच्छा': 'Achha',
  'अच्छी': 'Achhi',
  'अच्छे': 'Achhe',
  'नहीं': 'Nahi',
  'लगता': 'Lagta',
  'लगती': 'Lagti',
  'लगते': 'Lagte',
  'लग': 'Lag',
  'रहा': 'Raha',
  'रही': 'Rahi',
  'रहे': 'Rahe',
  'होता': 'Hota',
  'होती': 'Hoti',
  'होते': 'Hote',
  'हो': 'Ho',
  'गया': 'Gaya',
  'गई': 'Gayi',
  'गए': 'Gaye',
  'है': 'Hai',
  'हैं': 'Hain',
  'था': 'Tha',
  'थी': 'Thi',
  'थे': 'The',
  'मुझे': 'Mujhe',
  'मेरा': 'Mera',
  'मेरी': 'Meri',
  'मेरे': 'Mere',
  'हम': 'Hum',
  'आप': 'Aap',
  'तुम': 'Tum',
  'क्या': 'Kya',
  'क्यों': 'Kyun',
  'कब': 'Kab',
  'कैसे': 'Kaise',
  'कहाँ': 'Kahan',
  'कौन': 'Kaun',
  'बात': 'Baat',
  'कुछ': 'Kuch',
  'और': 'Aur',
  'लेकिन': 'Lekin',
  'क्योंकि': 'Kyunki',
  'दिन': 'Din',
  'रात': 'Raat',
  'सुबह': 'Subah',
  'दोपहर': 'Dopahar',
  'शाम': 'Shaam',
  'ठंडा': 'Thanda',
  'गर्म': 'Garam',
  'मौसम': 'Mausam',
  'बारिश': 'Baarish',
  'वक्त': 'Waqt',
  'समय': 'Samay',
  'साल': 'Saal',
  'महीना': 'Mahina',
  'हफ्ता': 'Hafta',
  'पहले': 'Pehle',
  'बाद': 'Baad',

  // Marathi specific clinical words (Hinglish / Roman Marathi)
  'त्रास': 'Traas',
  'पोटात': 'Potat',
  'डोकेदुखी': 'Dokedukhi',
  'ताप': 'Taap',
  'खोकला': 'Khokla',
  'थकवा': 'Thakwa',
  'जेवण': 'Jevan',
  'भूक': 'Bhook',
  'तहान': 'Tahaan',
  'झोप': 'Zop',
  'मळमळ': 'Malmal',
  'उलटी': 'Ulti',
  'कंबर': 'Kambar',
  'वेदना': 'Vedna',
  'कधी': 'Kadhi',
  'कसे': 'Kase',
  'केव्हा': 'Kevha',
  'खूप': 'Khoop',
  'नाही': 'Naahi',
  'आहे': 'Aahe',
  'वाटते': 'Vaat-te'
};

const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'an', 'अः': 'ah', 'ऑ': 'o', 'ॲ': 'a'
};

const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h',
  'ॅ': 'e', 'ॉ': 'o', '्': ''
};

const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'ळ': 'l', 'क्ष': 'ksh', 'त्र': 'tr', 'ज्ञ': 'gy', 'श्र': 'shr',
  'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f', 'ज़': 'z', 'क़': 'q', 'ख़': 'kh', 'ग़': 'gh'
};

// Letters with a dot below (ज़ फ़ ...) in their one-character form, and how a plain letter + nukta joins into them.
const NUKTA_JOINED: Record<string, string> = {
  '\u0915': '\u0958', '\u0916': '\u0959', '\u0917': '\u095A', '\u091C': '\u095B',
  '\u0921': '\u095C', '\u0922': '\u095D', '\u092B': '\u095E',
};
const NUKTA_SOUNDS: Record<string, string> = {
  '\u0958': 'q', '\u0959': 'kh', '\u095A': 'gh', '\u095B': 'z', '\u095C': 'd', '\u095D': 'dh', '\u095E': 'f',
};

const DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  '।': '.', '॥': '.'
};

/**
 * Transliterates Devanagari text (Hindi / Marathi) into English Alphabet (Romanized Script / Hinglish).
 * Preserves the original Hindi/Marathi words phonetically so that reading it sounds in Hindi.
 */
export function devanagariToEnglishAlphabet(input: string): string {
  if (!input || !containsDevanagari(input)) return input;

  // Speech recognition writes a dotted letter as plain letter + nukta (ज + ़). Join them first, otherwise the
  // dot is left behind on a Latin letter ("j़id").
  let text = input.replace(/([\u0915\u0916\u0917\u091C\u0921\u0922\u092B])\u093C/g, (_m, base: string) => NUKTA_JOINED[base]);

  // 1. First pass: Replace high-frequency clinical & conversational words with natural Hinglish phonetics.
  // They are written in lower case like the rest of the sentence; capitals are added at sentence starts below.
  for (const [hiWord, enWord] of Object.entries(COMMON_CLINICAL_WORDS)) {
    if (text.includes(hiWord)) {
      text = text.replaceAll(hiWord, enWord === 'Dr.' ? enWord : enWord.toLowerCase());
    }
  }

  // 2. Second pass: Phonetic character-by-character transliteration for any remaining Devanagari characters
  let result = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] || '';

    if (VOWELS[ch]) {
      result += VOWELS[ch];
    } else if (CONSONANTS[ch] || NUKTA_SOUNDS[ch]) {
      const c = CONSONANTS[ch] ?? NUKTA_SOUNDS[ch];
      if (next === '्') {
        // Halant: suppress inherent vowel
        result += c;
        i++; // skip halant
      } else if (MATRAS[next]) {
        // Matra attached
        result += c + MATRAS[next];
        i++; // skip matra
      } else if (CONSONANTS[next] || VOWELS[next] || next === ' ' || !next || DIGITS[next]) {
        // Standard consonant followed by another char or space
        result += c + (next === ' ' || !next || next === '.' || next === ',' ? '' : 'a');
      } else {
        result += c;
      }
    } else if (MATRAS[ch]) {
      result += MATRAS[ch];
    } else if (DIGITS[ch]) {
      result += DIGITS[ch];
    } else {
      result += ch;
    }
  }

  // 3. Clean up formatting, then a capital letter at the start of each sentence or line.
  return result
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\s([.,!?;:])/g, '$1')
    .trim()
    .replace(/(^|[.?!]\s+|\n)(\p{Ll})/gu, (_m, lead: string, letter: string) => lead + letter.toUpperCase());
}
