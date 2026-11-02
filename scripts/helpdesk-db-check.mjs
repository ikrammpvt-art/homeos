import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Embedded Postgres only: this runner never loads .env and never connects to Supabase.
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ownerA = uid(1), doctorA = uid(2), deskA = uid(3), ownerB = uid(4), stranger = uid(5), pending = uid(6);
async function actor(id, aal = 'aal2') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '', aal })]);
  await db.exec('set role authenticated');
}
const root = () => db.exec('reset role');
const call = async (sql, args = []) => (await db.query(sql, args)).rows[0].v;
const create = (clinic, subject = 'Print is cut off', category = 'problem', body = 'The prescription print loses the right edge.', ctx = {}) =>
  call('select public.helpdesk_create_ticket($1,$2,$3,$4,$5) as v', [clinic, subject, category, body, ctx]);
const list = clinic => call('select public.helpdesk_my_tickets($1) as v', [clinic]);
const get = id => call('select public.helpdesk_get_ticket($1) as v', [id]);
const reply = (id, body) => call('select public.helpdesk_reply($1,$2) as v', [id, body]);
const solve = id => call('select public.helpdesk_mark_solved($1) as v', [id]);
const unread = clinic => call('select public.helpdesk_unread_count($1) as v', [clinic]);
async function denied(run, code, message) {
  await assert.rejects(run, error => error.code === code || String(error.message).includes(code), message);
  passed++;
}
// What an admin reply will do in chunk 2: added as the database owner here.
async function adminReplies(ticketId, body, { internal = false } = {}) {
  await root();
  await db.query(`insert into public.helpdesk_messages(ticket_id,clinic_id,author_id,author_kind,is_internal,body)
    select id, clinic_id, null, 'admin', $2, $3 from public.helpdesk_tickets where id = $1`, [ticketId, internal, body]);
  if (!internal) await db.query(`update public.helpdesk_tickets set last_message_at = now(), last_message_by = 'admin' where id = $1`, [ticketId]);
}

