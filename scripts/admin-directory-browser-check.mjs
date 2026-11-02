import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

if (!process.env.HOMEOS_PLAYWRIGHT_MODULE || !process.env.HOMEOS_BROWSER_EXECUTABLE) {
  throw new Error('Set HOMEOS_PLAYWRIGHT_MODULE to temporary playwright-core@1.64.1/index.mjs and HOMEOS_BROWSER_EXECUTABLE to a local Chromium/Brave executable. Start npm run admin-directory-preview first.');
}
const { chromium } = await import(pathToFileURL(process.env.HOMEOS_PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ executablePath: process.env.HOMEOS_BROWSER_EXECUTABLE, headless: true });
const page = await browser.newPage({ viewport: { width: 1180, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const rows = () => page.getByRole('list', { name: 'Matching patients' }).locator(':scope > li');
async function waitRows(count) { await page.waitForFunction(expected => document.querySelectorAll('ul[aria-label="Matching patients"] > li').length === expected, count); }
const query = () => page.getByLabel('Patient name, phone, PRN or CLINIC-PRN', { exact: true });
const picker = () => page.getByRole('button', { name: /^Doctor / });
async function selectDoctor(n) {
  await picker().click();
  await page.getByRole('button', { name: new RegExp(`^Example doctor ${n} `) }).click();
}

try {
  await page.goto('http://127.0.0.1:4175/scripts/admin-directory-preview.html');
  await query().waitFor();
  check(await rows().count() === 0, 'initial state does not browse all patients');
  await picker().focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Doctor name, email or clinic', { exact: true }).waitFor();
  check(await page.getByRole('region', { name: 'Choose a doctor' }).isVisible(), 'keyboard opens picker');
  check(await page.getByLabel('Doctor name, email or clinic', { exact: true }).evaluate(e => e === document.activeElement), 'opening the picker focuses doctor search');
  await page.keyboard.press('Tab');
  check(await page.getByRole('button', { name: 'All doctors', exact: true }).evaluate(e => e === document.activeElement), 'Tab reaches doctor selection controls');
  await page.keyboard.press('Escape');
  check(await picker().evaluate(e => e === document.activeElement), 'Escape closes picker and restores focus');
  await picker().click();
  await page.getByRole('button', { name: 'Load more doctors', exact: true }).click();
  await page.getByRole('button', { name: /^Example doctor 3 / }).waitFor();
  check(true, 'doctor pagination loads another page');
  await page.getByLabel('Doctor name, email or clinic', { exact: true }).fill('doctor 2');
  await page.getByRole('button', { name: /^Example doctor 2 / }).waitFor();
  check(await page.getByRole('button', { name: /^Example doctor [13] / }).count() === 0, 'doctor search clears previous pages');
  await page.getByLabel('Doctor name, email or clinic', { exact: true }).fill('unmatched');
  await page.getByText('No doctors match.', { exact: false }).waitFor();
  check(true, 'doctor empty state');
  await page.getByLabel('Doctor name, email or clinic', { exact: true }).fill('unavailable');
  await page.getByRole('button', { name: 'Retry doctors', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Retry doctors', exact: true }).click();
  await page.getByRole('alert').waitFor();
  check(true, 'doctor error and retry controls');
  await page.getByLabel('Doctor name, email or clinic', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Close picker', exact: true }).click();
  await selectDoctor(1);
  await waitRows(50);
  check((await rows().allTextContents()).every(text => !text.includes('Mr.  ')), 'shared name helper removes empty-part spacing');
  await page.getByRole('button', { name: 'Load more patients', exact: true }).click();
  await waitRows(62);
  check(true, 'patient pagination reaches every doctor-clinic record');
  await query().fill('42');
  await waitRows(2);
  check((await rows().allTextContents()).some(t => t.includes('EXAMPLE_A-0042')) && (await rows().allTextContents()).some(t => t.includes('EXAMPLE_SHARED-0042')), 'duplicate PRNs retain clinic identity');
  await page.getByLabel('Clinic', { exact: true }).selectOption('20000000-0000-4000-8000-000000000001');
  await waitRows(1);
  await query().fill('EXAMPLE_B-0042');
  await page.getByText('No patients match this selection.', { exact: false }).waitFor();
  check(await rows().count() === 0, 'qualified PRN does not override selected clinic');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await waitRows(50);
  check(await query().inputValue() === '', 'clear restores scoped browsing');
  await query().fill('a');
  await page.getByText('Enter at least 2 characters for a name, or a numeric PRN.', { exact: true }).waitFor();
  check(await rows().count() === 0, 'incomplete name hides results without submitting an invalid search');
  await query().fill('');
  await waitRows(50);
  await page.getByLabel('Clinic', { exact: true }).selectOption('');
  await waitRows(50);
  await query().fill('slow');
  await page.waitForFunction(() => window.directoryFixture.requests.some(r => r.body.q === 'slow'));
  await query().fill('quick');
  check(await rows().count() === 0, 'filter changes hide rows immediately');
  await waitRows(50);
  await page.waitForTimeout(1300);
  check(!(await page.locator('body').textContent()).includes('Old delayed example'), 'late search response is discarded even when mock ignores abort');
  await query().fill('');
  await waitRows(50);
  await page.evaluate(() => { window.directoryFixture.moreDelay = 1000; });
  await page.getByRole('button', { name: 'Load more patients', exact: true }).click();
  await query().fill('42');
  await waitRows(2);
  await page.waitForTimeout(1100);
  check(await rows().count() === 2, 'late pagination cannot append into a new search');
  await page.evaluate(() => { window.directoryFixture.moreDelay = 0; });
  await query().fill('');
  await waitRows(50);
  await page.evaluate(() => { window.directoryFixture.failNextMore = true; });
  await page.getByRole('button', { name: 'Load more patients', exact: true }).click();
  await page.getByRole('alert').waitFor();
  check(await rows().count() === 50, 'transient next-page error keeps current scoped rows');
  await page.getByRole('button', { name: 'Load more patients', exact: true }).click();
  await waitRows(62);
  await page.getByRole('button', { name: 'Refresh patients', exact: true }).click();
  await waitRows(50);
  check(true, 'refresh reloads the first page');
  await page.evaluate(() => { window.directoryFixture.denyNextMore = true; });
  await page.getByRole('button', { name: 'Load more patients', exact: true }).click();
  await page.getByRole('alert').waitFor();
  check(await rows().count() === 0, 'permission refusal erases already loaded patients');
  await page.getByRole('button', { name: 'Retry patients', exact: true }).click();
  await waitRows(50);
  await selectDoctor(2);
  await waitRows(2);
  check((await page.getByLabel('Clinic', { exact: true }).locator('option').allTextContents()).join(' ').includes('EXAMPLE_B'), 'doctor change refreshes clinic choices');
  await picker().click();
  await page.getByRole('button', { name: 'All doctors', exact: true }).click();
  check(await rows().count() === 0, 'all-doctors selection requires a query');
  await query().fill('42');
  await waitRows(3);
  check(true, 'global search keeps records from all three clinics');

  for (const width of [320, 768, 1180]) for (const dark of [false, true]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(value => document.documentElement.classList.toggle('dark', value), dark);
    await page.waitForTimeout(200);
    const result = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const rgba = value => { ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]; };
      const lum = c => c.slice(0,3).map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[0.2126,0.7152,0.0722][i],0);
      const background = e => { while(e){const c=rgba(getComputedStyle(e).backgroundColor);if(c[3]>250)return c;e=e.parentElement;}return [255,255,255,255]; };
      const elements=[...document.querySelectorAll('p,label,span,button,input,select,h1')].filter(e=>e.getClientRects().length&&!e.closest(':disabled'));
      const lowContrast=elements.filter(e=>{const a=lum(rgba(getComputedStyle(e).color)),b=lum(background(e));return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)<4.5;}).map(e=>e.textContent.slice(0,40));
      const smallControls=[...document.querySelectorAll('button,input,select')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().height<44).map(e=>e.outerHTML.slice(0,80));
      return { overflow:document.documentElement.scrollWidth>innerWidth, lowContrast, smallControls };
    });
    check(!result.overflow && !result.lowContrast.length && !result.smallControls.length, `layout and contrast ${width}px ${dark?'dark':'light'}: ${JSON.stringify(result)}`);
  }
  await page.setViewportSize({ width: 1180, height: 900 });
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/tmp/homeos-directory-light.png' });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/tmp/homeos-directory-mobile-dark.png' });
  check(errors.length === 0, `browser page errors: ${errors.join('; ')}`);
  console.log(`Admin directory browser: ${passed} passed; fixture data only, actual React component. Screenshots: /tmp/homeos-directory-light.png and /tmp/homeos-directory-mobile-dark.png.`);
} finally {
  await browser.close();
}
