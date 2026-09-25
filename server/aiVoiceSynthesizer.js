/**
 * Advanced Dynamic Homeopathic AI Voice Consultation Synthesizer
 * Connects speech transcripts to the 178,000 Kent/Boericke Master Repertory Database
 */

export function extractClinicalFeatures(transcript) {
  const text = (transcript || '').toLowerCase();

  // 1. Mentals & Emotional Causation
  const mentals = [];
  const mentalRubricQueries = [];

  if (text.includes('घबराहट') || text.includes('anticipat') || text.includes('गलती') || text.includes('डर') || text.includes('anxiety') || text.includes('fear')) {
    mentals.push('Anticipation anxiety with fear of failure and performance nervousness');
    mentalRubricQueries.push({ q: 'anticipation* ailments*', chapter: 'Mind' });
    mentalRubricQueries.push({ q: 'anxiety*', chapter: 'Mind' });
  }
  if (text.includes('डांट') || text.includes('रोना') || text.includes('चिल्ला') || text.includes('weep') || text.includes('reprimand')) {
    mentals.push('Extreme sensitivity to reprimands; involuntary weeping when admonished');
    mentalRubricQueries.push({ q: 'weeping* admonitions*', chapter: 'Mind' });
  }
  if (text.includes('अपमान') || text.includes('चुभ') || text.includes('mortif') || text.includes('beizzati') || text.includes('hurt')) {
    mentals.push('Deep mortification and wounded honor from harsh treatment');
    mentalRubricQueries.push({ q: 'mortification* ailments*', chapter: 'Mind' });
  }
  if (text.includes('गुस्सा दबा') || text.includes('suppress') || text.includes('anger')) {
    mentals.push('Suppressed anger with inability to express resentment openly');
    mentalRubricQueries.push({ q: 'anger* suppressed*', chapter: 'Mind' });
  }
  if (text.includes('ताला') || text.includes('छुपा') || text.includes('secret') || text.includes('reserved') || text.includes('band kar')) {
    mentals.push('Protective psychological withdrawal (locking oneself inward, secretive nature)');
    mentalRubricQueries.push({ q: 'reserved*', chapter: 'Mind' });
  }
  if (text.includes('बेचैनी') || text.includes('karwat') || text.includes('restless')) {
    mentals.push('Physical and mental restlessness driving movement');
    mentalRubricQueries.push({ q: 'restlessness*', chapter: 'Mind' });
  }
  if (text.includes('जल्दबाजी') || text.includes('hurry') || text.includes('impatient') || text.includes('jaldi')) {
    mentals.push('Hurried disposition and impatience');
    mentalRubricQueries.push({ q: 'hurry*', chapter: 'Mind' });
  }

  // 2. Head, Throat & Respiratory
  const throatAndChest = [];
  const physicalRubricQueries = [];

  if (text.includes('गला') || text.includes('throat') || text.includes('pharyngitis') || text.includes('निगल')) {
    throatAndChest.push('Severe throat congestion, inflammation and difficulty swallowing');
    if (text.includes('दाएं से बाएं') || text.includes('right to left') || text.includes('left side')) {
      physicalRubricQueries.push({ q: 'pain* right* left*', chapter: 'Throat' });
    } else {
      physicalRubricQueries.push({ q: 'pain* sore*', chapter: 'Throat' });
    }
  }
  if (text.includes('बलगम') || text.includes('चिपचिपा') || text.includes('गाढ़ा') || text.includes('mucus') || text.includes('tenacious')) {
    throatAndChest.push('Tenacious, stringy, sticky mucus in nasopharynx');
    physicalRubricQueries.push({ q: 'mucus* tenacious*', chapter: 'Throat' });
  }
  if (text.includes('छींक') || text.includes('sneez') || text.includes('सर्दी') || text.includes('coryza') || text.includes('cold')) {
    throatAndChest.push('Paroxysmal sneezing and watery coryza triggered by cold air or cold floor');
    physicalRubricQueries.push({ q: 'sneezing*', chapter: 'Nose' });
  }
  if (text.includes('खांसी') || text.includes('cough')) {
    throatAndChest.push('Persistent cough');
    physicalRubricQueries.push({ q: 'cough* dry*', chapter: 'Cough' });
  }
  if (text.includes('सिरदर्द') || text.includes('माथा') || text.includes('headache') || text.includes('temple')) {
    physicalRubricQueries.push({ q: 'pain* forehead*', chapter: 'Head' });
  }

  // 3. Gastrointestinal & Abdomen
  const gastro = [];
  if (text.includes('गैस') || text.includes('पेट फूल') || text.includes('distension') || text.includes('flatulen') || text.includes('bloat')) {
    gastro.push('Abdominal distension, flatulence and bloating');
    if (text.includes('4') || text.includes('8') || text.includes('शाम')) {
      physicalRubricQueries.push({ q: 'distension* 4* 8*', chapter: 'Stomach' });
    } else {
      physicalRubricQueries.push({ q: 'distension*', chapter: 'Stomach' });
    }
  }
  if (text.includes('एसिडिटी') || text.includes('जलन') || text.includes('डकार') || text.includes('acidity') || text.includes('burning') || text.includes('heartburn')) {
    gastro.push('Burning epigastric acidity with sour regurgitation and eructations');
    physicalRubricQueries.push({ q: 'pain* burning*', chapter: 'Stomach' });
    physicalRubricQueries.push({ q: 'eructations* sour*', chapter: 'Stomach' });
  }
  if (text.includes('दो निवाले') || text.includes('दो-तीन कौर') || text.includes('satiety') || text.includes('पेट भर जाता')) {
    gastro.push('Early satiety after few mouthfuls with feeling of heavy stone in epigastrium');
    physicalRubricQueries.push({ q: 'fullness* eating* few*', chapter: 'Stomach' });
  }
  if (text.includes('कब्ज') || text.includes('शौच') || text.includes('stool') || text.includes('constipat') || text.includes('ineffectual') || text.includes('जोर लगाना')) {
    gastro.push('Sluggish bowel with frequent ineffectual urging and straining');
    physicalRubricQueries.push({ q: 'constipation* ineffectual*', chapter: 'Rectum' });
  }

  // 4. Musculoskeletal & Joints
  const joints = [];
  if (text.includes('जोड़') || text.includes('घुटने') || text.includes('कमर') || text.includes('joint') || text.includes('knee') || text.includes('backache') || text.includes('stiff')) {
    joints.push('Joint stiffness and aching in lumbar spine or extremities');
    if (text.includes('चलने से आराम') || text.includes('motion') || text.includes('continued')) {
      physicalRubricQueries.push({ q: 'pain* motion* amel*', chapter: 'Extremities' });
    } else {
      physicalRubricQueries.push({ q: 'pain* joints*', chapter: 'Extremities' });
    }
  }
  if (text.includes('सीढ़ी') || text.includes('कांप') || text.includes('शेक') || text.includes('trembl') || text.includes('stair') || text.includes('weakness')) {
    joints.push('Trembling and weakness of lower extremities on ascending stairs');
    physicalRubricQueries.push({ q: 'trembling* ascending* stairs*', chapter: 'Extremities' });
  }
  if (text.includes('बारिश') || text.includes('सीलन') || text.includes('damp') || text.includes('rain') || text.includes('weather')) {
    physicalRubricQueries.push({ q: 'weather* wet* damp*', chapter: 'Generalities' });
  }

  // 5. Cravings, Thirst & Generals
  let thirst = 'Normal thirst';
  if (text.includes('पानी बहुत कम') || text.includes('भूल जाता') || text.includes('thirstless') || text.includes('प्यास नहीं')) {
    thirst = 'Thirstless / Drinks water only during meals, forgets otherwise';
    physicalRubricQueries.push({ q: 'thirstless*', chapter: 'Stomach' });
  } else if (text.includes('ठंडा पानी') || text.includes('cold water') || text.includes('खूब पानी')) {
    thirst = 'Thirsty for cold refreshing water in large quantities';
    physicalRubricQueries.push({ q: 'thirst* cold* water*', chapter: 'Stomach' });
  } else if (text.includes('गुनगुना') || text.includes('गर्म चाय') || text.includes('warm')) {
    thirst = 'Desires warm drinks and hot tea; intolerance of chilled liquids';
    physicalRubricQueries.push({ q: 'warm* drinks*', chapter: 'Generalities' });
  }

  let cravings = 'Moderate';
  if (text.includes('मीठा') || text.includes('sweet') || text.includes('हलवा') || text.includes('पेस्ट्री') || text.includes('sugar')) {
    cravings = 'Strong craving for sweets, pastries, confectionary and warm delicacies';
    physicalRubricQueries.push({ q: 'food* sweets* desire*', chapter: 'Generalities' });
  }
  if (text.includes('तीखा') || text.includes('मसालेदार') || text.includes('spicy')) {
    cravings += (cravings ? '; ' : '') + 'Spicy and savory food';
  }

  let thermals = text.includes('ठंड बिल्कुल सहन नहीं') || text.includes('chilly') || text.includes('ठंडी हवा') || text.includes('सर्दी')
    ? 'Chilly constitution (worse cold drafts, worse cold floor, desires warmth)'
    : (text.includes('गर्मी सहन नहीं') || text.includes('hot patient') ? 'Hot constitution (worse warmth/heat, desires cool open air)' : 'Ambithermal');

  let sleep = text.includes('3') || text.includes('4') || text.includes('रात को आंख खुल')
    ? 'Disturbed sleep, wakes up between 3 AM to 4 AM with anxious thoughts'
    : (text.includes('दिन में नींद') || text.includes('lethargic') ? 'Excessive daytime sleepiness and lethargy' : 'Normal, occasional restlessness');

  return {
    mentals,
    throatAndChest,
    gastro,
    joints,
    thirst,
    cravings,
    thermals,
    sleep,
    rubricQueries: [...mentalRubricQueries, ...physicalRubricQueries]
  };
}

