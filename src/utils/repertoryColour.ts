export type RepertoryGradeClass = 'rep-grade-1' | 'rep-grade-2' | 'rep-grade-3' | 'rep-grade-4';

/** Maps a Kent grade to the four-tone blue scale used by the repertory table. */
export function repertoryGradeClass(grade: number): RepertoryGradeClass {
  if (!Number.isFinite(grade) || grade <= 1) return 'rep-grade-1';
  if (grade === 2) return 'rep-grade-2';
  if (grade === 3) return 'rep-grade-3';
  return 'rep-grade-4';
}
