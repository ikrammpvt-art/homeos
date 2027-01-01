import { describe, expect, it } from 'vitest';
import { isValidPhotoPath, safePatientPhotoSrc } from './photoPath';

const CLINIC = '11111111-1111-4111-8111-111111111111';
const PHOTO = '22222222-2222-4222-8222-222222222222';

describe('patient photo paths', () => {
  it('accepts the only shape the app creates', () => {
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.jpg`)).toBe(true);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.jpeg`)).toBe(true);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.png`)).toBe(true);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.webp`)).toBe(true);
  });

  it('refuses traversal, foreign folders and non-image names', () => {
    expect(isValidPhotoPath(`../${PHOTO}.jpg`)).toBe(false);
    expect(isValidPhotoPath(`${CLINIC}/../${PHOTO}.jpg`)).toBe(false);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.svg`)).toBe(false);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.jpg.exe`)).toBe(false);
    expect(isValidPhotoPath(`photo:${CLINIC}/${PHOTO}.jpg`)).toBe(false);
    expect(isValidPhotoPath('')).toBe(false);
    expect(isValidPhotoPath(null)).toBe(false);
  });
});

describe('patient photo sources', () => {
  const ORIGIN = 'https://demo-project.supabase.co';

  it('allows the app photo shapes and the configured Supabase project', () => {
    expect(safePatientPhotoSrc('blob:https://homeos.in/abc', ORIGIN)).toBe('blob:https://homeos.in/abc');
    expect(safePatientPhotoSrc('/uploads/legacy.jpg', ORIGIN)).toBe('/uploads/legacy.jpg');
    expect(safePatientPhotoSrc('data:image/jpeg;base64,AAAA', ORIGIN)).toBe('data:image/jpeg;base64,AAAA');
    expect(safePatientPhotoSrc(`${ORIGIN}/storage/v1/object/sign/patient-photos/x.jpg?token=a`, ORIGIN))
      .toBe(`${ORIGIN}/storage/v1/object/sign/patient-photos/x.jpg?token=a`);
  });

  it('refuses arbitrary hosts, protocol-relative URLs and active data types', () => {
    expect(safePatientPhotoSrc('https://attacker.example/track.png', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('https://other-project.supabase.co/track.png', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('http://demo-project.supabase.co/x.jpg', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('//attacker.example/x.jpg', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('/\\attacker.example/x.jpg', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('/\t/attacker.example/x.jpg', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('data:image/svg+xml;base64,AAAA', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('javascript:alert(1)', ORIGIN)).toBeNull();
    expect(safePatientPhotoSrc('https://demo-project.supabase.co/x.jpg', '')).toBeNull();
    expect(safePatientPhotoSrc(null, ORIGIN)).toBeNull();
  });
});