try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text,
      owner_id text default nullif(current_setting('request.jwt.claim.sub', true), ''));
    grant usage on schema storage to authenticated;
    grant select, insert on storage.objects to authenticated;
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `);
  for (const file of ['0001_init.sql', '0002_numbering_definer.sql', '0003_guard_definer.sql', '0004_platform_admins.sql',
    '0007_security_hardening.sql', '0010_activation_pins.sql', '0011_suspension.sql', '0016_delete_visit.sql', '0017_helpdesk.sql', '0018_review_fixes.sql', '0013_admin_patient_directory.sql', '0014_admin_code_required.sql', '0019_helpdesk_screenshots.sql', '0020_helpdesk_admin.sql']) {
    let sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
    sql = sql.replace('create extension if not exists pgcrypto;', '');
    await db.exec(sql);
  }
  check(true, 'migrations compile on isolated Postgres');

  for (const id of [ownerA, doctorA, deskA, ownerB, stranger, pending]) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${id}@example.invalid`]);
  }
  for (const id of [ownerA, doctorA, deskA, ownerB, stranger]) { // `pending` never entered an activation PIN
    await db.query('insert into public.access_pins(email,activated_user_id,activated_at) values ($1,$2,now())', [`${id}@example.invalid`, id]);
  }
  for (const [n, code] of [[1, 'EXAMPLE_A'], [2, 'EXAMPLE_B']]) {
    await db.query('insert into public.clinics(id,code,name) values ($1,$2,$2)', [cid(n), code]);
    await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [cid(n)]);
  }
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values
    ($1,$3,'owner'),($1,$4,'doctor'),($1,$5,'receptionist'),($2,$6,'owner'),($1,$7,'doctor')`,
    [cid(1), cid(2), ownerA, doctorA, deskA, ownerB, pending]);

  // Browsers cannot touch the tables or the helper functions.
  await actor(doctorA);
  await denied(() => db.query('select * from public.helpdesk_tickets'), '42501', 'tickets table is closed to browsers');
  await denied(() => db.query('select * from public.helpdesk_messages'), '42501', 'messages table is closed to browsers');
  await denied(() => db.query('insert into public.helpdesk_tickets(clinic_id,created_by,requester_role,subject,category) values ($1,$2,$3,$4,$5)', [cid(1), doctorA, 'owner', 'forged', 'x']), '42501', 'a browser cannot write a ticket directly');
  await denied(() => db.query('select public.helpdesk_can_see($1,$2)', [cid(1), doctorA]), '42501', 'helper functions are not callable');

  // Creating a ticket.
  const t1 = await create(cid(1), '  Print is cut off  ', 'problem', '  The prescription print loses the right edge.  ', { screen: 'casepaper', viewport: '1280x720' });
  check(t1.ticketNo >= 1 && t1.subject === 'Print is cut off' && t1.status === 'open' && t1.priority === 'normal', 'ticket created open with a number');
  check(t1.mine === true && t1.unread === false, 'own new ticket is mine and not unread');
  await root();
  const stored = (await db.query('select requester_role, created_by, context from public.helpdesk_tickets where id = $1', [t1.id])).rows[0];
  check(stored.requester_role === 'doctor' && stored.created_by === doctorA, 'role and author come from the database, not the browser');
  check(stored.context.screen === 'casepaper', 'context kept');
  check((await db.query('select count(*) n from public.helpdesk_messages where ticket_id = $1', [t1.id])).rows[0].n === 1, 'first message stored');

  // Validation and who may create.
  await actor(doctorA);
  await denied(() => create(cid(1), 'ab'), 'HELPDESK_SUBJECT', 'short subject refused');
  await denied(() => create(cid(1), 'x'.repeat(121)), 'HELPDESK_SUBJECT', 'long subject refused');
  await denied(() => create(cid(1), 'Good subject', 'problem', '   '), 'HELPDESK_BODY', 'empty message refused');
  await denied(() => create(cid(1), 'Good subject', 'problem', 'x'.repeat(5001)), 'HELPDESK_BODY', 'huge message refused');
  await denied(() => create(cid(1), 'Good subject', 'hack', 'Body'), 'HELPDESK_CATEGORY', 'unknown category refused');
  await denied(() => create(cid(1), 'Good subject', 'problem', 'Body', { big: 'x'.repeat(3000) }), 'HELPDESK_CONTEXT', 'oversized context refused');
  await denied(() => create(cid(2)), '42501', 'a doctor of clinic A cannot open a ticket for clinic B');
  await actor(stranger);
  await denied(() => create(cid(1)), '42501', 'a person with no membership cannot open a ticket');
  await actor(pending);
  await denied(() => create(cid(1)), '42501', 'a member who is not activated cannot open a ticket');
  await actor(null);
  await denied(() => create(cid(1)), '42501', 'signed out cannot open a ticket');

  // Visibility: own tickets, owner sees the clinic, others see nothing.
  await actor(deskA);
  const deskTicket = await create(cid(1), 'Cannot register patient', 'question', 'Where is the button?');
  check((await list(cid(1))).length === 1 && (await list(cid(1)))[0].id === deskTicket.id, 'front desk sees only their own ticket');
  await actor(doctorA);
  check((await list(cid(1))).length === 1 && (await list(cid(1)))[0].id === t1.id, 'doctor does not see the front desk ticket');
  await denied(() => get(deskTicket.id), 'HELPDESK_NOT_FOUND', 'doctor cannot open the front desk ticket');
  await denied(() => reply(deskTicket.id, 'hi'), 'HELPDESK_NOT_FOUND', 'doctor cannot reply to it');
  await denied(() => solve(deskTicket.id), 'HELPDESK_NOT_FOUND', 'doctor cannot close it');
  await actor(ownerA);
  check((await list(cid(1))).length === 2, 'owner sees every ticket of the clinic');
  check((await get(deskTicket.id)).ticket.mine === false, 'owner opens a ticket that is not theirs');
  await actor(ownerB);
  check((await list(cid(2))).length === 0, 'the other clinic owner sees nothing');
  await denied(() => get(t1.id), 'HELPDESK_NOT_FOUND', 'another clinic cannot open the ticket');
  await denied(() => reply(t1.id, 'hi'), 'HELPDESK_NOT_FOUND', 'another clinic cannot reply');
  await denied(() => list(cid(1)), '42501', 'another clinic cannot list this clinic');
  await actor(stranger);
  await denied(() => list(cid(1)), '42501', 'a non-member cannot list');
  check(await unread(cid(1)) === 0, 'a non-member gets an unread count of 0');

  // A reply from the admin side: unread until opened; internal notes never shown.
  await adminReplies(t1.id, 'We are looking at it.');
  await adminReplies(t1.id, 'INTERNAL: probably the printer driver', { internal: true });
  await actor(doctorA);
  check(await unread(cid(1)) === 1, 'the admin reply counts as unread');
  check((await list(cid(1)))[0].unread === true, 'the list marks the ticket unread');
  await actor(deskA);
  check(await unread(cid(1)) === 0, 'the front desk is not told about the doctor\'s ticket');
  await actor(doctorA);
  const opened = await get(t1.id);
  check(opened.messages.length === 2 && opened.messages[1].authorKind === 'admin', 'the doctor sees both public messages');
  check(!JSON.stringify(opened).includes('INTERNAL'), 'internal admin notes are never returned');
  check(opened.messages[0].mine === true && opened.messages[1].mine === false, 'mine flags are right');
  check(opened.ticket.unread === false && await unread(cid(1)) === 0, 'opening the ticket marks it read');
  const leaked = JSON.stringify(opened);
  check(!leaked.includes(ownerA) && !/author_id|authorId/.test(leaked), 'no account ids are returned to the clinic');

  // Reply and solve.
  const replied = await reply(t1.id, 'It still happens on A4.');
  check(replied.status === 'open' && replied.lastMessageBy === 'clinic', 'a reply keeps it open');
  const solved = await solve(t1.id);
  check(solved.status === 'solved', 'the clinic can mark it solved');
  await solve(t1.id);
  check((await get(t1.id)).messages.filter(m => m.authorKind === 'system').length === 1, 'solving twice adds one system line');
  const reopened = await reply(t1.id, 'It came back.');
  check(reopened.status === 'open', 'a reply reopens a solved ticket');
  await root();
  check((await db.query('select solved_at from public.helpdesk_tickets where id = $1', [t1.id])).rows[0].solved_at === null, 'reopening clears the solved time');
  await db.query(`update public.helpdesk_tickets set status = 'closed', closed_at = now() where id = $1`, [t1.id]);
  await actor(doctorA);
  await denied(() => reply(t1.id, 'hello?'), 'HELPDESK_CLOSED', 'a closed ticket takes no reply');
  check((await solve(t1.id)).status === 'closed', 'solving a closed ticket changes nothing');
  check(await unread(cid(1)) === 0, 'closed tickets are not counted as unread');

  // Screenshots (0019).
  const shot = n => `${cid(1)}/${t2.id}/50000000-0000-4000-8000-${String(n).padStart(12, '0')}.jpg`;
  const upload = name => db.query(`insert into storage.objects(bucket_id, name) values ('helpdesk-screenshots', $1)`, [name]);
  const canSee = async name => (await db.query(`select count(*) n from storage.objects where bucket_id = 'helpdesk-screenshots' and name = $1`, [name])).rows[0].n === 1;
  await actor(doctorA);
  const t2 = await create(cid(1), 'Screen looks wrong', 'problem', 'See the picture.');
  await upload(shot(1));
  await upload(shot(2));
  check(await call('select public.helpdesk_attach($1,$2) as v', [t2.id, [shot(1), shot(2)]]) === 2, 'the author attaches two screenshots to their message');
  const withShots = await get(t2.id);
  check(JSON.stringify([...withShots.messages[0].attachments].sort()) === JSON.stringify([shot(1), shot(2)].sort()), 'the ticket shows both screenshots on the right message');
  check(await canSee(shot(1)), 'the author can view the screenshot');
  await actor(ownerA);
  check(await canSee(shot(1)), 'the clinic owner can view it');
  await actor(deskA);
  check(!(await canSee(shot(1))), 'a front-desk person who did not write the ticket cannot view it');
  await denied(() => upload(shot(3)), '42501', 'they cannot upload into that ticket either');
  await actor(ownerB);
  check(!(await canSee(shot(1))), 'another clinic cannot view it');
  await denied(() => upload(shot(4)), '42501', 'another clinic cannot upload into it');
  await denied(() => upload(`${cid(2)}/${t2.id}/50000000-0000-4000-8000-000000000005.jpg`), '42501', 'a wrong clinic folder is refused');
  await actor(doctorA);
  await denied(() => upload(`${cid(1)}/${t2.id}/../../x.jpg`), '42501', 'odd file names are refused');
  await denied(() => upload(`${cid(1)}/${t1.id}/50000000-0000-4000-8000-000000000006.jpg`), '42501', 'no uploads into a closed ticket');
  await denied(() => call('select public.helpdesk_attach($1,$2) as v', [t2.id, [shot(7)]]), 'HELPDESK_BAD_SCREENSHOT', 'a picture that was never uploaded cannot be attached');
  await root();
  await db.query(`insert into storage.objects(bucket_id, name, owner_id) values ('helpdesk-screenshots', $1, $2)`, [shot(8), ownerA]);
  await actor(doctorA);
  await denied(() => call('select public.helpdesk_attach($1,$2) as v', [t2.id, [shot(8)]]), 'HELPDESK_BAD_SCREENSHOT', "someone else's upload cannot be attached");
  await upload(shot(9)); await upload(shot(10));
  await denied(() => call('select public.helpdesk_attach($1,$2) as v', [t2.id, [shot(9), shot(10)]]), 'HELPDESK_TOO_MANY_SCREENSHOTS', 'more than 3 per message is refused');
  await denied(() => call('select public.helpdesk_attach($1,$2) as v', [t2.id, [shot(1), shot(2), shot(9), shot(10)]]), 'HELPDESK_TOO_MANY_SCREENSHOTS', 'more than 3 in one call is refused');
  await actor(ownerA);
  await denied(() => call('select public.helpdesk_attach($1,$2) as v', [t2.id, [shot(9)]]), 'HELPDESK_NO_RECENT_MESSAGE', 'only the author of the latest message can attach to it');
  await actor(doctorA);
  await denied(() => db.query('select * from public.helpdesk_attachments'), '42501', 'the attachments table is closed to browsers');
  await root();
  check((await db.query('select count(*) n from public.helpdesk_attachments')).rows[0].n === 2, 'exactly the two allowed screenshots were recorded');

  // Admin inbox (0020).
  const admin = uid(9);
  await root();
  await db.query(`insert into auth.users(id,email,raw_user_meta_data) values ($1,'admin@example.invalid','{"full_name":"Example Admin"}')`, [admin]);
  await db.query(`update auth.users set raw_user_meta_data = '{"full_name":"Example Doctor"}' where id = $1`, [doctorA]);
  await db.query(`insert into public.platform_admins(user_id,email) values ($1,'admin@example.invalid')`, [admin]);
  const inbox = (filter = 'all', q = '') => call('select public.admin_helpdesk_inbox($1,$2,null) as v', [filter, q]);
  await actor(doctorA);
  await denied(() => inbox(), '42501', 'a doctor cannot open the admin inbox');
  await actor(admin, 'aal1');
  await denied(() => inbox(), '42501', 'an admin without an authenticator code cannot open it');
  await actor(admin);
  const all = await inbox('all');
  const row = all.tickets.find(t => t.id === t2.id);
  check(all.tickets.length >= 3 && row, 'the admin sees every ticket of every clinic');
  check(row.requester.email === `${doctorA}@example.invalid` && row.requester.name === 'Example Doctor' && row.requester.role === 'doctor', 'the admin sees who raised it: name, email, role');
  check(row.clinic.code === 'EXAMPLE_A' && row.screenshots === 2, 'and which clinic, with the screenshot count');
  check((await inbox('all', String(row.ticketNo))).tickets.length === 1, 'search by ticket number');
  check((await inbox('all', `${doctorA}@example`)).tickets.every(t => t.requester.userId === doctorA), "search by the person's email");
  check((await inbox('all', 'EXAMPLE_A')).tickets.every(t => t.clinic.code === 'EXAMPLE_A'), 'search by clinic code');
  await denied(() => inbox('nonsense'), '22023', 'unknown filter refused');
  const view = await call('select public.admin_helpdesk_ticket($1) as v', [t2.id]);
  check(view.messages[0].author.email === `${doctorA}@example.invalid` && view.messages[0].attachments.length === 2, 'the ticket view names the author of each message and shows screenshots');
  check(await canSee(shot(1)), 'the admin can open the screenshots');
  await actor(admin, 'aal1');
  check(!(await canSee(shot(1))), 'but not without a code');
  await actor(admin);
  const afterNote = await call('select public.admin_helpdesk_reply($1,$2,true,null) as v', [t2.id, 'Internal: looks like a print driver issue']);
  check(afterNote.messages.some(m => m.internal && m.body.startsWith('Internal')), 'admin writes an internal note');
  const afterReply = await call('select public.admin_helpdesk_reply($1,$2,false,null) as v', [t2.id, 'Please try printing from Chrome.']);
  check(afterReply.ticket.status === 'waiting_on_clinic' && afterReply.ticket.lastMessageBy === 'admin', 'a reply sets the ticket to waiting on clinic');
  await actor(doctorA);
  const seen = await get(t2.id);
  check(seen.messages.some(m => m.body === 'Please try printing from Chrome.' && m.authorKind === 'admin'), 'the clinic sees the reply');
  check(!JSON.stringify(seen).includes('Internal: looks like'), 'the clinic never sees the internal note');
  check(!JSON.stringify(seen).includes('admin@example') && !JSON.stringify(seen).includes(admin), 'the clinic does not see which admin replied');
  await actor(admin);
  const solvedByAdmin = await call('select public.admin_helpdesk_set_status($1,$2) as v', [t2.id, 'solved']);
  check(solvedByAdmin.ticket.status === 'solved' && solvedByAdmin.messages.some(m => m.authorKind === 'system'), 'admin marks it solved, with a line in the conversation');
  await denied(() => call('select public.admin_helpdesk_set_status($1,$2) as v', [t2.id, 'deleted']), '22023', 'unknown status refused');
  await root();
  const logged = (await db.query('select action, detail from public.admin_access_log where admin_id = $1 order by id', [admin])).rows;
  check(['helpdesk_inbox', 'helpdesk_view', 'helpdesk_reply', 'helpdesk_status'].every(a => logged.some(l => l.action === a)), 'every admin view and action is in the admin log');
  check(!JSON.stringify(logged).includes('Please try printing') && !JSON.stringify(logged).includes('Internal:'), 'the log holds no message text');
  await actor(doctorA);
  await denied(() => call('select admin_private.helpdesk_inbox($1,$2,null) as v', ['all', '']), '42501', 'the private functions refuse a doctor too');

  // Rate limit: five new tickets an hour per person (two already made by the front desk and doctor above are separate people).
  await actor(ownerA);
  for (let i = 0; i < 5; i++) await create(cid(1), `Question number ${i}`, 'question', 'Body');
  await denied(() => create(cid(1), 'One too many', 'question', 'Body'), 'HELPDESK_RATE_LIMIT', 'the sixth ticket in an hour is refused');

  console.log(`helpdesk-db-check: ${passed} passed, 0 failed`);
} catch (err) {
  console.error(`helpdesk-db-check failed after ${passed} passed:`, err);
  process.exitCode = 1;
}
