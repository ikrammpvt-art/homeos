/** Checks the consultation fee typed on the case paper. Empty means "not filled in"; 0 is a valid free visit. */
export const MAX_FEE = 100000;

export function consultationFeeProblem(typed: string): string {
  const text = String(typed ?? '').trim();
  if (!text) return 'Enter the consultation fee before saving (type 0 for a free visit).';
  if (!/^\d+$/.test(text)) return 'The fee must be a whole number of rupees.';
  if (Number(text) > MAX_FEE) return `The fee looks too high (more than ₹${MAX_FEE.toLocaleString('en-IN')}). Check it.`;
  return '';
}
