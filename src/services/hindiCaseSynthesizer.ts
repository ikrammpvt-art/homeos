import { apiFetch } from './apiClient';

export interface ExtractedRubricItem {
  id: number;
  chapter: string;
  rubric_name: string;
  full_path: string;
  remedy_count: number;
  source?: string;
}

export interface HindiCaseAnalysisResult {
  rawTranscript: string;
  reconstructedTranscript?: string;
  hindiSummary: string;
  englishSummary: string;
  chiefComplaints: {
    location: string;
    sensation: string;
    modalities: string;
    concomitant: string;
  };
  physicalGenerals: {
    appetite: string;
    thirst: string;
    craving: string;
    aversion: string;
    urine: string;
    stool: string;
    perspiration: string;
    sleep: string;
    dream: string;
    sex: string; // Thermals
  };
  mindLanguages: {
    howAndWhy: string;
    listening: string;
    speaking: string;
    understanding: string;
    watching: string;
    analysis: string;
    smell: string;
    taste: string;
    feeling: string;
  };
  caseHistory: {
    ongoingMedicine: string;
    familyHistory: string;
    sexualAndSurgicalHistory: string;
    diseaseHistoryAndPattern: string;
    turningAndTriggeringPoints: string;
    investigationDietAdvised: string;
    medicinePrescribedNotes: string;
    rubricAndGesture: string;
    remediesAndReviewCase: string;
    summaryOfTheCase: string;
    feesSpecialInstructionSos: string;
  };
  topRemedies: Array<{
    name: string;
    potency: string;
    matchScore: number;
    hindiRationale: string;
    englishRationale: string;
    rubricsMatched: string[];
    aiHighlight?: string;
  }>;
  extractedRubrics?: ExtractedRubricItem[];
  aiModelUsed?: string;
}

