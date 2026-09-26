/**
 * Clinical Hindi / Marathi Devanagari to English Alphabet (Roman Script) Transliterator
 * Converts Indian vernacular spoken transcripts and notes into English alphabet (Latin characters A-Z, a-z).
 */

export function containsDevanagari(text: string): boolean {
  if (!text) return false;
  return /[\u0900-\u097F]/.test(text);
}

const COMMON_CLINICAL_WORDS: Record<string, string> = {
  'डॉक्टर': 'Doctor',
  'डॉ': 'Dr.',
  'नमस्ते': 'Namaste',
  'मरीज': 'Patient',
  'पेशेंट': 'Patient',
  'तकलीफ': 'Takleef',
  'समस्या': 'Problem',
  'बीमारी': 'Beemari',
  'दर्द': 'Dard',
  'पेट': 'Pet',
  'दवा': 'Dawa',
  'दवाई': 'Dawaii',
  'गोली': 'Goli',
  'एसिडिटी': 'Acidity',
  'गैस': 'Gas',
  'जलन': 'Jalan',
  'सिरदर्द': 'Headache',
  'माथा': 'Forehead',
  'कमर': 'Kamar',
  'पीठ': 'Peeth',
  'बुखार': 'Fever',
  'खांसी': 'Khansi',
  'सर्दी': 'Sardi',
  'जुकाम': 'Jukam',
  'छींक': 'Chheenk',
  'उल्टी': 'Vomiting',
  'मतली': 'Nausea',
  'भूख': 'Bhookh',
  'प्यास': 'Pyaas',
  'नींद': 'Neend',
  'पसीना': 'Paseena',
  'कमजोरी': 'Kamjori',
  'थकान': 'Thakan',
  'घबराहट': 'Ghabrahat',
  'तनाव': 'Stress',
  'चिंता': 'Anxiety',
  'गुस्सा': 'Gussa',
  'रोना': 'Rona',
  'जोड़ों': 'Joints',
  'घुटने': 'Ghutne',
  'अकड़न': 'Stiffness',
  'खट्टी': 'Khatti',
  'डकार': 'Dakar',
  'कब्ज': 'Constipation',
  'शौच': 'Stool',
  'दस्त': 'Diarrhea',
  'पेशाब': 'Urine',
  'सुबह': 'Subah',
  'दोपहर': 'Dopahar',
  'शाम': 'Shaam',
  'रात': 'Raat',
  'ठंडा': 'Thanda',
  'गर्म': 'Garam',
  'मौसम': 'Mausam',
  'बारिश': 'Barish',
  // Marathi specific clinical words
  'त्रास': 'Traas',
  'पोटात': 'Potat',
  'डोकेदुखी': 'Dokedukhi',
  'ताप': 'Taap',
  'खोकला': 'Khokla',
  'थकवा': 'Thakwa',
  'जेवण': 'Jevan',
  'भूक': 'Bhook',
  'तहान': 'Tahaan',
  'झोप': 'Zop'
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

const DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  '।': '.', '॥': '.'
};

/**
 * Transliterates Devanagari text (Hindi / Marathi) into English Alphabet (Romanized Script).
 */
export function devanagariToEnglishAlphabet(input: string): string {
  if (!input || !containsDevanagari(input)) return input;

  let text = input;

  // 1. First pass: Replace high-frequency clinical words
  for (const [hiWord, enWord] of Object.entries(COMMON_CLINICAL_WORDS)) {
    if (text.includes(hiWord)) {
      text = text.replaceAll(hiWord, enWord);
    }
  }

  // 2. Second pass: Phonetic character-by-character transliteration
  let result = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] || '';

    if (VOWELS[ch]) {
      result += VOWELS[ch];
    } else if (CONSONANTS[ch]) {
      const c = CONSONANTS[ch];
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

  // 3. Clean up formatting
  return result
    .replace(/\s+/g, ' ')
    .replace(/\s([.,!?;:])/g, '$1')
    .trim();
}
