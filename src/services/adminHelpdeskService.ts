import { supabase } from './supabaseClient';

/**
 * Admin side of the help desk (migration 0020). Every call is a database function that checks the
 * caller is a platform admin with a confirmed authenticator code and writes the admin log first.
 */

export type AdminTicketStatus = 'open' | 'waiting_on_clinic' | 'solved' | 'closed';
export type InboxFilter = 'needs_reply' | 'active' | 'solved' | 'closed' | 'all';

export interface AdminTicketPerson { userId: string; name: string; email: string | null; role?: string }
export interface AdminTicketRow {
  id: string; ticketNo: number; subject: string; category: string; priority: string; status: AdminTicketStatus;
  createdAt: string; lastMessageAt: string; lastMessageBy: 'clinic' | 'admin';
  clinic: { id: string; code: string; name: string } | null;
  requester: AdminTicketPerson; messages: number; screenshots: number;
}
export interface AdminInbox {
  tickets: AdminTicketRow[];
  counts: { needsReply: number; active: number; solved: number; closed: number; all: number };
  hasMore: boolean;
  nextCursor: { lastMessageAt: string; id: string } | null;
}
export interface AdminTicketMessage {
  id: string; authorKind: 'clinic' | 'admin' | 'system'; internal: boolean; body: string; createdAt: string;
  author: AdminTicketPerson | null; attachments: string[];
}
export interface AdminTicketView { ticket: AdminTicketRow; context: Record<string, unknown>; messages: AdminTicketMessage[] }

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(adminHelpdeskMessage(`${error.message || ''} ${error.code || ''}`));
  return data as T;
}

export function adminHelpdeskMessage(text: string): string {
  if (/PGRST202/.test(text)) return 'The help desk inbox is not switched on yet (database update 0020).';
  if (/ADMIN_CODE_REQUIRED|42501/.test(text)) return 'Your admin session needs a fresh sign-in code. Reload the page.';
  if (/DIRECTORY_AUDIT_UNAVAILABLE/.test(text)) return 'The admin log is unavailable, so nothing was shown or changed. Try again shortly.';
  if (/HELPDESK_NOT_FOUND|P0002/.test(text)) return 'This ticket could not be found.';
  if (/HELPDESK_BODY/.test(text)) return 'Write a message (up to 5000 characters).';
  return 'Something went wrong. Check your connection and try again.';
}

export const fetchAdminInbox = (filter: InboxFilter, query: string, cursor: AdminInbox['nextCursor'] = null) =>
  rpc<AdminInbox>('admin_helpdesk_inbox', { p_filter: filter, p_query: query.trim(), p_cursor: cursor });
export const fetchAdminTicket = (id: string) => rpc<AdminTicketView>('admin_helpdesk_ticket', { p_ticket_id: id });
export const sendAdminReply = (id: string, body: string, internal: boolean, status: AdminTicketStatus | null) =>
  rpc<AdminTicketView>('admin_helpdesk_reply', { p_ticket_id: id, p_body: body.trim(), p_internal: internal, p_status: status });
export const setAdminTicketStatus = (id: string, status: AdminTicketStatus) =>
  rpc<AdminTicketView>('admin_helpdesk_set_status', { p_ticket_id: id, p_status: status });