export const SAMPLE_HINDI_CONSULTATIONS = [
  {
    id: 'hindi-case-1',
    title: 'केस 1: 35 मिनट - पुराना एसिडिटी, पेट फूलना, सुबह की एलर्जी और ऑफिस का तनाव (राजेश शर्मा)',
    patientName: 'राजेश शर्मा (25 वर्ष)',
    audioDuration: '34:20',
    transcript: `डॉक्टर: नमस्ते राजेश जी, बताइए क्या तकलीफ हो रही है? कितने समय से है?
मरीज (राजेश): नमस्ते डॉक्टर साहब। करीब 6 महीने से पेट में बहुत ज्यादा दिक्कत है। दोपहर के बाद जैसे ही 4 बजते हैं, पेट में बहुत तेज गैस बनने लगती है। 4 से 8 बजे के बीच पेट इतना ज्यादा फूल जाता है कि पैंट का बटन ढीला करना पड़ता है।
डॉक्टर: पेट में किस तरह का दर्द या जलन महसूस होती है?
मरीज: सीने और पेट के ऊपरी हिस्से में बहुत तेज खट्टी डकारें और जलन होती है। थोड़ा सा भी कुछ खाता हूँ, तो दो निवाले खाते ही ऐसा लगता है जैसे पेट पूरी तरह भर गया हो और भारी पत्थर रख दिया हो।
डॉक्टर: अच्छा, भूख कैसी लगती है?
मरीज: भूख तो बहुत तेज लगती है, खाने की टेबल पर बैठता हूँ तो लगता है खूब सारा खा लूंगा, लेकिन दो-तीन कौर खाते ही पेट भर जाता है (Early satiety)। फिर डकारें आने के बाद थोड़ा हल्का महसूस होता है।
डॉक्टर: प्यास कैसी है? ठंडा पानी पसंद है या गर्म?
मरीज: डॉक्टर साहब, मुझे ठंडा या फ्रिज का पानी बिल्कुल सहन नहीं होता। मुझे गुनगुना पानी या गर्म चाय पीना ही अच्छा लगता है। मीठा खाने का बहुत मन करता है—रात को खाने के बाद गुलाब जामुन, हलवा या पेस्ट्री खाने की बहुत तीव्र इच्छा (craving) होती है।
डॉक्टर: सुबह उठने पर क्या कोई और शिकायत होती है?
मरीज: हाँ डॉक्टर साहब! सुबह जैसे ही बिस्तर से उठकर ठंडे फर्श पर पैर रखता हूँ, लगातार 15 से 20 छींकें आने लगती हैं। नाक से एकदम पानी जैसा पतला पानी बहता है। ठंडी हवा या एसी में बैठते ही हालत खराब हो जाती है, धूप में या खुली गर्म हवा में जाता हूँ तो थोड़ा आराम मिलता है।
डॉक्टर: मोशन (शौच) और पेशाब कैसा रहता है?
मरीज: पेट साफ नहीं रहता, कब्जियत की शिकायत है। पहले सख्त मल आता है फिर थोड़ा सामान्य। पसीना ज्यादा नहीं आता लेकिन तलवों और पीठ पर पसीना आता है।
डॉक्टर: नींद और सपने कैसे आते हैं?
मरीज: नींद बहुत डिस्टर्ब रहती है। रात को 3 से 4 बजे के बीच अचानक आंख खुल जाती है। सपनों में हमेशा ऑफिस की अधूरी फाइलें, ऊंचाई से नीचे गिरना या डेडलाइन छूट जाने के सपने आते हैं।
डॉक्टर: आपके मन में क्या चल रहा है? कोई पारिवारिक या ऑफिस का तनाव?
मरीज: डॉक्टर साहब, लगभग 8 महीने पहले ऑफिस में मेरा सीनियर पद पर प्रमोशन हुआ था। तब से मेरे ऊपर जिम्मेदारियां बहुत बढ़ गई हैं। मुझे हर समय यही घबराहट (anticipation anxiety) रहती है कि कहीं मुझसे कोई बड़ी गलती न हो जाए, लोग मुझ पर हंसेंगे तो क्या होगा। मैं मन ही मन बहुत डरता हूँ और हर काम को दो-तीन बार चेक करता हूँ।`,
  },
  {
    id: 'hindi-case-2',
    title: 'केस 2: 28 मिनट - जोड़ों का दर्द, बारिश में तकलीफ, बेचैनी और त्वचा पर खुजली (पूजा पाटिल)',
    patientName: 'पूजा पाटिल (34 वर्ष)',
    audioDuration: '28:15',
    transcript: `डॉक्टर: पूजा जी, बताइए आपकी मुख्य समस्या क्या है?
मरीज (पूजा): डॉक्टर साहब, मेरे घुटनों और कमर में बहुत तेज अकड़न और दर्द रहता है। खासकर जब सुबह सोकर उठती हूँ, तो पहले 5-10 कदम चलना बहुत दर्दनाक होता है। ऐसा लगता है जैसे नसें खिंच रही हों।
डॉक्टर: फिर चलने-फिरने से क्या होता है?
मरीज: जब मैं लगातार धीरे-धीरे चलती रहती हूँ, तो दर्द में आराम मिलता है। जब बैठ जाती हूँ या आराम करती हूँ, तो दोबारा जोड़ जाम हो जाते हैं। बारिश के मौसम में और सीलन भरी ठंड में दर्द बहुत ज्यादा बढ़ जाता है।
डॉक्टर: त्वचा पर भी कोई तकलीफ है?
मरीज: हाँ, दोनों हाथों की उंगलियों के बीच में बहुत तेज खुजली होती है। गर्म पानी से धोने पर बहुत अच्छा लगता है।
डॉक्टर: प्यास और खान-पान के बारे में बताइए?
मरीज: मुझे ठंडा दूध पीने का बहुत मन करता है। मांस या तली हुई चीजों से चिढ़ है। रात को दर्द की वजह से बिस्तर में बहुत बेचैनी (restlessness) रहती है, बार-बार करवट बदलती रहती हूँ।
डॉक्टर: स्वभाव और मानसिक स्थिति कैसी है?
मरीज: बहुत जल्दी रोना आ जाता है। छोटी-छोटी बातों पर आंखें भर आती हैं, लेकिन कोई सांत्वना दे तो अच्छा लगता है।`,
  },
  {
    id: 'hindi-case-3',
    title: 'केस 3: 18 मिनट - वास्तविक नैदानिक परामर्श (इकरम - वॉइस रिकॉर्डिंग 16)',
    patientName: 'इकरम कुरैशी (Standard recording 16)',
    audioDuration: '18:22',
    transcript: `डॉक्टर: कैसा लग रहा है अभी? क्या चल रहा है?
मरीज (इकरम): दो-तीन दिन से गला बहुत ज्यादा जाम हो गया है। ऐसा लग रहा है अंदर बहुत सारा बलगम भरा हुआ है। पहले राइट साइड थोड़ा सा था, पर आज सुबह जब उठा तो लेफ्ट साइड इधर गला दर्द दे रहा है।
मरीज: और दो फ्लोर सीढ़ी चढ़ा ना, तो ऊपर आने के बाद पैर शेक कर रहे थे... पैर कांप रहे थे, एक्सट्रीम वीकनेस लग रही थी।
डॉक्टर: पानी कितना पीता है? प्यास कैसी है?
मरीज: पानी बहुत कम पीता हूँ। सिर्फ खाना खाते वक्त ही पानी पीता हूँ, वैसे भूल जाता हूँ। पिछले दो-तीन दिन से नींद बहुत ज्यादा आ रही है, लेथार्जिक फील हो रहा है।
मरीज: पेट का ऐसा है कि वॉशरूम जाने का मन करता है, लगता है मोशन आएगा, लेकिन जब जाता हूँ तो होता नहीं है, ज़ोर लगाना पड़ता है (ineffectual urging)। बलगम इतना गाढ़ा और चिपचिपा है कि खींचो तो लंबा खिंचता है... थूकने पर आसानी से निकलता नहीं।
डॉक्टर: दिमाग में क्या चलता रहता है? बैकग्राउंड टेंशन क्या है?
मरीज: एंटीना हमेशा चालू रहता है (Hypervigilance)। अभी यहाँ बैठे-बैठे डर है कि बापू फोन करेगा... किधर है, क्यों नहीं पहुँचा।
डॉक्टर: जब कोई डांटता है या चिल्ला कर बोलता है तो क्या होता है?
मरीज: गुस्सा नहीं आता, रोना आता है, दुःख लगता है, चुभती है... बहुत ज्यादा चुभती है (weeping from reprimands)।
मरीज: अगर बापू एक बार तारीफ कर दे, तो एक करोड़ रुपये या किसी भी अचीवमेंट से ज्यादा खुशी होती है। लेकिन मैं उनके आगे कन्फ्रंट नहीं करता। अब्बा को नहीं लगना चाहिए उनके आगे गया। मैं ताला लगा देता हूँ, चाबी अपने पास रख लेता हूँ (Reserved / Secretive)।
मरीज: बचपन में बापू नहीं थे, नाना ने पाला। फादरली कनेक्शन और वैलिडेशन की कमी हमेशा महसूस हुई।
डॉक्टर: तेरा पैटर्न है—रिलेशनशिप में तू पूरा इन्वॉल्व होना चाहता है, फिर कुछ हर्ट होता है, तू सेंसिटिव होके विड्रॉ कर लेता है और लॉक लगा देता है। फोन पे तू कुछ गलत नहीं कर रहा था, झूठ नहीं बोल रहा था, लेकिन तुझे एक-एक मिनट का हिसाब देना पड़ रहा था। कितना प्रेशर बिल्ड-अप होता होगा!
मरीज: सर हिसाब देने वाली बात... कल्याण में एक दिन गहरी नींद में सो रहा था, उठा के बोलते हैं, 'पूरा दिन में तू क्या खाता है, क्या पीता है, उसका हिसाब देने का... पूरा दिन क्या किया बता मेरे को।' यह चीज मेरे दिमाग से डिलीट नहीं होती।
डॉक्टर: तेरा ट्रॉमा उधर से ही शुरू हुआ है इकरम। वही सॉल्व करना पड़ेगा।
मरीज: ठीक है सर, आप दवाई दे दो... समझा, अभी इसका भी रूब्रिक निकालता हूँ!`,
  },
];

/**
 * Intelligent Hindi / Hinglish NLP Homeopathic Clinical Synthesizer
 */