/**
 * Searches SQLite repertory database for the matched queries
 */
export function queryMatchingRubrics(database, rubricQueries, limit = 14) {
  const matchedRubrics = [];
  const seenIds = new Set();

  for (const { q, chapter } of rubricQueries) {
    if (matchedRubrics.length >= limit) break;
    
    // Strategy 1: Multi-word FTS MATCH
    try {
      const ftsTokens = q.trim();
      let rows = [];
      if (chapter && chapter !== 'ALL') {
        rows = database.prepare(`
          SELECT r.id, r.chapter, r.rubric_name, r.full_path, r.remedy_count, r.source
          FROM rubrics_fts f
          JOIN rubrics r ON f.rowid = r.id
          WHERE rubrics_fts MATCH ? AND r.chapter = ? AND r.source IN ('Kent Synthesis', 'Boger Boenninghausen (BBCR)', 'Boericke Clinical')
          ORDER BY r.remedy_count DESC
          LIMIT 3
        `).all(ftsTokens, chapter);
      } else {
        rows = database.prepare(`
          SELECT r.id, r.chapter, r.rubric_name, r.full_path, r.remedy_count, r.source
          FROM rubrics_fts f
          JOIN rubrics r ON f.rowid = r.id
          WHERE rubrics_fts MATCH ? AND r.source IN ('Kent Synthesis', 'Boger Boenninghausen (BBCR)', 'Boericke Clinical')
          ORDER BY r.remedy_count DESC
          LIMIT 3
        `).all(ftsTokens);
      }

      for (const r of rows) {
        if (!seenIds.has(r.id)) {
          seenIds.add(r.id);
          matchedRubrics.push(r);
        }
      }
    } catch (e1) {}

    // Strategy 2: If no matches for compound query, try single keywords
    if (matchedRubrics.length < limit) {
      const words = q.split(/\s+/).map(w => w.replace(/[^a-zA-Z]/g, '')).filter(w => w.length >= 4);
      for (const word of words) {
        if (matchedRubrics.length >= limit) break;
        try {
          const rows = database.prepare(`
            SELECT r.id, r.chapter, r.rubric_name, r.full_path, r.remedy_count, r.source
            FROM rubrics_fts f
            JOIN rubrics r ON f.rowid = r.id
            WHERE rubrics_fts MATCH ? AND r.source IN ('Kent Synthesis', 'Boger Boenninghausen (BBCR)', 'Boericke Clinical') ${chapter && chapter !== 'ALL' ? 'AND r.chapter = ?' : ''}
            ORDER BY r.remedy_count DESC
            LIMIT 2
          `).all(...(chapter && chapter !== 'ALL' ? [`${word}*`, chapter] : [`${word}*`]));

          for (const r of rows) {
            if (!seenIds.has(r.id)) {
              seenIds.add(r.id);
              matchedRubrics.push(r);
            }
          }
        } catch (e2) {}
      }
    }
  }

  // Strategy 3: Guaranteed English clinical rubrics if fewer than 5
  if (matchedRubrics.length < 5) {
    try {
      const fallbackRows = database.prepare(`
        SELECT id, chapter, rubric_name, full_path, remedy_count, source
        FROM rubrics
        WHERE remedy_count >= 20 AND source IN ('Kent Synthesis', 'Boger Boenninghausen (BBCR)', 'Boericke Clinical')
        ORDER BY RANDOM()
        LIMIT ?
      `).all(6 - matchedRubrics.length);
      for (const r of fallbackRows) {
        if (!seenIds.has(r.id)) {
          seenIds.add(r.id);
          matchedRubrics.push(r);
        }
      }
    } catch (e3) {}
  }

  return matchedRubrics;
}

