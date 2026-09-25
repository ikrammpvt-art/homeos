import { TimelineNode, LifePhaseStage, MindLanguages } from '../types';

export interface CaseAnalysisInput {
  patientAge: number;
  chiefComplaints?: string;
  associatedComplaints?: string;
  diseaseHistoryAndPattern?: string;
  turningAndTriggeringPoints?: string;
  sexualAndSurgicalHistory?: string;
  familyHistory?: string;
  ongoingMedicine?: string;
  mindLanguages?: Partial<MindLanguages>;
  existingTimeline?: TimelineNode[];
}

export interface DetectedMilestone extends TimelineNode {
  source: string;
  confidence: 'high' | 'medium';
  isAlreadyOnTimeline?: boolean;
}

export interface AnalysisSummary {
  detectedMilestones: DetectedMilestone[];
  newMilestonesCount: number;
  sourcesScanned: string[];
}

/**
 * Determine Life Phase stage based on age and contextual keywords
 */
export function determineLifePhase(age: number, text: string): LifePhaseStage {
  const lower = text.toLowerCase();

  // Keyword overrides
  if (lower.includes('prenatal') || lower.includes('in womb') || lower.includes('pregnancy') || lower.includes('in utero')) {
    return 'Prenatal';
  }
  if (
    lower.includes('trigger') || 
    lower.includes('exciting cause') || 
    lower.includes('sudden shock') || 
    lower.includes('after grief') || 
    lower.includes('after death') || 
    lower.includes('bad news') ||
    lower.includes('night shift') ||
    lower.includes('acute chill')
  ) {
    return 'Trigger';
  }
  if (lower.includes('infancy') || lower.includes('infant') || lower.includes('dentition') || lower.includes('teething') || lower.includes('vaccin') || lower.includes('birth')) {
    return 'Birth / Infancy';
  }
  if (lower.includes('childhood') || lower.includes('school') || lower.includes('kid') || lower.includes('tonsil') || lower.includes('measles') || lower.includes('eczema')) {
    return 'Childhood';
  }
  if (lower.includes('puberty') || lower.includes('adolescen') || lower.includes('teenage') || lower.includes('college') || lower.includes('acne') || lower.includes('menarche')) {
    return 'Puberty / Adolescence';
  }
  if (lower.includes('midlife') || lower.includes('menopause') || lower.includes('climacteric')) {
    return 'Middle Age';
  }
  if (lower.includes('senior') || lower.includes('retirement') || lower.includes('old age')) {
    return 'Senior Years';
  }

  // Age based mapping
  if (age <= 0) return 'Prenatal';
  if (age <= 2) return 'Birth / Infancy';
  if (age <= 12) return 'Childhood';
  if (age <= 19) return 'Puberty / Adolescence';
  if (age <= 35) return 'Early Adulthood';
  if (age <= 55) return 'Middle Age';
  return 'Senior Years';
}

/**
 * Extracts chronological milestones from clinical text snippets
 */