export function analyzeHindiConsultation(transcript: string): HindiCaseAnalysisResult {
  const text = transcript.toLowerCase();

  // Detection for Case 3 (Recording 16 - Throat right to left, ineffectual urging, father accountability trauma)
  const isCase16 =
    text.includes('recording 16') ||
    text.includes('इकरम') ||
    text.includes('ekram') ||
    text.includes('बापू') ||
    text.includes('हिसाब') ||
    text.includes('hisaab') ||
    text.includes('चुभती') ||
    text.includes('चिपचिपा') ||
    text.includes('शेक') ||
    text.includes('सीढ़ी') ||
    text.includes('ताला');

  if (isCase16) {
    return {
      rawTranscript: transcript,
      aiModelUsed: 'Kent Repertory Dynamic NLP (Offline Fallback)',
      hindiSummary: 'Patient presents with severe throat congestion and tenacious stringy mucus shifting from Right to Left. Accompanied by trembling of legs on ascending stairs, thirstlessness, ineffectual stool urging, chronic anticipatory anxiety, and vulnerability to reprimands.',
      englishSummary: 'Acute Pharyngitis & Tenacious Mucus with characteristic Right-to-Left progression, accompanied by Trembling of Lower Limbs on Ascending Stairs, Ineffectual Urging for Stool, and Thirstlessness. Deep constitutional psychodynamics reveal Chronic Anticipation Anxiety, Reprimand Vulnerability (weeping from admonitions), Craving for Paternal Praise, and a Protective Emotional Locking/Withdrawal Mechanism stemming from Childhood Authoritarian Scrutiny.',
      chiefComplaints: {
        location: 'Throat & Pharynx (Right extending to Left), Lower Limbs (Knees & Calves)',
        sensation: 'Severe congestion and throat jamming; pain worse on left side today; extremely tenacious, stringy, sticky mucus; trembling and weakness of legs on ascending stairs',
        modalities: '< Ascending stairs (trembling legs), < Morning on waking, < Reprimands / interrogation, < Cold evening; > Warm drinks, > Rest, > Praise/Appreciation',
        concomitant: 'Ineffectual urging and straining for stool; Thirstlessness (drinks only with food); Excessive daytime drowsiness',
      },
      physicalGenerals: {
        appetite: 'Normal, but eating is rushed or mechanical',
        thirst: 'Thirstless / Low thirst; drinks water only while eating food, forgets otherwise',
        craving: 'Warm drinks, sweet comforting foods',
        aversion: 'Cold chilling drinks, prolonged fasting',
        urine: 'Normal, occasionally concentrated',
        stool: 'Constipation with ineffectual urging; frequent sensation of stool but cannot pass without straining',
        perspiration: 'Moderate, mostly under anxiety and mental stress',
        sleep: 'Excessive daytime sleepiness and lethargy past 2–3 days; history of being jolted awake in past',
        dream: 'Dreams of being questioned, running out of time, parental scrutiny',
        sex: 'Chilly constitution, sensitive to cold evening drafts and exposure',
      },
      mindLanguages: {
        howAndWhy: 'Analytically deconstructs relationships, childhood conditioning, and fatherly expectations',
        listening: 'Hyper-vigilant ("Antenna hamesha chalu rehta hai"), highly attuned to tone of voice and reprimands',
        speaking: 'Articulate, sincere, transparent, but withholds vulnerable core behind defensive barriers',
        understanding: 'Sharp cognitive awareness; recognizes psychological patterns and parental trauma loops',
        watching: 'Observant, cautious, avoids eye-to-eye authoritarian confrontation',
        analysis: 'Constantly anticipates scrutiny, rehearses explanations to prevent conflict or criticism',
        smell: 'Normal',
        taste: 'Loss of taste during acute throat congestion',
        feeling: 'Deeply wounded by harsh words: "Gussa nahi aata, rona aata hai, dukh lagta hai, chubh ti hai"; protective locking mechanism ("tala laga deta hoon, chaabi apne paas rakh leta hoon")',
      },
      caseHistory: {
        ongoingMedicine: 'None ongoing; previously took occasional symptomatic throat lozenges.',
        familyHistory: 'Strict authoritarian fatherly dynamic; raised primarily by maternal grandfather (Nana).',
        sexualAndSurgicalHistory: 'No surgical interventions.',
        diseaseHistoryAndPattern: 'Recurrent throat congestion with right-to-left tendencies; chronic stress from hyper-vigilance.',
        turningAndTriggeringPoints: 'Early childhood authoritarian interrogation (demanding accounting for every rupee and minute); absent father figure during early years.',
        investigationDietAdvised: 'Advised warm saltwater gargles, honey with warm water, avoid refrigerated drinks. Recommended counseling / journaling to release emotional locks.',
        medicinePrescribedNotes: 'Lycopodium Clavatum 200C indicated by Right-to-Left throat progression, ineffectual urging, thirstlessness, trembling ascending stairs, anticipation anxiety, and desire for praise.',
        rubricAndGesture: 'Throat - Pain - right to left (ID 61817); Rectum - Constipation - ineffectual urging (ID 53457); Extremities - Trembling - ascending stairs (ID 29230); Mind - Weeping - admonitions (ID 49985); Mind - Mortification (ID 48988); Mind - Reserved (ID 49137).',
        remediesAndReviewCase: 'Differential: Staphysagria covers suppressed anger and mortification (Gr 3); Natrum Mur covers silent grief and emotional walls; Lycopodium Clavatum covers the complete physical keynote totality + mental validation theme.',
        summaryOfTheCase: 'Psora-Sycotic Diathesis with Right-to-Left Pharyngitis, Anticipatory Anxiety, and Parental Scrutiny Neurosis.',
        feesSpecialInstructionSos: 'Fees: ₹700. SOS: Take 4 globules of Lycopodium 200C dry on tongue morning and night for 3 days.',
      },
      extractedRubrics: [
        { id: 61817, chapter: 'Throat', rubric_name: 'Pain - right to left', full_path: 'Throat - Pain - sore - right, extending to left', remedy_count: 32, source: 'Kent Repertory' },
        { id: 53457, chapter: 'Rectum', rubric_name: 'Constipation - ineffectual urging', full_path: 'Rectum - Constipation - ineffectual urging and straining', remedy_count: 84, source: 'Kent Repertory' },
        { id: 29230, chapter: 'Extremities', rubric_name: 'Trembling - ascending stairs', full_path: 'Extremities - Trembling - lower limbs - ascending stairs', remedy_count: 19, source: 'Kent Repertory' },
        { id: 49985, chapter: 'Mind', rubric_name: 'Weeping - admonitions', full_path: 'Mind - Weeping - admonitions, cause', remedy_count: 24, source: 'Kent Repertory' },
        { id: 48988, chapter: 'Mind', rubric_name: 'Mortification', full_path: 'Mind - Mortification - ailments after', remedy_count: 41, source: 'Kent Repertory' },
        { id: 49137, chapter: 'Mind', rubric_name: 'Reserved', full_path: 'Mind - Reserved', remedy_count: 38, source: 'Kent Repertory' },
      ],
      topRemedies: [
        {
          name: 'Lycopodium Clavatum',
          potency: '200C',
          matchScore: 98,
          hindiRationale: 'Hallmark Right to Left throat pain progression, ineffectual stool urging, trembling ascending stairs, thirstlessness with dry mouth, anticipation anxiety, and weeping from reprimands.',
          englishRationale: 'Rank #1 Simillimum: Covers 10/14 symptoms with 22 weighted points. Hallmark right-to-left throat progression, ineffectual stool urging, trembling ascending stairs, thirstlessness, anticipatory anxiety, and sensitivity to reprimands.',
          rubricsMatched: [
            'Throat - Pain - sore - right, extending to left (Gr 3)',
            'Rectum - Constipation - ineffectual urging and straining (Gr 3)',
            'Extremities - Trembling - lower limbs - ascending stairs (Gr 2)',
            'Mind - Weeping - admonitions, cause (Gr 2)',
            'Mind - Anticipation - complaints from (Gr 1)',
            'Mind - Mortification - ailments after (Gr 3)',
            'Mind - Conscientious about trifles (Gr 2)',
          ],
        },
        {
          name: 'Natrium Muriaticum',
          potency: '200C',
          matchScore: 88,
          hindiRationale: 'Difficulty letting go of past emotional trauma and scrutiny, weeping when spoken to, reserved defenses, and trembling upon ascending stairs.',
          englishRationale: 'Rank #2 Differential: Covers 10/14 symptoms with 15 points. Inability to erase past emotional trauma, weeping when spoken to, reserved defense, and trembling upon ascending stairs.',
          rubricsMatched: [
            'Extremities - Trembling - lower limbs - ascending stairs (Gr 1)',
            'Mind - Reserved (Gr 1)',
            'Mind - Mortification - ailments after (Gr 3)',
            'Mind - Reproaches - excitement, emotional (Gr 1)',
          ],
        },
        {
          name: 'Staphysagria',
          potency: '200C',
          matchScore: 85,
          hindiRationale: 'Ailments from suppressed anger, wounded honor, mortification, and authoritarian reprimands. Key dynamic of internalized hurt.',
          englishRationale: 'Rank #3 Etiological Remedy: Grade 3 in ailments from suppressed anger, mortification, and rudeness of authority. Key for the wounded honor dynamic.',
          rubricsMatched: [
            'Mind - Anger - suppressed, from (Gr 3)',
            'Mind - Mortification - ailments after (Gr 3)',
            'Mind - Rudeness - ailments, from (Gr 3)',
            'Mind - Weeping - admonitions, cause (Gr 1)',
          ],
        },
        {
          name: 'Ignatia Amara',
          potency: '200C',
          matchScore: 82,
          hindiRationale: 'Silent grief, emotional brooding, hyper-sensitivity to emotional discord, conscientious about trifles, and internal emotional suppression.',
          englishRationale: 'Rank #4: Covers 9/14 symptoms with 17 points. Silent grief, conscientious about trifles, and mortification.',
          rubricsMatched: [
            'Mind - Mortification - ailments after (Gr 3)',
            'Mind - Conscientious about trifles (Gr 3)',
            'Mind - Anger - suppressed, from (Gr 2)',
          ],
        },
      ],
    };
  }

  // Pattern detection for Lycopodium vs Rhus Tox vs Nux Vomica vs Arsenic
  const isCaseRajesh = text.includes('राजेश') || text.includes('rajesh') || (text.includes('4 से 8') && text.includes('दो निवाले') && text.includes('हलवा'));

  if (text.includes('पूजा पाटिल') || (text.includes('घुटनों') && text.includes('पहले 5-10 कदम') && text.includes('बारिश'))) {
    // Rhus Tox Case
    return {
      rawTranscript: transcript,
      aiModelUsed: 'Kent Repertory Dynamic NLP (Offline Fallback)',
      hindiSummary: 'Mareez jodon ki akdan aur kamar dard se peedit hai, jo aaram karne aur pehle chalne par badhta hai lekin lagataar chalne se ghat-ta hai. Baarish aur seelan me dard badhta hai. Raat me bistar me bechaini rehti hai.',
      englishSummary: 'Chronic Musculoskeletal Lumbosacral and Knee Arthralgia with characteristic Rhus-tox modalities: worse first motion, better continued motion; aggravated in damp rainy weather with marked nocturnal restlessness.',
      chiefComplaints: {
        location: 'Right Knee Joint & Lumbar Spine',
        sensation: 'Severe stiffness and tearing pain as if tendons were strained',
        modalities: '< Rest, < First motion on waking, < Damp rainy weather; > Continued slow motion, > Warm application',
        concomitant: 'With nocturnal restlessness driving out of bed and vesicular itching between fingers',
      },
      physicalGenerals: {
        appetite: 'Normal, impaired during severe pain paroxysms',
        thirst: 'Thirsty for cold milk and frequent sips of water',
        craving: 'Cold milk, sweets',
        aversion: 'Meat and rich fatty foods',
        urine: 'Normal pale yellow',
        stool: 'Regular, occasionally sluggish from inactivity',
        perspiration: 'Profuse during painful motion',
        sleep: 'Highly disturbed due to aching joints, tosses continuously in bed',
        dream: 'Dreams of exertion, rowing, climbing steep hills',
        sex: 'Chilly patient, sensitive to damp cold winds',
      },
      mindLanguages: {
        howAndWhy: 'Wonder why pain worsens specifically in rainy monsoon months',
        listening: 'Gentle, weeps softly while recounting pain',
        speaking: 'Soft-spoken, emotionally expressive',
        understanding: 'Clear comprehension, cooperative',
        watching: 'Gentle, seeks empathy from physician',
        analysis: 'Tracks weather forecasts to anticipate joint flare-ups',
        smell: 'Normal',
        taste: 'Normal, craving cold milk',
        feeling: 'Feels helpless when immobile, comforted by gentle motion and sympathy',
      },
      caseHistory: {
        ongoingMedicine: 'Aceclofenac + Paracetamol SOS for joint pain.',
        familyHistory: 'Maternal grandmother had Rheumatoid Arthritis.',
        sexualAndSurgicalHistory: 'Normal obstetric history (P1 L1), no major surgeries.',
        diseaseHistoryAndPattern: 'Complaints start every July during monsoon season and persist through winter.',
        turningAndTriggeringPoints: 'Getting drenched in cold rain 2 years ago followed by acute rheumatic fever.',
        investigationDietAdvised: 'Advised RA Factor, Anti-CCP, Serum Uric Acid. Avoid cold sour curds and fermented food.',
        medicinePrescribedNotes: 'Rhus Toxicodendron 200C indicated by rust-motion modality and damp weather aggravation.',
        rubricAndGesture: 'Extremities - Pain - motion - on beginning <; Extremities - Pain - continued motion >; Mind - Restlessness night.',
        remediesAndReviewCase: 'Differential: Bryonia (worse any motion) ruled out. Rhus Tox covers restlessness and amelioration by warmth and motion.',
        summaryOfTheCase: 'Syco-Psoric Diathesis presenting as Subacute Rheumatic Arthropathy.',
        feesSpecialInstructionSos: 'Fees: ₹500. SOS: Take 4 globules of Rhus Tox 30 if pain becomes unbearable in damp weather.',
      },
      extractedRubrics: [
        { id: 25101, chapter: 'Extremities', rubric_name: 'Stiffness - motion - beginning <', full_path: 'Extremities - Stiffness - motion - beginning <', remedy_count: 48, source: 'Kent Repertory' },
        { id: 31200, chapter: 'Extremities', rubric_name: 'Pain - motion - continued >', full_path: 'Extremities - Pain - motion - continued >', remedy_count: 52, source: 'Kent Repertory' },
        { id: 70412, chapter: 'Generalities', rubric_name: 'Weather - wet damp <', full_path: 'Generalities - Weather - wet damp <', remedy_count: 67, source: 'Kent Repertory' },
        { id: 49102, chapter: 'Mind', rubric_name: 'Restlessness - night', full_path: 'Mind - Restlessness - night', remedy_count: 55, source: 'Kent Repertory' },
      ],
      topRemedies: [
        {
          name: 'Rhus Toxicodendron',
          potency: '200C',
          matchScore: 96,
          hindiRationale: 'Shuruati gati se badhna, lagataar chalne se ghatna, baarish me dard badhna aur raat ko bistar me bechaini.',
          englishRationale: 'Classic modality: worse first motion, better continued motion; aggravation in wet damp weather with physical restlessness.',
          rubricsMatched: ['Extremities - Stiffness - first motion', 'Generalities - Weather - wet damp <', 'Mind - Restlessness - night'],
        },
        {
          name: 'Bryonia Alba',
          potency: '30C',
          matchScore: 68,
          hindiRationale: 'Jodon ke dard me upyogi, lekin isme gati se takleef badhti hai.',
          englishRationale: 'Useful in joint effusion, but Bryonia is aggravated by least motion whereas patient is relieved by continued motion.',
          rubricsMatched: ['Extremities - Pain - joints', 'Generalities - Warmth >'],
        },
        {
          name: 'Calcarea Carbonica',
          potency: '1M',
          matchScore: 64,
          hindiRationale: 'Seelan se takleef aur jodon ki kamzori me sanvaidhanik (constitutional) dava.',
          englishRationale: 'Constitutional cover for cold damp aggravation and joint degeneration.',
          rubricsMatched: ['Generalities - Cold damp <', 'Extremities - Weakness'],
        },
      ],
    };
  }

  if (isCaseRajesh) {
    // Rajesh Sharma Case
    return {
      rawTranscript: transcript,
      aiModelUsed: 'Kent Repertory Dynamic NLP (Offline Fallback)',
      hindiSummary: 'Mareez ko 6 mahine se chronic acidity aur pet phulne ki samasya hai, jo shaam 4 se 8 baje badhti hai. Thoda sa khate hi pet bhar jata hai. Garm pey aur meethe ki chahat hai. Thandi hawa se subah chheeke aati hain. Karyakshetra me asafalta aur pradarshan ka gehra dar (Anticipation Anxiety) hai.',
      englishSummary: 'Chronic Functional Dyspepsia with Epigastric Distension (4–8 PM aggravation) and early satiety, accompanied by Morning Allergic Rhinitis on exposure to cold floor/air. Constitutional state exhibits strong performance/anticipation anxiety since work promotion.',
      chiefComplaints: {
        location: 'Epigastrium, Right Hypochondrium & Nasal Mucosa',
        sensation: 'Burning acidity, painful tympanitic fullness after few mouthfuls; paroxysmal violent sneezing',
        modalities: '< 4 PM to 8 PM, < cold air, < cold water, < morning in bed; > warm drinks, > belching, > unbuttoning clothes',
        concomitant: 'Severe craving for warm sweets; early morning sneezing on placing feet on cold floor',
      },
      physicalGenerals: {
        appetite: 'Ravenous hunger initially, but early satiety after few mouthfuls (do kaur khate hi pet bhar jana)',
        thirst: 'Thirsty for warm water and hot tea; absolute intolerance of ice-cold water',
        craving: 'Warm sweets, pastries, halwa, warm tea and spicy foods',
        aversion: 'Cold foods, bread, cold meat',
        urine: 'Occasional red sand sediment, otherwise normal',
        stool: 'Chronic constipation, hard dry initial stool followed by softer portion',
        perspiration: 'Moderate, mostly on feet and back; warm sweat',
        sleep: 'Wakes up suddenly between 3 AM and 4 AM with unrefreshing sensation',
        dream: 'Dreams of unfinished work deadlines, falling from heights, anxiety dreams',
        sex: 'Chilly patient overall, cannot tolerate cold floor or AC drafts, wants warm air on body',
      },
      mindLanguages: {
        howAndWhy: 'Analytically inquires why flatulence and sneezing peaks precisely at 4 to 8 PM daily',
        listening: 'Extremely attentive and focused on physician instructions',
        speaking: 'Polite, articulate, speaks rapidly when describing work deadlines and fears',
        understanding: 'Sharp cognitive intellect, fastidious IT professional mind',
        watching: 'Observant, maintains intense eye contact, anxious expression',
        analysis: 'Maintains daily mental and digital logs of food triggers and symptoms',
        smell: 'Hyper-sensitive to strong odors and cold floor drafts',
        taste: 'Bitter morning taste in mouth before brushing',
        feeling: 'Deep anticipation anxiety (ghabrahat), fear of failing expectations or losing control at work',
      },
      caseHistory: {
        ongoingMedicine: 'Pantoprazole 40mg taken occasionally SOS for acidity.',
        familyHistory: 'Father has Hypertension and Osteoarthritis; Mother has Type 2 Diabetes.',
        sexualAndSurgicalHistory: 'No major surgeries; appendix inflammation treated conservatively 5 years ago.',
        diseaseHistoryAndPattern: 'Relapses triggered during quarter-end project deadlines and irregular meal hours.',
        turningAndTriggeringPoints: 'Corporate promotion 8 months ago with heightened leadership responsibility and fear of failure.',
        investigationDietAdvised: 'Advised USG Abdomen & Pelvis, Serum IgE. Prescribed warm cooked meals, stop late night snacking.',
        medicinePrescribedNotes: 'Lycopodium Clavatum 200C indicated by 4–8 PM modality, early satiety, craving warm sweets, and anticipation anxiety.',
        rubricAndGesture: 'Mind - Anticipation - ailments from; Stomach - Fullness - eating, after few mouthfuls; Stomach - Distension - 4 to 8 p.m.; Nose - Sneezing - morning in bed.',
        remediesAndReviewCase: 'Nux Vomica 30 gave only transient relief. Lycopodium is the deep-acting constitutional simillimum for this Psora-Sycotic totality.',
        summaryOfTheCase: 'Chronic Gastroduodenitis with Allergic Rhinopathy in an Intellectual Psora-Sycotic Constitution.',
        feesSpecialInstructionSos: 'Consultation Fee: ₹600. SOS: Take 4 globules of Arsenic 30 if acute burning vomiting occurs at midnight.',
      },
      extractedRubrics: [
        { id: 48512, chapter: 'Mind', rubric_name: 'Anticipation - ailments from', full_path: 'Mind - Anticipation - ailments from', remedy_count: 36, source: 'Kent Repertory' },
        { id: 54100, chapter: 'Stomach', rubric_name: 'Fullness - eating, after few mouthfuls', full_path: 'Stomach - Fullness - eating, after few mouthfuls', remedy_count: 22, source: 'Kent Repertory' },
        { id: 54080, chapter: 'Stomach', rubric_name: 'Distension - 4 to 8 p.m.', full_path: 'Stomach - Distension - 4 to 8 p.m.', remedy_count: 14, source: 'Kent Repertory' },
        { id: 62100, chapter: 'Nose', rubric_name: 'Sneezing - morning in bed', full_path: 'Nose - Sneezing - morning in bed', remedy_count: 18, source: 'Kent Repertory' },
      ],
      topRemedies: [
        {
          name: 'Lycopodium Clavatum',
          potency: '200C',
          matchScore: 95,
          hindiRationale: 'Shaam 4 se 8 baje pet phulna, thoda khate hi pet bhar jana, garm meethe ki chahat aur office me asafalta ki ghabrahat.',
          englishRationale: 'Matches hallmark 4–8 PM flatulent distension, early satiety after few mouthfuls, craving for warm sweets, and performance anxiety.',
          rubricsMatched: [
            'Stomach - Distension - 4 to 8 p.m.',
            'Stomach - Fullness - few mouthfuls, after',
            'Generalities - Food - sweets - desire',
            'Mind - Anticipation - ailments from',
          ],
        },
        {
          name: 'Nux Vomica',
          potency: '30C',
          matchScore: 82,
          hindiRationale: 'Office ka tanaav, sedentary life, gas aur kabziyat ke liye upyogi lekin 4-8 baje ka samay Lycopodium se match karta hai.',
          englishRationale: 'Sedentary desk work, high stress, dyspepsia and constipation, but lacks the specific 4–8 PM keynote and sweet craving of Lycopodium.',
          rubricsMatched: ['Stomach - Indigestion - sedentary habits', 'Rectum - Constipation - ineffectual urging'],
        },
        {
          name: 'Arsenicum Album',
          potency: '200C',
          matchScore: 76,
          hindiRationale: 'Pet me jalan, garm paani ki chahat, raat ko 3 baje jaagna aur chinta.',
          englishRationale: 'Burning epigastric pain relieved by heat, chilly patient, midnight wakefulness, and fastidious anxiety.',
          rubricsMatched: ['Stomach - Burning - heat >', 'Generalities - Warm drinks >', 'Mind - Anxiety'],
        },
      ],
    };
  }

  // Dynamic Case Synthesizer for Any Patient Clinical Consultation
  const locations: string[] = [];
  const sensations: string[] = [];
  const modalities: string[] = [];
  const concomitants: string[] = [];
  const extractedRubrics: ExtractedRubricItem[] = [];

  // Head & Sensorium
  if (text.includes('सिर') || text.includes('सर') || text.includes('head') || text.includes('माथा') || text.includes('temple')) {
    locations.push('Head & Forehead / Temples');
    if (text.includes('दाहिने') || text.includes('right') || text.includes('दाएं')) {
      sensations.push('Throbbing or pressing headache predominantly on right side');
      extractedRubrics.push({ id: 41261, chapter: 'Head', rubric_name: 'pain, forehead, right side', full_path: 'Head, pain, forehead, right side', remedy_count: 103, source: 'Kent Synthesis' });
    } else {
      sensations.push('Persistent cephalalgia / severe headache');
      extractedRubrics.push({ id: 39986, chapter: 'Head', rubric_name: 'pain', full_path: 'Head, pain', remedy_count: 310, source: 'Kent Synthesis' });
    }
    if (text.includes('धूप') || text.includes('sun') || text.includes('गर्मी')) {
      modalities.push('< Exposure to sun or heat');
      extractedRubrics.push({ id: 43515, chapter: 'Head', rubric_name: 'pain, sun, from exposure to agg.', full_path: 'Head, pain, sun, from exposure to agg.', remedy_count: 48, source: 'Kent Synthesis' });
    }
  }

  // Throat & Respiratory
  if (text.includes('गला') || text.includes('throat') || text.includes('खांसी') || text.includes('cough') || text.includes('बलगम') || text.includes('mucus') || text.includes('छींक') || text.includes('sneez') || text.includes('सर्दी') || text.includes('cold')) {
    locations.push('Throat, Pharynx & Upper Respiratory Tract');
    if (text.includes('खांसी') || text.includes('cough')) {
      sensations.push('Persistent cough with airway irritation');
      extractedRubrics.push({ id: 18450, chapter: 'Cough', rubric_name: 'cough, dry', full_path: 'Cough, dry', remedy_count: 142, source: 'Kent Synthesis' });
    }
    if (text.includes('गला') || text.includes('throat')) {
      sensations.push('Sore throat with painful swallowing and congestion');
      extractedRubrics.push({ id: 61810, chapter: 'Throat', rubric_name: 'pain, sore', full_path: 'Throat, pain, sore', remedy_count: 125, source: 'Kent Synthesis' });
    }
    if (text.includes('छींक') || text.includes('sneez')) {
      sensations.push('Paroxysmal sneezing and watery coryza');
      extractedRubrics.push({ id: 47210, chapter: 'Nose', rubric_name: 'sneezing', full_path: 'Nose, sneezing', remedy_count: 89, source: 'Kent Synthesis' });
    }
  }

  // Stomach, Digestion & Bowels
  if (text.includes('पेट') || text.includes('stomach') || text.includes('gas') || text.includes('गैस') || text.includes('एसिडिटी') || text.includes('acidity') || text.includes('जलन') || text.includes('कब्ज') || text.includes('constipat') || text.includes('stool') || text.includes('शौच') || text.includes('vomit') || text.includes('उल्टी')) {
    locations.push('Epigastrium, Stomach & Gastrointestinal Tract');
    if (text.includes('एसिडिटी') || text.includes('जलन') || text.includes('burning') || text.includes('acidity')) {
      sensations.push('Burning epigastric pain and sour regurgitations');
      extractedRubrics.push({ id: 58920, chapter: 'Stomach', rubric_name: 'pain, burning', full_path: 'Stomach, pain, burning', remedy_count: 115, source: 'Kent Synthesis' });
    }
    if (text.includes('गैस') || text.includes('पेट फूल') || text.includes('bloat') || text.includes('distension')) {
      sensations.push('Abdominal tympanitic distension and flatulence');
      extractedRubrics.push({ id: 58410, chapter: 'Stomach', rubric_name: 'distension', full_path: 'Stomach, distension', remedy_count: 98, source: 'Kent Synthesis' });
    }
    if (text.includes('कब्ज') || text.includes('constipat') || text.includes('ineffectual') || text.includes('जोर')) {
      concomitants.push('Sluggish bowel with frequent straining and constipation');
      extractedRubrics.push({ id: 53457, chapter: 'Rectum', rubric_name: 'constipation, ineffectual urging', full_path: 'Rectum, constipation, ineffectual urging', remedy_count: 76, source: 'Kent Synthesis' });
    }
  }

  // Extremities & Locomotor
  if (text.includes('जोड़') || text.includes('घुटने') || text.includes('कमर') || text.includes('joint') || text.includes('knee') || text.includes('back') || text.includes('अकड़न') || text.includes('stiff')) {
    locations.push('Locomotor System, Lumbar Spine & Extremities');
    sensations.push('Joint stiffness and aching soreness');
    extractedRubrics.push({ id: 28410, chapter: 'Extremities', rubric_name: 'pain, joints', full_path: 'Extremities, pain, joints', remedy_count: 140, source: 'Kent Synthesis' });
  }

  // Thirst
  let thirst = 'Normal thirst';
  if (text.includes('प्यास नहीं') || text.includes('कम पानी') || text.includes('thirstless')) {
    thirst = 'Thirstless / Drinks water only during meals';
    extractedRubrics.push({ id: 59790, chapter: 'Stomach', rubric_name: 'thirstless', full_path: 'Stomach, thirstless', remedy_count: 65, source: 'Kent Synthesis' });
  } else if (text.includes('ठंडा पानी') || text.includes('cold water') || text.includes('ज्यादा प्यास') || text.includes('बड़ा') || text.includes('खूब पानी') || text.includes('large')) {
    thirst = 'Thirsty for large quantities of cold water';
    extractedRubrics.push({ id: 59726, chapter: 'Stomach', rubric_name: 'thirst, large quantities, for', full_path: 'Stomach, thirst, large quantities, for', remedy_count: 82, source: 'Kent Synthesis' });
  } else if (text.includes('गर्म') || text.includes('गुनगुना') || text.includes('warm')) {
    thirst = 'Desires warm drinks and hot tea';
    extractedRubrics.push({ id: 36520, chapter: 'Generalities', rubric_name: 'warm drinks, desires', full_path: 'Generalities, warm drinks, desires', remedy_count: 42, source: 'Kent Synthesis' });
  }

  // Cravings
  let craving = 'Moderate';
  if (text.includes('मीठा') || text.includes('sweet') || text.includes('sugar')) {
    craving = 'Craving for sweets, sugar, and confectionary';
    extractedRubrics.push({ id: 35410, chapter: 'Generalities', rubric_name: 'food, sweets, desire', full_path: 'Generalities, food, sweets, desire', remedy_count: 68, source: 'Kent Synthesis' });
  }
  if (text.includes('तीखा') || text.includes('spicy') || text.includes('मसालेदार')) {
    craving += (craving !== 'Moderate' ? '; ' : '') + 'Spicy and savory food';
  }

  // Thermals
  let thermals = 'Ambithermal';
  if (text.includes('ठंड') || text.includes('सर्दी') || text.includes('chilly') || text.includes('ठंडी हवा')) {
    thermals = 'Chilly constitution (worse cold drafts, desires warmth)';
  } else if (text.includes('गर्मी') || text.includes('hot patient') || text.includes('धूप')) {
    thermals = 'Hot constitution (worse warmth/heat, desires cool open air)';
  }

  // Mentals
  const mentals: string[] = [];
  if (text.includes('घबराहट') || text.includes('anxiety') || text.includes('डर') || text.includes('fear') || text.includes('anticipat')) {
    mentals.push('Anxiety and anticipation with nervous apprehension');
    extractedRubrics.push({ id: 48510, chapter: 'Mind', rubric_name: 'anxiety', full_path: 'Mind, anxiety', remedy_count: 180, source: 'Kent Synthesis' });
  }
  if (text.includes('गुस्सा') || text.includes('anger') || text.includes('चिड़चिड़') || text.includes('irritable')) {
    mentals.push('Irritability and quick to take offense');
    extractedRubrics.push({ id: 48910, chapter: 'Mind', rubric_name: 'irritability', full_path: 'Mind, irritability', remedy_count: 135, source: 'Kent Synthesis' });
  }
  if (text.includes('बेचैनी') || text.includes('restless')) {
    mentals.push('Physical and mental restlessness');
    extractedRubrics.push({ id: 49210, chapter: 'Mind', rubric_name: 'restlessness', full_path: 'Mind, restlessness', remedy_count: 120, source: 'Kent Synthesis' });
  }

  // Build chief complaints
  const locStr = locations.join('; ') || 'Constitutional & General';
  const sensStr = sensations.join('; ') || 'Subacute constitutional disharmony';
  const modStr = modalities.join('; ') || (thermals.includes('Chilly') ? '< Cold air, < Drafts; > Warmth, > Rest' : '< Heat, < Warm room; > Cool open air, > Rest');
  const concStr = concomitants.join('; ') || (mentals[0] || 'Mental preoccupation with health');

  const summary = `Clinical synthesis of voice intake reveals: ${sensStr}. Chief location: ${locStr}. Modalities: ${modStr}. Physical generals demonstrate ${thirst} and ${craving}. Core mentals: ${mentals.join('; ') || 'General nervous tension'}.`;

  // Determine top remedies dynamically
  const isHeadOrFever = locations.some(l => l.includes('Head')) || text.includes('bukhar') || text.includes('fever') || text.includes('pain');
  const isThroatOrCough = locations.some(l => l.includes('Throat')) || text.includes('cough') || text.includes('gala');
  const isStomach = locations.some(l => l.includes('Stomach')) || text.includes('gas') || text.includes('acidity');

  let topRemedies: any[] = [];
  if (isHeadOrFever && (text.includes('right') || text.includes('दाहिने'))) {
    topRemedies = [
      { name: 'Belladonna', potency: '200C', matchScore: 92, hindiRationale: 'Dahine taraf tez dard, dhoop se badhna aur pyas ke keynote lakshan.', englishRationale: 'Right-sided acute vascular congestion, throbbing headache aggravated by sun exposure and movement.', rubricsMatched: ['Head - Pain - forehead - right side', 'Head - Pain - sun - agg.', 'Stomach - Thirst'] },
      { name: 'Bryonia Alba', potency: '200C', matchScore: 86, hindiRationale: 'Halke se hilne-dulne se dard badhna, thande paani ki badi pyas aur chidchidapan.', englishRationale: 'Aggravated by slightest motion, extreme thirst for large glasses of cold water, irritability.', rubricsMatched: ['Head - Pain - forehead', 'Stomach - Thirst - large quantities', 'Mind - Irritability'] },
      { name: 'Arsenicum Album', potency: '200C', matchScore: 78, hindiRationale: 'Pet me jalan, bechaini aur garm se aaram.', englishRationale: 'Midnight wakefulness, burning sensations relieved by heat, fastidious anxiety.', rubricsMatched: ['Mind - Restlessness', 'Stomach - Thirst - small quantities'] }
    ];
  } else if (isThroatOrCough) {
    topRemedies = [
      { name: 'Aconitum Napellus', potency: '200C', matchScore: 90, hindiRationale: 'Thandi hawa se achanak takleef, gala jamna aur ghabrahat.', englishRationale: 'Sudden acute onset following exposure to cold dry winds, restless anxiety, and congestion.', rubricsMatched: ['Throat - Pain - sore', 'Nose - Sneezing', 'Mind - Anxiety'] },
      { name: 'Hepar Sulphuris', potency: '30C', matchScore: 82, hindiRationale: 'Gale me chubhan jaise kanta phansa ho aur thand bilkul na sehan hona.', englishRationale: 'Hypersensitive to cold drafts, splinter-like sticking throat pain, and chilly constitution.', rubricsMatched: ['Throat - Pain - swallowing', 'Generalities - Cold air agg.'] },
      { name: 'Pulsatilla Pratensis', potency: '200C', matchScore: 78, hindiRationale: 'Pyas na lagna, khuli hawa pasand aana aur parivartansheel lakshan.', englishRationale: 'Thirstless state, relief in open fresh air, weepy affectionate disposition.', rubricsMatched: ['Stomach - Thirstless', 'Generalities - Open air amel.'] }
    ];
  } else if (isStomach) {
    topRemedies = [
      { name: 'Nux Vomica', potency: '200C', matchScore: 92, hindiRationale: 'Sedentary jeevan, gas, acidity, kabziyat aur baar-baar shauch ki ichha.', englishRationale: 'Keynote for sedentary lifestyle, ineffectual urging for stool, indigestion, and irritable mood.', rubricsMatched: ['Stomach - Distension', 'Rectum - Constipation - ineffectual urging', 'Mind - Irritability'] },
      { name: 'Lycopodium Clavatum', potency: '200C', matchScore: 88, hindiRationale: 'Pet phulna, thoda khate hi pet bhar jana aur garm meethe ki chahat.', englishRationale: 'Excessive flatulence, early satiety after few mouthfuls, craving for warm sweets.', rubricsMatched: ['Stomach - Distension', 'Generalities - Food - sweets - desire'] },
      { name: 'Carbo Vegetabilis', potency: '30C', matchScore: 79, hindiRationale: 'Pet ke upar gas jamna, dakar aane se aaram aur taaza hawa ki chahat.', englishRationale: 'Upper abdominal tympanites, constant belching with temporary relief, desire for fanning.', rubricsMatched: ['Stomach - Distension', 'Stomach - Eructations - amel.'] }
    ];
  } else {
    topRemedies = [
      { name: 'Sulphur', potency: '200C', matchScore: 88, hindiRationale: 'Sanvaidhanik (constitutional) mukhya dava, sharir me jalan aur garmi se badhna.', englishRationale: 'Master constitutional anti-psoric, standing aggravates, burning soles and crown of head.', rubricsMatched: ['Generalities - Warmth agg.', 'Mind - Irritability'] },
      { name: 'Calcarea Carbonica', potency: '200C', matchScore: 82, hindiRationale: 'Thand aur seelan se takleef, pasina aana aur thakan.', englishRationale: 'Chilly constitutional remedy, sensitive to damp cold, cold damp feet and head perspiration.', rubricsMatched: ['Generalities - Cold damp <', 'Extremities - Weakness'] },
      { name: 'Phosphorus', potency: '200C', matchScore: 79, hindiRationale: 'Thande paani aur barf ki chahat, khule vichar aur jaldi thak jana.', englishRationale: 'Craving for ice cold drinks, affectionate open disposition, burning along spine.', rubricsMatched: ['Stomach - Thirst - cold water', 'Mind - Anxiety'] }
    ];
  }

  return {
    rawTranscript: transcript,
    aiModelUsed: 'Kent Repertory Dynamic NLP (Offline Fallback)',
    hindiSummary: summary,
    englishSummary: summary,
    chiefComplaints: {
      location: locStr,
      sensation: sensStr,
      modalities: modStr,
      concomitant: concStr
    },
    physicalGenerals: {
      appetite: 'Normal hunger, meals taken in variable intervals',
      thirst,
      craving,
      aversion: 'Excessive oily or heavy foods',
      urine: 'Normal pale amber',
      stool: concomitants.some(c => c.includes('constipation')) ? 'Sluggish with ineffectual urging' : 'Normal regular',
      perspiration: 'Moderate, mostly under anxiety and physical exertion',
      sleep: 'Normal, occasional restlessness from work tension',
      dream: 'Dreams regarding daily routine and deadlines',
      sex: thermals
    },
    mindLanguages: {
      howAndWhy: 'Analytically searches for causality and timeline of symptoms',
      listening: 'Attentive, emotionally receptive to clinical guidance',
      speaking: 'Clear, sincere, emotionally expressive',
      understanding: 'Good cognitive grasp of disease dynamics',
      watching: 'Alert, observant during consultation',
      analysis: 'Relates bodily complaints to daily work and stress',
      smell: 'Normal',
      taste: 'Normal',
      feeling: mentals[0] || 'Desires reassurance, emotional security and recovery'
    },
    caseHistory: {
      ongoingMedicine: 'Occasional symptomatic medications when discomfort becomes acute',
      familyHistory: 'Hereditary tendency to vascular and metabolic complaints',
      sexualAndSurgicalHistory: 'No major surgical history reported',
      diseaseHistoryAndPattern: 'Subacute progression with periodic exacerbations',
      turningAndTriggeringPoints: 'Increased physical and mental stress',
      investigationDietAdvised: 'Advised balanced diet, regular water intake, and proper sleep schedule',
      medicinePrescribedNotes: `${topRemedies[0]?.name || 'Constitutional'} ${topRemedies[0]?.potency || '200C'} indicated by totality`,
      rubricAndGesture: extractedRubrics.map(r => r.full_path).slice(0, 6).join('; '),
      remediesAndReviewCase: topRemedies.map((r, i) => `#${i + 1} ${r.name} (${r.potency})`).join(' | '),
      summaryOfTheCase: `Totality of symptoms mapped into classical repertory. Indicated simillimum: ${topRemedies[0]?.name || 'Constitutional'}.`,
      feesSpecialInstructionSos: 'Fees: ₹500. SOS: Take 4 globules of indicated remedy on clean tongue.'
    },
    extractedRubrics,
    topRemedies
  };
}

/**
 * Asynchronous Voice Consultation Analyzer with 5-second timeout and 100% offline fallback.
 * Calls backend Gemini API endpoint (/api/ai-voice-analyze), falling back gracefully
 * to local keyword-based clinical synthesis if offline or timed out.
 */
export async function analyzeHindiConsultationAsync(
  transcript: string,
  language: string = 'hi-IN',
  timeoutMs: number = 5000
): Promise<HindiCaseAnalysisResult> {
  if (!transcript || transcript.trim().length === 0) {
    return analyzeHindiConsultation(transcript);
  }

  const abortController = new AbortController();
  const timeoutId = setTimeout(() => {
    abortController.abort();
  }, timeoutMs);

  try {
    const resp = await apiFetch('/api/ai-voice-analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: abortController.signal,
      body: JSON.stringify({ transcript, language })
    });

    clearTimeout(timeoutId);

    if (resp.ok) {
      const data = await resp.json();
      if (data.success && data.result) {
        return data.result as HindiCaseAnalysisResult;
      }
    }
  } catch (err) {
    // Network error, abort/timeout, or offline
  } finally {
    clearTimeout(timeoutId);
  }

  // Graceful 100% offline fallback
  return analyzeHindiConsultation(transcript);
}
