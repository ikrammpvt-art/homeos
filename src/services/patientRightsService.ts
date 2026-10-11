import { apiFetch } from './apiClient';

export type RightsRequest = { id: string; clinicCode: string; contact: string; type: string; details: string; receivedAt: string; status: string; outcome?: string };
async function responseData(response: Response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request could not be saved.');
  return data;
}
export async function submitRightsRequest(body: { clinicCode: string; contact: string; type: string; details: string }) {
  return responseData(await fetch('/api/patient-rights', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
}
export async function getRightsRequests(): Promise<RightsRequest[]> {
  return (await responseData(await apiFetch('/api/privacy/requests'))).requests;
}
export async function closeRightsRequest(id: string, status: string, outcome: string, identityChecked: boolean) {
  return responseData(await apiFetch('/api/privacy/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status, outcome, identityChecked }) }));
}
