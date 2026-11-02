import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./apiClient', () => ({ apiFetch: vi.fn() }));
import { apiFetch } from './apiClient';
import { AdminDirectoryError, fetchDirectoryDoctors, fetchDirectoryPatients } from './adminService';

const mockedFetch = vi.mocked(apiFetch);
beforeEach(() => mockedFetch.mockReset());
describe('admin directory requests', () => {
  it('sends search text in a non-cached POST and forwards cancellation', async () => {
    mockedFetch.mockResolvedValue(new Response(JSON.stringify({ success: true, doctors: [], nextCursor: null, hasMore: false })));
    const controller = new AbortController();
    await fetchDirectoryDoctors({ q: 'Example clinic' }, controller.signal);
    expect(mockedFetch).toHaveBeenCalledWith('/api/admin/patient-doctors', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ q: 'Example clinic' }), signal: controller.signal, cache: 'no-store',
    }));
  });
  it('preserves UUIDs and cursors and formats names without empty-part spacing', async () => {
    const cursor = { id: 'example-id', createdAt: '2026-01-01T00:00:00Z' };
    mockedFetch.mockResolvedValue(new Response(JSON.stringify({ success: true, hasMore: true, nextCursor: cursor,
      patients: [{ patientId: 'record-a', clinicId: 'clinic-a', clinicCode: 'A', prn: '0042',
        nameParts: { title: ' Mr. ', firstName: ' Example ', middleName: ' ', surname: ' Patient ' }, doctors: [], matchKind: 'prn' },
      { patientId: 'record-b', clinicId: 'clinic-b', clinicCode: 'B', prn: '0042', nameParts: { firstName: 'Example' }, doctors: [], matchKind: 'prn' }] })));
    const page = await fetchDirectoryPatients({ q: '42', doctorId: 'doctor-a', clinicId: 'clinic-a' });
    expect(page.items.map(row => [row.patientId, row.fullName])).toEqual([['record-a', 'Mr. Example Patient'], ['record-b', 'Example']]);
    expect(page.nextCursor).toEqual(cursor);
    expect(page.hasMore).toBe(true);
    expect(JSON.parse(mockedFetch.mock.calls[0][1]?.body as string)).toEqual({ q: '42', doctorId: 'doctor-a', clinicId: 'clinic-a' });
  });
  it('keeps refusal status available so a later-page denial can erase loaded rows', async () => {
    mockedFetch.mockResolvedValue(new Response(JSON.stringify({ success: false, message: 'Access removed' }), { status: 403 }));
    await expect(fetchDirectoryPatients({ q: '42' })).rejects.toMatchObject({ status: 403, message: 'Access removed' });
  });
  it('explains an unavailable API without returning response text', async () => {
    mockedFetch.mockResolvedValue(new Response('private proxy diagnostic', { status: 404 }));
    await expect(fetchDirectoryDoctors({ q: '' })).rejects.toBeInstanceOf(AdminDirectoryError);
  });
});