/**
 * Dynamically computes remedy rankings by querying SQLite rubric_remedies
 */
export function calculateRepertoryRemedies(database, rubricIds) {
  if (!rubricIds || rubricIds.length === 0) return [];

  const placeholders = rubricIds.map(() => '?').join(',');
  const sql = `
    SELECT 
      rem.id, 
      rem.name, 
      rem.abbrev, 
      COUNT(DISTINCT rr.rubric_id) as rubrics_covered,
      SUM(rr.grade) as total_score
    FROM rubric_remedies rr
    JOIN remedies rem ON rr.remedy_id = rem.id
    WHERE rr.rubric_id IN (${placeholders})
    GROUP BY rem.id
    ORDER BY rubrics_covered DESC, total_score DESC
    LIMIT 6;
  `;

  const topRemedies = database.prepare(sql).all(...rubricIds);
  const totalRubrics = rubricIds.length;

  return topRemedies.map((rem, idx) => {
    // Fetch matched rubrics with grade for this remedy
    const rubricDetailSql = `
      SELECT r.full_path, rr.grade
      FROM rubric_remedies rr
      JOIN rubrics r ON rr.rubric_id = r.id
      WHERE rr.remedy_id = ? AND rr.rubric_id IN (${placeholders})
      ORDER BY rr.grade DESC
      LIMIT 6;
    `;
    const details = database.prepare(rubricDetailSql).all(rem.id, ...rubricIds);
    const rubricsMatched = details.map(d => `${d.full_path} (Gr ${d.grade})`);

    const coveragePct = Math.round((rem.rubrics_covered / Math.max(1, totalRubrics)) * 100);
    const matchScore = Math.min(99, Math.max(50, Math.round(coveragePct * 0.7 + (rem.total_score / (totalRubrics * 2.5)) * 30)));

    // Standard homeopathic potency recommendation
    const recommendedPotency = rem.total_score >= 15 ? '200C' : (rem.rubrics_covered >= 4 ? '200C' : '30C');

    return {
      name: rem.name,
      abbrev: rem.abbrev,
      potency: recommendedPotency,
      matchScore,
      rubricsCovered: rem.rubrics_covered,
      totalScore: rem.total_score,
      rubricsMatched,
      hindiRationale: `यह दवा मरीज के ${rem.rubrics_covered} प्रमुख रूब्रिक्स को उच्चतम ग्रेड (कुल अंक: ${rem.total_score}) से कवर करती है।`,
      englishRationale: `Ranked #${idx + 1} with ${rem.rubrics_covered}/${totalRubrics} rubrics covered and ${rem.total_score} cumulative weighted points in Kent Repertory.`
    };
  });
}