function extractMilestonesFromText(
  rawText: string,
  sourceLabel: string,
  patientAge: number,
  currentYear: number
): DetectedMilestone[] {
  if (!rawText || !rawText.trim()) return [];

  const milestones: DetectedMilestone[] = [];
  
  // Split on logical boundaries: newlines, periods, semicolons, bullets
  const clauses = rawText
    .split(/[\n;\r•\*\-]|(?<=[.!?])\s+/)
    .map(c => c.trim())
    .filter(c => c.length > 5);

  clauses.forEach((clause, idx) => {
    const lower = clause.toLowerCase();
    let detectedAge: number | null = null;
    let detectedYear: number | null = null;
    let detectedStage: LifePhaseStage | null = null;

    // 1. Exact age pattern: "at age 7", "age 14", "when 16 yrs old", "aged 12"
    const ageMatch = clause.match(/(?:at|by|from|since|around|aged?)\s+(?:the\s+)?(?:age\s+of\s+)?(\d{1,2})\s*(?:years?|yrs?|y)?/i)
      || clause.match(/(?:when|was)\s+(\d{1,2})\s*(?:years?|yrs?|y)?\s*(?:old)?/i)
      || clause.match(/(\d{1,2})\s*(?:years?|yrs?|y)\s+(?:old|of\s+age)/i)
      || clause.match(/\b(\d{1,2})\s*(?:yo|y\/o)\b/i);

    if (ageMatch && ageMatch[1]) {
      const parsedAge = parseInt(ageMatch[1], 10);
      if (parsedAge >= 0 && parsedAge <= 110) {
        detectedAge = parsedAge;
        detectedYear = currentYear - (patientAge - parsedAge);
      }
    }

    // 2. Exact calendar year: "in 2018", "since 2021", "2019"
    const yearMatch = clause.match(/(?:in|since|during|around|from)\s+(19\d{2}|20\d{2})/i)
      || clause.match(/\b(19[5-9]\d|20[0-2]\d)\b/);

    if (!detectedAge && yearMatch && yearMatch[1]) {
      const parsedYear = parseInt(yearMatch[1], 10);
      if (parsedYear >= 1930 && parsedYear <= currentYear + 1) {
        detectedYear = parsedYear;
        detectedAge = Math.max(0, patientAge - (currentYear - parsedYear));
      }
    }

    // 3. Relative duration: "since 3 years", "for 5 years", "3 years ago", "since 6 months"
    const durationMatch = clause.match(/(?:since|for|past|last)\s+(\d{1,2})\s*(?:years?|yrs?|y)/i)
      || clause.match(/(\d{1,2})\s*(?:years?|yrs?|y)\s+(?:ago|back|prior)/i);

    if (!detectedAge && durationMatch && durationMatch[1]) {
      const yearsAgo = parseInt(durationMatch[1], 10);
      if (yearsAgo > 0 && yearsAgo <= patientAge) {
        detectedAge = patientAge - yearsAgo;
        detectedYear = currentYear - yearsAgo;
      }
    }

    const monthMatch = clause.match(/(?:since|for|past|last)\s+(\d{1,2})\s*(?:months?|m|weeks?|wks?)/i)
      || clause.match(/(\d{1,2})\s*(?:months?|m)\s+(?:ago|back)/i);

    if (!detectedAge && monthMatch) {
      detectedAge = patientAge;
      detectedYear = currentYear;
      detectedStage = 'Trigger';
    }

    // 4. Life stage keywords without explicit numbers
    if (detectedAge === null) {
      if (lower.includes('prenatal') || lower.includes('in womb') || lower.includes('pregnancy')) {
        detectedAge = 0;
        detectedYear = currentYear - patientAge;
        detectedStage = 'Prenatal';
      } else if (lower.includes('infancy') || lower.includes('infant') || lower.includes('dentition') || lower.includes('teething') || lower.includes('as a baby')) {
        detectedAge = 1;
        detectedYear = currentYear - (patientAge - 1);
        detectedStage = 'Birth / Infancy';
      } else if (lower.includes('childhood') || lower.includes('in school') || lower.includes('as a kid') || lower.includes('as a child') || lower.includes('measles') || lower.includes('tonsillitis')) {
        detectedAge = Math.min(8, Math.max(3, Math.round(patientAge * 0.25)));
        detectedYear = currentYear - (patientAge - detectedAge);
        detectedStage = 'Childhood';
      } else if (lower.includes('puberty') || lower.includes('adolescen') || lower.includes('teenage') || lower.includes('in college') || lower.includes('menarche') || lower.includes('high school')) {
        detectedAge = Math.min(16, Math.max(13, Math.round(patientAge * 0.5)));
        detectedYear = currentYear - (patientAge - detectedAge);
        detectedStage = 'Puberty / Adolescence';
      } else if (lower.includes('trigger') || lower.includes('exciting cause') || lower.includes('started after') || lower.includes('sudden shock') || lower.includes('after grief') || lower.includes('night shift')) {
        detectedAge = patientAge;
        detectedYear = currentYear;
        detectedStage = 'Trigger';
      }
    }

    // If we were able to anchor this clause to an age or life phase, extract milestone
    if (detectedAge !== null) {
      const finalStage = detectedStage || determineLifePhase(detectedAge, clause);
      
      // Clean up text for the clinical narrative
      let cleanSummary = clause
        .replace(/(?:patient\s+(?:reports|had|complains\s+of|developed)|history\s+of)\s*/i, '')
        .trim();
      
      // Capitalize first letter
      cleanSummary = cleanSummary.charAt(0).toUpperCase() + cleanSummary.slice(1);

      milestones.push({
        id: `tl-syn-${Date.now()}-${sourceLabel.slice(0, 3).toLowerCase()}-${idx}`,
        age: String(detectedAge),
        year: String(detectedYear || (currentYear - (patientAge - detectedAge))),
        stage: finalStage,
        history: cleanSummary,
        source: sourceLabel,
        confidence: ageMatch || yearMatch ? 'high' : 'medium',
      });
    }
  });

  return milestones;
}

/**
 * Main Analyzer: Scans Chief Complaints, Associated Complaints, and Constitutional Modules
 */
