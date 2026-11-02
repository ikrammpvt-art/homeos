import { supabase } from './supabaseClient';
import type { TicketCategory, TicketStatus } from '../utils/helpdesk';

/**
 * The clinic side of the help desk. Every call is a database function (migration 0017) that decides
 * who may see or change what; the browser has no table access. Nothing is kept in the browser.
 */

export interface TicketSummary {
  id: string;
  ticketNo: number;
  subject: string;
  category: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: TicketStatus;
  createdAt: string;
  lastMessageAt: string;
  lastMessageBy: 'clinic' | 'admin';
  mine: boolean;
  unread: boolean;
}

export interface TicketMessage {
  id: string;
  authorKind: 'clinic' | 'admin' | 'system';
  mine: boolean;
  body: string;
  createdAt: string;
}

export interface TicketThread {
  ticket: TicketSummary;
  messages: TicketMessage[];
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(`${error.message || ''} ${error.code || ''}`.trim());
  return data as T;
}

export const listMyTickets = (clinicId: string) =>
  rpc<TicketSummary[]>('helpdesk_my_tickets', { p_clinic_id: clinicId });

export const getTicket = (ticketId: string) =>
  rpc<TicketThread>('helpdesk_get_ticket', { p_ticket_id: ticketId });

export const createTicket = (
  clinicId: string,
  draft: { subject: string; category: TicketCategory; body: string; context: Record<string, string | number> },
) =>
  rpc<TicketSummary>('helpdesk_create_ticket', {
    p_clinic_id: clinicId,
    p_subject: draft.subject,
    p_category: draft.category,
    p_body: draft.body,
    p_context: draft.context,
  });

export const replyToTicket = (ticketId: string, body: string) =>
  rpc<TicketSummary>('helpdesk_reply', { p_ticket_id: ticketId, p_body: body });

export const markTicketSolved = (ticketId: string) =>
  rpc<TicketSummary>('helpdesk_mark_solved', { p_ticket_id: ticketId });

export async function unreadTicketCount(clinicId: string): Promise<number> {
  const n = await rpc<number>('helpdesk_unread_count', { p_clinic_id: clinicId });
  return Number.isFinite(n) ? n : 0;
}

/** Small facts about where the person was, so they do not have to explain it. No patient data. */
export function buildTicketContext(screen: string): Record<string, string | number> {
  return {
    screen: String(screen || '').slice(0, 40),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    browser: navigator.userAgent.slice(0, 200),
  };
}