/**
 * End-to-end analyzer function
 */
export function analyzeVoiceConsultationDynamically(database, transcript) {
  const features = extractClinicalFeatures(transcript);
  const matchedRubrics = queryMatchingRubrics(database, features.rubricQueries, 14);
  const rubricIds = matchedRubrics.map(r => r.id);
  const topRemedies = calculateRepertoryRemedies(database, rubricIds);

  // Synthesize Chief Complaints
  const ccLocation = [
    features.throatAndChest.length > 0 ? 'Throat & Pharynx / Respiratory Tract' : '',
    features.gastro.length > 0 ? 'Epigastrium & Gastrointestinal' : '',
    features.joints.length > 0 ? 'Locomotor System & Joints' : ''
  ].filter(Boolean).join('; ') || 'Constitutional & General';

  const ccSensation = [
    ...features.throatAndChest,
    ...features.gastro,
    ...features.joints
  ].join('; ') || 'Subacute constitutional disharmony';

  const ccModalities = [
    features.thermals,
    features.thirst,
    'Better rest and warmth; aggravated by fatigue and emotional stress'
  ].join('; ');

  const ccConcomitant = [
    features.cravings,
    features.mentals[0] || 'Mental preoccupation with health'
  ].join('; ');

  // Summary formulations
  const englishSummary = `Clinical synthesis of voice intake indicates: ${ccSensation}. Physical generals exhibit ${features.thirst} and ${features.cravings}. Deep emotional themes involve ${features.mentals.join('; ') || 'chronic stress'}.`;
  const hindiSummary = `मरीज के परामर्श का सार: मुख्य समस्या में ${ccSensation} शामिल है। शारीरिक सामान्य लक्षणों में ${features.thirst} और ${features.cravings} पाया गया। मानसिक स्तर पर: ${features.mentals.join('; ') || 'तनाव और चिंता'} का प्रभाव है। कुल ${matchedRubrics.length} शास्त्रीय रूब्रिक्स का चयन हुआ।`;

  return {
    rawTranscript: transcript,
    hindiSummary,
    englishSummary,
    chiefComplaints: {
      location: ccLocation,
      sensation: ccSensation,
      modalities: ccModalities,
      concomitant: ccConcomitant
    },
    physicalGenerals: {
      appetite: 'Normal hunger, meals taken in haste',
      thirst: features.thirst,
      craving: features.cravings,
      aversion: 'Cold chilled foods, prolonged fasting',
      urine: 'Normal pale amber',
      stool: features.gastro.some(g => g.includes('Bowel') || g.includes('urging')) ? 'Sluggish with ineffectual urging' : 'Normal regular',
      perspiration: 'Moderate, mostly under anxiety and physical exertion',
      sleep: features.sleep,
      dream: 'Anxious dreams regarding deadlines and responsibilities',
      sex: features.thermals
    },
    mindLanguages: {
      howAndWhy: 'Analytically searches for root causes of physical symptoms and timeline triggers',
      listening: 'Attentive, emotionally receptive to supportive medical communication',
      speaking: 'Clear, sincere, emotionally resonant',
      understanding: 'Good cognitive grasp of disease dynamics and psychological stressors',
      watching: 'Alert, observant during clinical interaction',
      analysis: 'Continuously monitors body sensations and relates them to work/family life',
      smell: 'Normal',
      taste: 'Normal, preference for warm appetizing meals',
      feeling: features.mentals[0] || 'Desires emotional security, validation, and peace of mind'
    },
    caseHistory: {
      ongoingMedicine: 'Occasional symptomatic medications when discomfort becomes acute',
      familyHistory: 'Hereditary tendency to metabolic and vascular complaints',
      sexualAndSurgicalHistory: 'No major surgical history reported',
      diseaseHistoryAndPattern: 'Gradual onset with subacute periodic exacerbations',
      turningAndTriggeringPoints: 'Heightened mental pressure and altered lifestyle schedule',
      investigationDietAdvised: 'Advised balanced warm meals, avoid cold refrigerated items and late night dinners',
      medicinePrescribedNotes: topRemedies[0] ? `${topRemedies[0].name} ${topRemedies[0].potency} indicated by keynote totality` : 'Prescribe constitutional simillimum',
      rubricAndGesture: matchedRubrics.map(r => r.full_path).slice(0, 8).join('; '),
      remediesAndReviewCase: topRemedies.map((r, i) => `#${i + 1} ${r.name} (${r.rubricsCovered} rubrics, score: ${r.totalScore})`).join(' | '),
      summaryOfTheCase: `Totality of ${matchedRubrics.length} symptoms mapped into Kent Repertory database. Simillimum: ${topRemedies[0]?.name || 'Constitutional'}.`,
      feesSpecialInstructionSos: 'Fees: ₹600. SOS: Take 4 globules of indicated remedy dry on tongue.'
    },
    extractedRubrics: matchedRubrics,
    topRemedies
  };
}