export function analyzeCaseForTimeline(input: CaseAnalysisInput): AnalysisSummary {
  const currentYear = new Date().getFullYear();
  const patientAge = input.patientAge || 28;
  const rawDetected: DetectedMilestone[] = [];
  const sourcesScanned: string[] = [];

  // 1. Scan Chief Complaints
  if (input.chiefComplaints && input.chiefComplaints.trim()) {
    sourcesScanned.push('Chief Complaints');
    rawDetected.push(
      ...extractMilestonesFromText(input.chiefComplaints, 'Chief Complaints', patientAge, currentYear)
    );
  }

  // 2. Scan Associated Complaints
  if (input.associatedComplaints && input.associatedComplaints.trim()) {
    sourcesScanned.push('Associated Complaints');
    rawDetected.push(
      ...extractMilestonesFromText(input.associatedComplaints, 'Associated Complaints', patientAge, currentYear)
    );
  }

  // 3. Scan Disease History & Patterns
  if (input.diseaseHistoryAndPattern && input.diseaseHistoryAndPattern.trim()) {
    sourcesScanned.push('Disease History & Pattern');
    rawDetected.push(
      ...extractMilestonesFromText(input.diseaseHistoryAndPattern, 'Disease History & Pattern', patientAge, currentYear)
    );
  }

  // 4. Scan Turning & Triggering Points
  if (input.turningAndTriggeringPoints && input.turningAndTriggeringPoints.trim()) {
    sourcesScanned.push('Turning & Triggering Points');
    rawDetected.push(
      ...extractMilestonesFromText(input.turningAndTriggeringPoints, 'Turning & Triggering Points', patientAge, currentYear)
    );
  }

  // 5. Scan Sexual & Surgical History
  if (input.sexualAndSurgicalHistory && input.sexualAndSurgicalHistory.trim()) {
    sourcesScanned.push('Surgical / Physical History');
    rawDetected.push(
      ...extractMilestonesFromText(input.sexualAndSurgicalHistory, 'Surgical / Physical History', patientAge, currentYear)
    );
  }

  // 6. Scan Family History
  if (input.familyHistory && input.familyHistory.trim()) {
    sourcesScanned.push('Family Miasmatic Tendency');
    const famText = input.familyHistory.trim();
    // Family illnesses often point to Prenatal / Hereditary diathesis
    if (/tuberculosis|cancer|asthma|diabetes|eczema|insanity|suicide|syphilis/i.test(famText)) {
      rawDetected.push({
        id: `tl-syn-fam-${Date.now()}`,
        age: '0',
        year: String(currentYear - patientAge),
        stage: 'Prenatal',
        history: `Familial/Hereditary Diathesis: ${famText}`,
        source: 'Family History',
        confidence: 'high',
      });
    }
  }

  // 7. Scan Mind Languages for Emotional Traumas & Fears
  if (input.mindLanguages) {
    const ml = input.mindLanguages;
    const combinedMind = [ml.feeling, ml.howAndWhy, ml.analysis].filter(Boolean).join('. ');
    if (combinedMind.trim().length > 10) {
      sourcesScanned.push('Mind & Disposition');
      rawDetected.push(
        ...extractMilestonesFromText(combinedMind, 'Mind & Disposition', patientAge, currentYear)
      );
    }
  }

  // Deduplicate against existing timeline
  const existingTimeline = input.existingTimeline || [];
  
  const processedMilestones: DetectedMilestone[] = rawDetected.map(m => {
    // Check if an existing node on the timeline already covers this event
    const exists = existingTimeline.some(ext => {
      const extAge = parseFloat(ext.age) || 0;
      const mAge = parseFloat(m.age) || 0;
      const ageClose = Math.abs(extAge - mAge) <= 1;
      const stageMatch = ext.stage === m.stage;
      
      // Look for overlapping significant keywords
      const wordsA = ext.history.toLowerCase().split(/\W+/).filter(w => w.length > 3);
      const wordsB = m.history.toLowerCase().split(/\W+/).filter(w => w.length > 3);
      const commonWords = wordsA.filter(w => wordsB.includes(w));

      return (stageMatch && ageClose) || (ageClose && commonWords.length >= 2);
    });

    return {
      ...m,
      isAlreadyOnTimeline: exists,
    };
  });

  // Sort chronologically ascending
  processedMilestones.sort((a, b) => {
    const ageA = parseFloat(a.age) || 0;
    const ageB = parseFloat(b.age) || 0;
    if (ageA !== ageB) return ageA - ageB;

    const yrA = parseInt(a.year, 10) || 0;
    const yrB = parseInt(b.year, 10) || 0;
    return yrA - yrB;
  });

  const newMilestonesCount = processedMilestones.filter(m => !m.isAlreadyOnTimeline).length;

  return {
    detectedMilestones: processedMilestones,
    newMilestonesCount,
    sourcesScanned,
  };
}
