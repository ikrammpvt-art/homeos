// Runs the Google Sheets mirror once, by hand: copies changed visits into each clinic's sheet.
//   set -a; . ./.env; set +a; npx -p node@22 node scripts/run-sheets-sync.mjs
// Needs SUPABASE_A_URL, SUPABASE_A_SECRET_KEY and GOOGLE_SERVICE_ACCOUNT_JSON. Prints counts only.
const { runSheetsSyncOnce } = await import('../server/sheetsWorker.js');
const result = await runSheetsSyncOnce();
console.log(result);
