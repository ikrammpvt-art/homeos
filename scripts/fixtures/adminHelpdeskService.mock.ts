// Test fixture only: example data instead of the database. Names and emails are invented examples.
const now = Date.now();
const iso = (min: number) => new Date(now - min * 60000).toISOString();
const person = (n: string, e: string, role?: string) => ({ userId: e, name: n, email: e, role });
let tickets = [
  { id: 't1', ticketNo: 12, subject: 'Prescription print is cut off on the right', category: 'problem', priority: 'normal', status: 'open', createdAt: iso(90), lastMessageAt: iso(5), lastMessageBy: 'clinic', clinic: { id: 'c1', code: 'KAJU', name: 'Kaju Homeo Clinic' }, requester: person('Dr Example Asha', 'asha@example.invalid', 'doctor'), messages: 2, screenshots: 0 },
  { id: 't2', ticketNo: 11, subject: 'How do I add a receptionist?', category: 'question', priority: 'normal', status: 'waiting_on_clinic', createdAt: iso(600), lastMessageAt: iso(120), lastMessageBy: 'admin', clinic: { id: 'c2', code: 'JKK', name: 'jkk' }, requester: person('Example Owner', 'owner@example.invalid', 'owner'), messages: 2, screenshots: 0 },
];
const messages: Record<string, unknown[]> = {
  t1: [
    { id: 'm1', authorKind: 'clinic', internal: false, body: 'When I print a prescription the right side is missing.', createdAt: iso(90), author: person('Dr Example Asha', 'asha@example.invalid'), attachments: [] },
    { id: 'm2', authorKind: 'admin', internal: true, body: 'Probably the A5 page setting.', createdAt: iso(30), author: person('Example Admin', 'admin@example.invalid'), attachments: [] },
    { id: 'm3', authorKind: 'clinic', internal: false, body: 'It happens in Chrome and Edge.', createdAt: iso(5), author: person('Dr Example Asha', 'asha@example.invalid'), attachments: [] },
  ],
  t2: [{ id: 'm4', authorKind: 'clinic', internal: false, body: 'Where is the staff screen?', createdAt: iso(600), author: person('Example Owner', 'owner@example.invalid'), attachments: [] }],
};
const counts = () => ({ needsReply: tickets.filter(t => t.lastMessageBy === 'clinic' && ['open', 'waiting_on_clinic'].includes(t.status)).length, active: tickets.filter(t => ['open', 'waiting_on_clinic'].includes(t.status)).length, solved: tickets.filter(t => t.status === 'solved').length, closed: tickets.filter(t => t.status === 'closed').length, all: tickets.length });
const view = (id: string) => ({ ticket: tickets.find(t => t.id === id), context: { screen: 'casepaper', viewport: '1366x768' }, messages: messages[id] });
export const adminHelpdeskMessage = (t: string) => t;
export async function fetchAdminInbox(filter: string, query: string) {
  let list = tickets.filter(t => filter === 'all' || (filter === 'active' && ['open', 'waiting_on_clinic'].includes(t.status)) || (filter === 'needs_reply' && t.lastMessageBy === 'clinic' && ['open', 'waiting_on_clinic'].includes(t.status)) || t.status === filter);
  if (query.trim()) list = list.filter(t => JSON.stringify(t).toLowerCase().includes(query.trim().toLowerCase()));
  return { tickets: list, counts: counts(), hasMore: false, nextCursor: null };
}
export async function fetchAdminTicket(id: string) { return view(id); }
export async function sendAdminReply(id: string, body: string, internal: boolean, status: string | null) {
  (messages[id] as unknown[]).push({ id: String(Math.random()), authorKind: 'admin', internal, body, createdAt: new Date().toISOString(), author: person('Example Admin', 'admin@example.invalid'), attachments: [] });
  if (!internal) tickets = tickets.map(t => t.id === id ? { ...t, status: status || 'waiting_on_clinic', lastMessageBy: 'admin', lastMessageAt: new Date().toISOString() } : t);
  return view(id);
}
export async function setAdminTicketStatus(id: string, status: string) { tickets = tickets.map(t => t.id === id ? { ...t, status } : t); return view(id); }
