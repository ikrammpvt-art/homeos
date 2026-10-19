export function indiaDateKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function dailyRevenue(rows: ReadonlyArray<{ date: string; fees: number }>, day: string) {
  const today = rows.filter(row => row.date === day);
  const revenue = today.reduce((sum, row) => sum + row.fees, 0);
  return { revenue, average: today.length ? Math.round(revenue / today.length) : 0 };
}
