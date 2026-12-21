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
  'वाटते': 'Vaat-te',

  // Everyday words speech-to-text often writes, so they read the way people spell them in Hinglish.
  'में': 'Mein',
  'भी': 'Bhi',
  'मैं': 'Main',
  'हफ्ते': 'Hafte',
  'हफ़्ते': 'Hafte',
  'नाम': 'Naam',
  'यह': 'Yeh',
  'वह': 'Woh',
  'ये': 'Ye',
  'वो': 'Wo',
  'किसी': 'Kisi',
  'तरह': 'Tarah',
  'वजह': 'Wajah',
  'शायद': 'Shayad',
  'लड़का': 'Ladka',
  'लड़की': 'Ladki',
  'करते': 'Karte',
  'करता': 'Karta',
  'करती': 'Karti',
  'करना': 'Karna',
  'जाता': 'Jaata',
  'जाती': 'Jaati',
  'आता': 'Aata',
  'आती': 'Aati',
  'इसका': 'Iska',
  'इसकी': 'Iski',
  'उसका': 'Uska',
  'उसकी': 'Uski',
  'अगर': 'Agar',
  'सिर्फ': 'Sirf',
  'फिर': 'Phir',

  // English words speech-to-text writes in Devanagari when it hears them inside Hindi speech.
  'पेन': 'Pain',
  'पीरियड': 'Period',
  'पीरियड्स': 'Periods',
  'प्रॉब्लम': 'Problem',
  'प्रोब्लम': 'Problem',
  'टेंशन': 'Tension',
  'बीपी': 'BP',
  'शुगर': 'Sugar',
  'थायराइड': 'Thyroid',
  'टेस्ट': 'Test',
  'रिपोर्ट': 'Report',
  'मेडिसिन': 'Medicine',
  'टैबलेट': 'Tablet',
  'इन्फेक्शन': 'Infection',
  'एलर्जी': 'Allergy',
  'ऑपरेशन': 'Operation',
  'नॉर्मल': 'Normal',
  'हेलो': 'Hello',
  'हैलो': 'Hello',
  'हाय': 'Hi',
  'ओके': 'OK',
  'सॉरी': 'Sorry',
  'थैंक्स': 'Thanks',
  'पर्सनल': 'Personal',
  'प्रॉब्लम्स': 'Problems',
  'शेयर': 'Share',
  'स्ट्रेस': 'Stress',
  'टाइम': 'Time',
  'ब्लड': 'Blood',
  'प्रेशर': 'Pressure',
  'पॉटी': 'Potty',
  'मोशन': 'Motion',
  'लूज़': 'Loose',
  'लूज': 'Loose',
  'पाइल्स': 'Piles',
  'ब्लीडिंग': 'Bleeding',
  'कॉन्स्टिपेशन': 'Constipation',
  'ब्लोटिंग': 'Bloating',
  'यूरिन': 'Urine',
  'इन्फेक्शन्स': 'Infections',
  'फीवर': 'Fever',
  'कोल्ड': 'Cold',
  'हेडेक': 'Headache',
  'बैक': 'Back',
  'स्किन': 'Skin',
  'हेयर': 'Hair',
  'फॉल': 'Fall',
  'डैंड्रफ': 'Dandruff',
  'पिंपल्स': 'Pimples',
  'सिम्पटम्स': 'Symptoms',
  'डिप्रेशन': 'Depression',
  'एंग्जायटी': 'Anxiety',
  'एंजायटी': 'Anxiety',
  'पैनिक': 'Panic',
  'अटैक': 'Attack',
  'मूड': 'Mood',
  'स्विंग्स': 'Swings',
  'ऑफिस': 'Office',
  'ऑफ़िस': 'Office',
  'जॉब': 'Job',
  'वर्क': 'Work',
  'फैमिली': 'Family',
  'फ्रेंड': 'Friend',
  'फ्रेंड्स': 'Friends',
  'बॉयफ्रेंड': 'Boyfriend',
  'गर्लफ्रेंड': 'Girlfriend',
  'मैसेज': 'Message',
  'फोन': 'Phone',
  'फ़ोन': 'Phone',
  'मोबाइल': 'Mobile',
  'वीडियो': 'Video',
  'कॉल': 'Call',
  'स्कूल': 'School',
  'कॉलेज': 'College',
  'एग्जाम': 'Exam',
  'डाइट': 'Diet',
  'फूड': 'Food',
  'जंक': 'Junk',
  'स्पाइसी': 'Spicy',
  'ऑयली': 'Oily',
  'कॉफी': 'Coffee',
  'स्मोकिंग': 'Smoking',
  'एक्सरसाइज': 'Exercise',
  'वॉक': 'Walk',
  'जिम': 'Gym',
  'स्कैन': 'Scan',
  'सोनोग्राफी': 'Sonography',
  'हॉस्पिटल': 'Hospital',
  'क्लिनिक': 'Clinic',
  'फिगर': 'Figure',
  'आउट': 'Out',
  'बट': 'But',
  'लाइफ': 'Life',
  'यार': 'Yaar',
  'राइट': 'Right',
  'लेफ्ट': 'Left',
  'साइड': 'Side',
  'स्लीप': 'Sleep',
  'थर्स्ट': 'Thirst',
  'वॉटर': 'Water',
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
  'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm',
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
  // Whole words only ('कम' must not change the start of 'कमर'). They are written in lower case like the rest
  // of the sentence; capitals are added at sentence starts below; all-capital words (BP) stay as they are.
  // Longer words first, so 'पीरियड्स' wins over 'पीरियड'.
  const words = Object.entries(COMMON_CLINICAL_WORDS).sort((a, b) => b[0].length - a[0].length);
  for (const [hiWord, enWord] of words) {
    if (!text.includes(hiWord)) continue;
    const out = enWord === 'Dr.' || /^[A-Z]{2,}$/.test(enWord) ? enWord : enWord.toLowerCase();
    text = text.replace(new RegExp(`(?<![\u0900-\u097F])${hiWord}(?![\u0900-\u097F])`, 'g'), out);
  }

  // 2. Second pass: Phonetic character-by-character transliteration for any remaining Devanagari characters.
  // Hindi drops the silent "a" of a letter that sits between two sounded vowels: करते is "karte", not
  // "karate"; लड़का is "ladka". Rule used: drop it when the letter follows a vowel (not at a word start,
  // not inside a cluster, not right after another dropped "a") and the next letter carries its own vowel sign.
  const isConsonant = (c: string) => !!(CONSONANTS[c] || NUKTA_SOUNDS[c]);
  let result = '';
  let afterVowel = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] || '';

    if (VOWELS[ch]) {
      result += VOWELS[ch];
      afterVowel = true;
    } else if (isConsonant(ch)) {
      const c = CONSONANTS[ch] ?? NUKTA_SOUNDS[ch];
      if (next === '्') {
        // Halant: suppress inherent vowel
        result += c;
        i++; // skip halant
        afterVowel = false;
      } else if (MATRAS[next] !== undefined && next !== '्') {
        // Matra attached. A long "ee" ending a word is written "i" (galti, kisi), as people type it.
        // A nasal dot or visarga right on the letter keeps its "a": घंटा is "ghanta", not "ghnta".
        const wordEnds = !/[\u0900-\u097F]/.test(text[i + 2] || '');
        const keepsA = next === 'ं' || next === 'ँ' || next === 'ः';
        result += c + (keepsA ? 'a' : '') + (next === 'ी' && wordEnds ? 'i' : MATRAS[next]);
        i++; // skip matra
        afterVowel = true;
      } else if (isConsonant(next) || VOWELS[next]) {
        const afterNext = text[i + 2] || '';
        const nextHasVowelSign = isConsonant(next) && MATRAS[afterNext] !== undefined && afterNext !== '्'
          && !['ं', 'ँ', 'ः'].includes(afterNext);
        if (afterVowel && nextHasVowelSign) {
          result += c;
          afterVowel = false;
        } else {
          result += c + 'a';
          afterVowel = true;
        }
      } else if (DIGITS[next]) {
        result += c + 'a';
        afterVowel = true;
      } else {
        // End of a word: the silent "a" is not written.
        result += c;
        afterVowel = false;
      }
    } else if (MATRAS[ch]) {
      result += MATRAS[ch];
      afterVowel = ch !== '्';
    } else if (DIGITS[ch]) {
      result += DIGITS[ch];
      afterVowel = false;
    } else {
      result += ch;
      afterVowel = false;
    }
  }

  // 3. Clean up formatting, then a capital letter at the start of each sentence or line.
  return result
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\s([.,!?;:])/g, '$1')
    .trim()
    .replace(/(^|[.?!]\s+|\n)(\p{Ll})/gu, (_m, lead: string, letter: string) => lead + letter.toUpperCase());
}
